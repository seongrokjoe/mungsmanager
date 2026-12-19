import type { PriceChange, ReceiptPreview, SupplierProduct } from './catalogTypes'

export const MAX_PRICE_WON = 1_000_000_000
export const MAX_RECEIPT_SHIPPING_WON = 10_000_000
export const MAX_PACK_GRAMS = 100_000_000
export const MAX_URL_LENGTH = 2048

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export interface CatalogDraft {
  isDefault: boolean
  supplier: string
  name: string
  packGrams: number
  packPrice: number
  shippingFee: number
  freeShippingThreshold: number
  leadDays: number
  priority: number
  url: string
}

export interface ReceiptItemDraft {
  name: string
  quantity: string
  amount: string
  expiresAt: string
}

export interface UnitPricePoint {
  label: string
  at: string
  unitPrice: number
  productName: string
  supplier: string
  source: string
}

export interface ChartCoord {
  x: number
  y: number
  point: UnitPricePoint
}

export function unitPricePerGram(packPrice: number, packGrams: number): number {
  if (!Number.isFinite(packPrice) || !Number.isFinite(packGrams) || packGrams <= 0) return 0
  return packPrice / packGrams
}

const unitFmt = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 })

export function formatUnitPrice(value: number): string {
  if (!Number.isFinite(value)) return '0원/g'
  return `${unitFmt.format(value)}원/g`
}

export function isValidIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

export function isSafeExternalUrl(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return false
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

export function sortCatalogProducts(products: SupplierProduct[]): SupplierProduct[] {
  return [...products].sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1
    if (a.soldOut !== b.soldOut) return a.soldOut ? 1 : -1
    if (a.priority !== b.priority) return a.priority - b.priority
    if (a.leadDays !== b.leadDays) return a.leadDays - b.leadDays
    const aDef = a.isDefault ? 1 : 0
    const bDef = b.isDefault ? 1 : 0
    if (aDef !== bDef) return bDef - aDef
    return a.id.localeCompare(b.id)
  })
}

export function validateCatalogDraft(draft: CatalogDraft): string | null {
  const supplier = draft.supplier.trim()
  const name = draft.name.trim()
  if (!draft.isDefault && (!supplier || supplier.length > 100)) {
    return '구매처 이름은 1~100자로 입력해 주세요.'
  }
  if (supplier.length > 100) {
    return '구매처 이름은 최대 100자까지 입력할 수 있어요.'
  }
  if (!name || name.length > 100) {
    return '상품명은 1~100자로 입력해 주세요.'
  }
  if (!Number.isFinite(draft.packGrams) || draft.packGrams < 1 || draft.packGrams > MAX_PACK_GRAMS) {
    return '포장 중량은 1~100,000,000g으로 입력해 주세요.'
  }
  for (const [label, amount] of [
    ['가격', draft.packPrice],
    ['배송비', draft.shippingFee],
    ['무료배송 기준', draft.freeShippingThreshold],
  ] as const) {
    if (!Number.isFinite(amount) || amount < 0 || amount > MAX_PRICE_WON || !Number.isInteger(amount)) {
      return `${label}은(는) 0원 이상 10억 원 이하의 정수로 입력해 주세요.`
    }
  }
  if (!Number.isInteger(draft.leadDays) || draft.leadDays < 0) {
    return '배송 소요일은 0 이상의 정수로 입력해 주세요.'
  }
  if (!Number.isInteger(draft.priority) || draft.priority < 1) {
    return '우선순위는 1 이상의 정수로 입력해 주세요.'
  }
  if (draft.url.trim().length > MAX_URL_LENGTH) {
    return `상품 주소는 최대 ${MAX_URL_LENGTH}자까지 입력할 수 있어요.`
  }
  return null
}

/**
 * 최근 순으로 내려오는 PriceChange[]를 시간 오름차순 단가 추이 점으로 변환한다.
 * 이력이 1건 이상이면 최초 변경 직전 단가(oldUnitPrice)를 시작점으로 포함해 변화를 선으로 표현한다.
 */
