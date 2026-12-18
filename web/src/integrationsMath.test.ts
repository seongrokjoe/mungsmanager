import { describe, expect, it } from 'vitest'
import {
  calcAvailableFinishedStock,
  calendarEventStatusLabel,
  canConfirmOrder,
  canRegisterInvoice,
  countOrdersByFilter,
  filterOrders,
  formatOrderFilterLabel,
  formatSyncTimestamp,
  getPendingOrderIds,
  isClaimStatus,
  orderStatusTone,
  sortCalendarLinks,
  validateInvoiceInput,
} from './integrationsMath'
import type { CalendarLink, CommerceCommand, CommerceOrder } from './integrationsTypes'
import type { FinishedLot, SalesProduct } from './types'

const sampleOrders: CommerceOrder[] = [
  { id: 'M-003', product: '오리 화식 1팩', quantity: 2, status: '결제완료', changedAt: '2026-12-18T10:00:00+09:00', carrier: null, trackingNumber: null },
  { id: 'M-001', product: '단호박 한입볼 소포장', quantity: 3, status: '배송완료', changedAt: '2026-12-18T09:00:00+09:00', carrier: 'CJ대한통운', trackingNumber: '123456' },
  { id: 'M-002', product: '오리 화식 1팩', quantity: 1, status: '발주확인', changedAt: '2026-12-18T11:00:00+09:00', carrier: null, trackingNumber: null },
  { id: 'M-004', product: '단호박 한입볼 소포장', quantity: 1, status: '반품완료', changedAt: '2026-12-18T12:00:00+09:00', carrier: '한진택배', trackingNumber: '998877' },
  { id: 'M-005', product: '단호박 한입볼 소포장', quantity: 1, status: '교환요청', changedAt: '2026-12-18T12:30:00+09:00', carrier: null, trackingNumber: null },
  { id: 'M-006', product: '오리 화식 1팩', quantity: 1, status: '취소', changedAt: '2026-12-18T13:00:00+09:00', carrier: null, trackingNumber: null },
]

describe('커머스 주문 필터·집계·상태 전이', () => {
  it('상태별 필터와 반품·교환 묶음 필터를 정확히 처리한다', () => {
    expect(filterOrders(sampleOrders, 'all').map((o) => o.id)).toEqual([
      'M-001', 'M-002', 'M-003', 'M-004', 'M-005', 'M-006',
    ])
    expect(filterOrders(sampleOrders, '결제완료').map((o) => o.id)).toEqual(['M-003'])
    expect(filterOrders(sampleOrders, '발주확인').map((o) => o.id)).toEqual(['M-002'])
    expect(filterOrders(sampleOrders, '반품·교환').map((o) => o.id)).toEqual(['M-004', 'M-005'])
    expect(filterOrders(sampleOrders, '취소').map((o) => o.id)).toEqual(['M-006'])

    const counts = countOrdersByFilter(sampleOrders)
    expect(counts).toEqual({
      all: 6,
      결제완료: 1,
      발주확인: 1,
      출고: 0,
      배송중: 0,
      배송완료: 1,
      취소: 1,
      '반품·교환': 2,
    })
  })

  it('발주 확인은 결제완료에서만, 송장 등록은 발주확인에서만 허용한다', () => {
    expect(canConfirmOrder({ status: '결제완료' })).toBe(true)
    expect(canConfirmOrder({ status: '발주확인' })).toBe(false)
    expect(canRegisterInvoice({ status: '발주확인' })).toBe(true)
    expect(canRegisterInvoice({ status: '결제완료' })).toBe(false)
    expect(canRegisterInvoice({ status: '출고' })).toBe(false)
  })

  it('전달 대기 명령에서 대기 중 주문 ID를 추출한다', () => {
    const cmds: CommerceCommand[] = [{ id: 'cmd-1', order: sampleOrders[2] }]
    const ids = getPendingOrderIds(cmds)
    expect(ids.has('M-002')).toBe(true)
    expect(ids.has('M-003')).toBe(false)
  })

  it('송장 등록 입력(택배사, 송장번호 1~50자)을 검증한다', () => {
    expect(validateInvoiceInput('CJ대한통운', '1234-5678-9012')).toBeNull()
    expect(validateInvoiceInput('   ', '1234')).not.toBeNull()
    expect(validateInvoiceInput('CJ대한통운', '   ')).not.toBeNull()
    expect(validateInvoiceInput('a'.repeat(51), '1234')).not.toBeNull()
    expect(validateInvoiceInput('CJ대한통운', '9'.repeat(51))).not.toBeNull()
  })

  it('완제품 LOT 잔량 합을 상품 ID 또는 상품명으로 계산한다', () => {
    const products: SalesProduct[] = [
      { id: 'p-duck', name: '오리 화식 1팩', price: 15000, menus: [], active: true },
    ]
    const lots: FinishedLot[] = [
      { id: 'fl-1', productId: 'p-duck', productName: '오리 화식 1팩', producedAt: '2026-12-17', quantity: 5, remaining: 3, batchId: 'b1' },
      { id: 'fl-2', productId: 'p-duck', productName: '오리 화식 1팩', producedAt: '2026-12-18', quantity: 4, remaining: 4, batchId: 'b2' },
      { id: 'fl-3', productId: 'p-muffin', productName: '단호박 한입볼 소포장', producedAt: '2026-12-18', quantity: 6, remaining: 6, batchId: 'b3' },
      { id: 'fl-empty', productId: 'p-duck', productName: '오리 화식 1팩', producedAt: '2026-12-10', quantity: 2, remaining: 0, batchId: 'b0' },
    ]
    expect(calcAvailableFinishedStock('오리 화식 1팩', lots, products)).toBe(7)
    expect(calcAvailableFinishedStock('단호박 한입볼 소포장', lots, products)).toBe(6)
    expect(calcAvailableFinishedStock('없는 상품', lots, products)).toBe(0)
  })
})

