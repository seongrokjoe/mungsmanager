import type { Props, State, Workshop } from './types'
import type { WorkTask } from './tasksTypes'

export type OrderStatusFilter =
  | 'all'
  | '결제완료'
  | '발주확인'
  | '출고'
  | '배송중'
  | '배송완료'
  | '취소'
  | '반품·교환'

export const ORDER_STATUS_FILTERS: readonly OrderStatusFilter[] = [
  'all',
  '결제완료',
  '발주확인',
  '출고',
  '배송중',
  '배송완료',
  '취소',
  '반품·교환',
] as const

export interface CallLimit {
  capacity: number
  refillPerSecond: number
  remaining: number
  throttled: boolean
}

export interface SyncStatus {
  mode: 'mock' | 'live' | string
  lastSyncAt: string | null
  cursor: string | null
  lastError: string | null
  failures: number
  retryAt: string | null
  rateLimit: CallLimit
}

export interface IntegrationsOverview {
  commerce: SyncStatus
  calendar: SyncStatus
  pending: number
}

export interface CommerceOrder {
  id: string
  product: string
  quantity: number
  status: string
  changedAt: string
  carrier: string | null
  trackingNumber: string | null
}

export interface CommerceCommand {
  id: string
  order: CommerceOrder
}

export interface CalendarEvent {
  kind: 'booking' | 'batch' | string
  id: string
  date: string
  time: string
  title: string
  status: string
}

export interface CalendarLink {
  externalId: string
  event: CalendarEvent
}

export interface IntegrationsWorkshop extends Workshop {
  commerceOrders?: CommerceOrder[]
  pendingCommerce?: CommerceCommand[]
  commerceCursor?: string | null
  calendarLinks?: CalendarLink[]
  calendarCursor?: string | null
  tasks?: WorkTask[]
}

export interface IntegrationsState extends State {
  workshop: IntegrationsWorkshop
}

export type IntegrationsProps = Props