export function buildUnitPriceSeries(history: PriceChange[]): UnitPricePoint[] {
  if (history.length === 0) return []
  const ordered = [...history].reverse()
  const points: UnitPricePoint[] = []
  const first = ordered[0]
  points.push({
    label: '변경 전',
    at: first.at,
    unitPrice: first.oldUnitPrice,
    productName: first.name,
    supplier: first.supplier,
    source: '이전 단가',
  })
  for (const h of ordered) {
    const m = h.at.match(/^(\d{4})-(\d{2})-(\d{2})/)
    const label = m ? `${m[2]}.${m[3]}` : h.at.slice(0, 10)
    points.push({
      label,
      at: h.at,
      unitPrice: h.newUnitPrice,
      productName: h.name,
      supplier: h.supplier,
      source: h.source,
    })
  }
  return points
}

export function computeChartCoords(
  points: UnitPricePoint[],
  width: number,
  height: number,
  padX = 48,
  padY = 24,
): { coords: ChartCoord[]; min: number; max: number } {
  if (points.length === 0) return { coords: [], min: 0, max: 0 }
  const values = points.map((p) => p.unitPrice)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min
  const plotW = Math.max(1, width - padX * 2)
  const plotH = Math.max(1, height - padY * 2)

  const coords: ChartCoord[] = points.map((point, idx) => {
    const x =
      points.length === 1
        ? padX + plotW / 2
        : padX + (plotW * idx) / (points.length - 1)
    const ratio = span > 0 ? (point.unitPrice - min) / span : 0.5
    const y = padY + plotH * (1 - ratio)
    return {
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      point,
    }
  })
  return { coords, min, max }
}

export function parseReceiptShippingFee(raw: string): number {
  const trimmed = raw.trim()
  if (!trimmed) return 0
  return Number(trimmed)
}

export function validateReceiptDraft(
  supplier: string,
  date: string,
  items: ReceiptItemDraft[],
  shippingFeeText = '',
): string | null {
  if (!supplier.trim() || supplier.trim().length > 100) {
    return '구매처를 1~100자로 입력해 주세요.'
  }
  if (!isValidIsoDate(date.trim())) {
    return '구매일을 확인해 주세요.'
  }
  const shippingFee = parseReceiptShippingFee(shippingFeeText)
  if (!Number.isInteger(shippingFee) || shippingFee < 0 || shippingFee > MAX_RECEIPT_SHIPPING_WON) {
    return '영수증 배송비는 0~1천만 원 사이의 정수로 입력해 주세요.'
  }
  if (items.length === 0 || items.length > 200) {
    return '영수증 품목은 1~200줄까지 입력할 수 있어요.'
  }
  for (let i = 0; i < items.length; i++) {
    const row = items[i]
    const n = i + 1
    if (!row.name.trim() || row.name.trim().length > 200) {
      return `${n}번째 품목명을 1~200자로 입력해 주세요.`
    }
    const qty = Number(row.quantity)
    if (!Number.isInteger(qty) || qty <= 0) {
      return `${n}번째 품목 수량은 1 이상의 정수로 입력해 주세요.`
    }
    const amount = Number(row.amount)
    if (!Number.isInteger(amount) || amount < 0 || amount > MAX_PRICE_WON * qty) {
      return `${n}번째 품목 합계 금액은 0원 이상의 정수로 입력해 주세요.`
    }
    if (row.expiresAt.trim() !== '' && !isValidIsoDate(row.expiresAt.trim())) {
      return `${n}번째 품목의 소비기한 날짜를 확인해 주세요.`
    }
  }
  return null
}

export function canConfirmReceiptPreview(preview: ReceiptPreview | null): boolean {
  if (!preview || preview.alreadyConfirmed || preview.lines.length === 0) return false
  return preview.lines.every((l) => l.productId !== null)
}

export function receiptMatchLabel(match: string): string {
  if (match === 'exact') return '정확 일치'
  if (match === 'contains') return '부분 일치'
  if (match === 'ambiguous') return '다중 후보'
  return '미매칭'
}

export function priceSourceLabel(source: string): string {
  if (source === 'manual') return '직접 수정'
  if (source === 'receipt') return '영수증'
  if (source === 'mock') return '모의'
  return source
}

export function formatHistoryDateTime(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (!m) return iso
  return `${m[2]}.${m[3]} ${m[4]}:${m[5]}`
}
