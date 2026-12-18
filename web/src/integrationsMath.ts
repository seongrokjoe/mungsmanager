import type { FinishedLot, SalesProduct } from './types'
import type {
  CalendarLink,
  CommerceCommand,
  CommerceOrder,
  OrderStatusFilter,
} from './integrationsTypes'

export const CLAIM_STATUSES = new Set(['반품요청', '반품완료', '교환요청', '교환완료'])
export const MAX_INVOICE_FIELD_LENGTH = 50
export const CARRIER_PRESETS = ['CJ대한통운', '한진택배', '롯데택배', '우체국택배'] as const

export function isClaimStatus(status: string): boolean {
  return CLAIM_STATUSES.has(status)
}

export function matchesOrderFilter(order: Pick<CommerceOrder, 'status'>, filter: OrderStatusFilter): boolean {
  if (filter === 'all') return true
  if (filter === '반품·교환') return isClaimStatus(order.status)
  return order.status === filter
}

export function filterOrders(orders: CommerceOrder[], filter: OrderStatusFilter): CommerceOrder[] {
  return [...orders]
    .filter((o) => matchesOrderFilter(o, filter))
    .sort((a, b) => a.id.localeCompare(b.id))
}

export function countOrdersByFilter(orders: CommerceOrder[]): Record<OrderStatusFilter, number> {
  const counts: Record<OrderStatusFilter, number> = {
    all: orders.length,
    결제완료: 0,
    발주확인: 0,
    출고: 0,
    배송중: 0,
    배송완료: 0,
    취소: 0,
    '반품·교환': 0,
  }
  for (const o of orders) {
    if (isClaimStatus(o.status)) {
      counts['반품·교환'] += 1
    } else if (o.status in counts) {
      counts[o.status as OrderStatusFilter] += 1
    }
  }
  return counts
}

export function getPendingOrderIds(commands: CommerceCommand[]): Set<string> {
  return new Set(commands.map((c) => c.order.id))
}

export function canConfirmOrder(order: Pick<CommerceOrder, 'status'>): boolean {
  return order.status === '결제완료'
}

export function canRegisterInvoice(order: Pick<CommerceOrder, 'status'>): boolean {
  return order.status === '발주확인'
}

export function validateInvoiceInput(carrier: string, trackingNumber: string): string | null {
  const c = carrier.trim()
  const t = trackingNumber.trim()
  if (!c) return '택배사를 입력해 주세요.'
  if (c.length > MAX_INVOICE_FIELD_LENGTH) {
    return `택배사는 최대 ${MAX_INVOICE_FIELD_LENGTH}자까지 입력할 수 있어요.`
  }
  if (!t) return '송장번호를 입력해 주세요.'
  if (t.length > MAX_INVOICE_FIELD_LENGTH) {
    return `송장번호는 최대 ${MAX_INVOICE_FIELD_LENGTH}자까지 입력할 수 있어요.`
  }
  return null
}

/**
 * 송장 등록 전 해당 상품의 현재 완제품 LOT 잔량 합을 계산한다.
 */
export function calcAvailableFinishedStock(
  productName: string,
  finishedLots: FinishedLot[],
  products: SalesProduct[] = [],
): number {
  const matchedProduct = products.find((p) => p.name === productName)
  return finishedLots
    .filter((lot) => {
      if (lot.remaining <= 0) return false
      if (matchedProduct && lot.productId) return lot.productId === matchedProduct.id
      return lot.productName === productName
    })
    .reduce((sum, lot) => sum + lot.remaining, 0)
}

export function sortCalendarLinks(links: CalendarLink[]): CalendarLink[] {
  return [...links].sort((a, b) => {
    const aKey = `${a.event.date} ${a.event.time || '99:99'} ${a.event.id}`
    const bKey = `${b.event.date} ${b.event.time || '99:99'} ${b.event.id}`
    return aKey.localeCompare(bKey)
  })
}

export function orderStatusTone(status: string): 'info' | 'warn' | 'danger' | 'done' | 'muted' {
  if (status === '결제완료') return 'warn'
  if (status === '발주확인' || status === '출고' || status === '배송중') return 'info'
  if (status === '배송완료') return 'done'
  if (isClaimStatus(status)) return 'danger'
  return 'muted'
}

export function calendarEventStatusLabel(status: string): string {
  if (status === 'planned') return '예정 · 반영됨'
  if (status === 'completed') return '완료 · 반영됨'
  if (status === 'cancelled') return '취소 · 반영됨'
  return status
}

export function formatSyncTimestamp(iso: string | null): string {
  if (!iso) return '아직 없음'
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/)
  if (!m) return iso
  return `${m[1]}.${m[2]}.${m[3]} ${m[4]}:${m[5]}${m[6] ? ':' + m[6] : ''}`
}

export function formatOrderFilterLabel(filter: OrderStatusFilter): string {
  return filter === 'all' ? '전체' : filter
}
