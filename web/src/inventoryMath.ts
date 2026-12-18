import type { InventoryIngredient, StockLot } from './inventoryTypes'

export const MAX_STOCK_GRAMS = 100_000_000

export type ExpiryStatus = 'expired' | 'today' | 'soon' | 'ok' | 'none'

export interface ExpiryInfo {
  status: ExpiryStatus
  days: number | null
  label: string
}

export interface IngredientLotBreakdown {
  activeLots: StockLot[]
  depletedLots: StockLot[]
  lotSum: number
  unassigned: number
  totalStock: number
  matchesTotal: boolean
  lotPercent: number
  unassignedPercent: number
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function roundStock(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Number(value.toFixed(4))
}

export function isValidDateString(value: string): boolean {
  if (!DATE_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  )
}

export function daysUntil(today: string, targetDate: string): number | null {
  if (!isValidDateString(today) || !isValidDateString(targetDate)) return null
  const [ty, tm, td] = today.split('-').map(Number)
  const [ey, em, ed] = targetDate.split('-').map(Number)
  const tMs = Date.UTC(ty, tm - 1, td)
  const eMs = Date.UTC(ey, em - 1, ed)
  return Math.round((eMs - tMs) / 86_400_000)
}

export function classifyExpiry(today: string, expiresAt: string | null): ExpiryInfo {
  if (!expiresAt) {
    return { status: 'none', days: null, label: '기한 없음' }
  }
  const days = daysUntil(today, expiresAt)
  if (days === null) {
    return { status: 'none', days: null, label: expiresAt }
  }
  if (days < 0) {
    return { status: 'expired', days, label: `${Math.abs(days)}일 경과` }
  }
  if (days === 0) {
    return { status: 'today', days: 0, label: '오늘 만료' }
  }
  if (days <= 7) {
    return { status: 'soon', days, label: `${days}일 남음` }
  }
  return { status: 'ok', days, label: `${days}일 남음` }
}

/**
 * 서버 DomainInventory.InOrder 규칙과 동일한 선입선출(FIFO) 정렬:
 * 1) 잔량이 있는 LOT 우선
 * 2) 소비기한이 있는 LOT 우선
 * 3) 소비기한 오름차순
 * 4) 입고일 오름차순 (같은 날은 기존 등록 순 유지)
 */
export function sortLotsFifo(lots: StockLot[]): StockLot[] {
  return [...lots].sort((a, b) => {
    const aActive = a.remaining > 0 ? 0 : 1
    const bActive = b.remaining > 0 ? 0 : 1
    if (aActive !== bActive) return aActive - bActive

    const aNoExp = a.expiresAt === null ? 1 : 0
    const bNoExp = b.expiresAt === null ? 1 : 0
    if (aNoExp !== bNoExp) return aNoExp - bNoExp

    if (a.expiresAt !== null && b.expiresAt !== null && a.expiresAt !== b.expiresAt) {
      return a.expiresAt.localeCompare(b.expiresAt)
    }
    if (a.receivedAt !== b.receivedAt) {
      return a.receivedAt.localeCompare(b.receivedAt)
    }
    return 0
  })
}

export function calcIngredientLotBreakdown(
  ingredient: InventoryIngredient,
  allLots: StockLot[],
): IngredientLotBreakdown {
  const sorted = sortLotsFifo(allLots.filter((l) => l.ingredientId === ingredient.id))
  const activeLots = sorted.filter((l) => l.remaining > 0)
  const depletedLots = sorted.filter((l) => l.remaining <= 0)
  const lotSum = roundStock(activeLots.reduce((acc, l) => acc + l.remaining, 0))
  const unassigned =
    typeof ingredient.unassigned === 'number' && Number.isFinite(ingredient.unassigned)
      ? roundStock(ingredient.unassigned)
      : roundStock(Math.max(0, ingredient.stock - lotSum))
  const totalStock = roundStock(ingredient.stock)
  const matchesTotal = Math.abs(lotSum + unassigned - totalStock) < 0.001

  let lotPercent = 0
  let unassignedPercent = 0
  if (totalStock > 0) {
    lotPercent = Math.min(100, Math.max(0, Number(((lotSum / totalStock) * 100).toFixed(1))))
    unassignedPercent = Math.min(
      100,
      Math.max(0, Number(((unassigned / totalStock) * 100).toFixed(1))),
    )
  }

  return {
    activeLots,
    depletedLots,
    lotSum,
    unassigned,
    totalStock,
    matchesTotal,
    lotPercent,
    unassignedPercent,
  }
}

export function validateReceiveInput(grams: number, expiresAt: string): string | null {
  if (!Number.isFinite(grams) || grams <= 0 || grams > MAX_STOCK_GRAMS) {
    return '입고량은 0보다 크고 100,000,000g 이하로 입력해 주세요.'
  }
  const trimmed = expiresAt.trim()
  if (trimmed !== '' && !isValidDateString(trimmed)) {
    return '소비기한 날짜 형식을 확인해 주세요.'
  }
  return null
}

export function validateCountInput(grams: number, reason: string, note: string): string | null {
  if (!Number.isFinite(grams) || grams < 0 || grams > MAX_STOCK_GRAMS) {
    return '실사 보유량은 0 이상 100,000,000g 이하로 입력해 주세요.'
  }
  if (reason.trim() === '기타' && note.trim() === '') {
    return '기타 사유를 선택한 경우 메모를 입력해 주세요.'
  }
  return null
}

export function validateDiscardInput(grams: number, maxGrams: number): string | null {
  if (!Number.isFinite(grams) || grams <= 0) {
    return '폐기량은 0보다 크게 입력해 주세요.'
  }
  if (grams > maxGrams) {
    return `선택한 LOT 잔량(${roundStock(maxGrams)}g)을 초과해 폐기할 수 없어요.`
  }
  return null
}

const KIND_LABELS: Record<string, string> = {
  receive: '입고',
  consume: '제조 차감',
  count: '실사',
  discard: '폐기',
  incoming: '입고 예정',
}

export function formatMovementKind(kind: string): string {
  return KIND_LABELS[kind] ?? kind
}

export function formatMovementDelta(delta: number, formatNumber: (v: number) => string): string {
  const clean = roundStock(delta)
  if (clean === 0) return '0g'
  const sign = clean > 0 ? '+' : '-'
  return `${sign}${formatNumber(Math.abs(clean))}g`
}

export function formatShortAt(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (!m) return iso
  return `${m[2]}.${m[3]} ${m[4]}:${m[5]}`
}

export function shortLotId(lotId: string | null): string {
  if (!lotId) return '미지정'
  return lotId.length > 8 ? `LOT-${lotId.slice(0, 6)}` : `LOT-${lotId}`
}
