import type { SettlementProduct } from './types'

export const MAX_CLASS_PRICE = 10_000_000
export const MAX_SETTLEMENT_DAYS = 366

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const pctFmt = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 })

export function isValidIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

export function monthRange(today: string, shiftMonths = 0): { from: string; to: string } {
  const [y, m] = today.split('-').map(Number)
  const start = new Date(Date.UTC(y, m - 1 + shiftMonths, 1))
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0))
  return {
    from: start.toISOString().slice(0, 10),
    to: end.toISOString().slice(0, 10),
  }
}

export function settlementDaysInclusive(from: string, to: string): number {
  if (!isValidIsoDate(from) || !isValidIsoDate(to)) return 0
  const s = Date.parse(from + 'T00:00:00Z')
  const e = Date.parse(to + 'T00:00:00Z')
  return Math.round((e - s) / 86_400_000) + 1
}

export function validateSettlementRange(from: string, to: string): string | null {
  if (!isValidIsoDate(from) || !isValidIsoDate(to)) {
    return '조회 시작일과 종료일을 확인해 주세요.'
  }
  const days = settlementDaysInclusive(from, to)
  if (days < 1) {
    return '종료일은 시작일 이후로 선택해 주세요.'
  }
  if (days > MAX_SETTLEMENT_DAYS) {
    return `정산 기간은 최대 ${MAX_SETTLEMENT_DAYS}일까지 조회할 수 있어요.`
  }
  return null
}

export function validateClassPrice(
  raw: string,
  allowEmpty: boolean,
): { value: number | null; error: string | null } {
  const trimmed = raw.trim()
  if (!trimmed) {
    return allowEmpty
      ? { value: null, error: null }
      : { value: null, error: '수업료를 입력해 주세요.' }
  }
  const num = Number(trimmed)
  if (!Number.isInteger(num) || num < 0 || num > MAX_CLASS_PRICE) {
    return {
      value: null,
      error: `수업료는 0원 이상 ${MAX_CLASS_PRICE.toLocaleString('ko-KR')}원 이하의 정수로 입력해 주세요.`,
    }
  }
  return { value: num, error: null }
}

export function formatMargin(margin: number | null | undefined): string {
  if (margin === null || margin === undefined || !Number.isFinite(margin)) return '0%'
  return `${pctFmt.format(margin)}%`
}

export function formatSignedWon(value: number): string {
  const rounded = Math.round(value)
  if (rounded > 0) return `+${rounded.toLocaleString('ko-KR')}원`
  if (rounded < 0) return `-${Math.abs(rounded).toLocaleString('ko-KR')}원`
  return '0원'
}

export function isCostUnconfirmed(product: Pick<SettlementProduct, 'unitMaterialCost'>): boolean {
  return product.unitMaterialCost === null || product.unitMaterialCost === undefined
}