describe('캘린더 매핑 정렬 및 포맷', () => {
  it('캘린더 매핑을 날짜·시각 순(시각 없는 생산은 뒤)으로 정렬한다', () => {
    const links: CalendarLink[] = [
      { externalId: 'ext-b', event: { kind: 'batch', id: 'batch-1', date: '2026-12-18', time: '', title: '소포장 생산', status: 'planned' } },
      { externalId: 'ext-2', event: { kind: 'booking', id: 'class-2', date: '2026-12-18', time: '14:00', title: '콩이 수업', status: 'planned' } },
      { externalId: 'ext-1', event: { kind: 'booking', id: 'class-1', date: '2026-12-18', time: '10:30', title: '봄이 수업', status: 'planned' } },
    ]
    expect(sortCalendarLinks(links).map((l) => l.externalId)).toEqual(['ext-1', 'ext-2', 'ext-b'])
  })

  it('상태 톤, 클레임 판별, 시각 및 라벨 포맷이 정확하다', () => {
    expect(isClaimStatus('반품요청')).toBe(true)
    expect(isClaimStatus('교환완료')).toBe(true)
    expect(isClaimStatus('배송완료')).toBe(false)

    expect(orderStatusTone('결제완료')).toBe('warn')
    expect(orderStatusTone('발주확인')).toBe('info')
    expect(orderStatusTone('배송완료')).toBe('done')
    expect(orderStatusTone('반품완료')).toBe('danger')
    expect(orderStatusTone('취소')).toBe('muted')

    expect(calendarEventStatusLabel('planned')).toBe('예정 · 반영됨')
    expect(calendarEventStatusLabel('cancelled')).toBe('취소 · 반영됨')
    expect(formatSyncTimestamp(null)).toBe('아직 없음')
    expect(formatSyncTimestamp('2026-12-18T14:30:15+09:00')).toBe('2026.12.18 14:30:15')
    expect(formatOrderFilterLabel('all')).toBe('전체')
    expect(formatOrderFilterLabel('반품·교환')).toBe('반품·교환')
  })
})
