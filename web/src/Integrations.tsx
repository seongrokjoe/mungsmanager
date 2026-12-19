import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CalendarSync,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FlaskConical,
  RefreshCw,
  ShoppingBag,
  Truck,
} from 'lucide-react'
import { Modal } from './ui'
import {
  CARRIER_PRESETS,
  MAX_INVOICE_FIELD_LENGTH,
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
import {
  ORDER_STATUS_FILTERS,
  type CommerceOrder,
  type IntegrationsOverview,
  type IntegrationsProps,
  type IntegrationsState,
  type OrderStatusFilter,
  type SyncStatus,
} from './integrationsTypes'
import './integrations.css'

export default function Integrations(props: IntegrationsProps) {
  const { session, mutate, busy, go } = props
  const state = props.state as IntegrationsState
  const { workshop } = state
  const isManager = session.role === 'owner' || session.role === 'admin'

  const [overview, setOverview] = useState<IntegrationsOverview | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [refreshTick, setRefreshTick] = useState(0)

  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>('all')

  // 송장 등록 확인 모달 상태
  const [invoiceOrder, setInvoiceOrder] = useState<CommerceOrder | null>(null)
  const [carrier, setCarrier] = useState('')
  const [trackingNumber, setTrackingNumber] = useState('')
  const [invoiceError, setInvoiceError] = useState('')

  useEffect(() => {
    if (!isManager) return
    const controller = new AbortController()
    setLoading(true)
    setLoadError('')
    fetch('/api/integrations', {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null)
        if (!res.ok || !data) {
          throw new Error(data?.message ?? '연동 상태를 불러오지 못했어요.')
        }
        setOverview(data as IntegrationsOverview)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setLoadError(err instanceof Error ? err.message : '연동 상태를 불러오지 못했어요.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [isManager, state.revision, refreshTick])

  const commerceOrders = workshop.commerceOrders ?? []
  const pendingCommerce = workshop.pendingCommerce ?? []
  const calendarLinks = workshop.calendarLinks ?? []
  const tasks = workshop.tasks ?? []
  const finishedLots = workshop.finishedLots ?? []
  const products = workshop.products ?? []

  const pendingOrderIds = useMemo(() => getPendingOrderIds(pendingCommerce), [pendingCommerce])
  const orderCounts = useMemo(() => countOrdersByFilter(commerceOrders), [commerceOrders])
  const visibleOrders = useMemo(
    () => filterOrders(commerceOrders, statusFilter),
    [commerceOrders, statusFilter],
  )
  const sortedCalendarLinks = useMemo(() => sortCalendarLinks(calendarLinks), [calendarLinks])

  const returnTasks = useMemo(
    () => tasks.filter((t) => t.status === 'open' && t.ruleKey === 'return'),
    [tasks],
  )
  const calendarTasks = useMemo(
    () => tasks.filter((t) => t.status === 'open' && t.ruleKey === 'calendar'),
    [tasks],
  )

  const invoiceAvailableStock = useMemo(() => {
    if (!invoiceOrder) return 0
    return calcAvailableFinishedStock(invoiceOrder.product, finishedLots, products)
  }, [invoiceOrder, finishedLots, products])

  const hasMockChannel =
    !overview || overview.commerce.mode === 'mock' || overview.calendar.mode === 'mock'

  if (!isManager) {
    return (
      <section className="intg-card">
        <h2 className="intg-title">접근 권한 필요</h2>
        <p className="muted">스토어·캘린더 연동 화면은 대표와 관리자만 확인할 수 있어요.</p>
      </section>
    )
  }

  async function handleConfirmOrder(order: CommerceOrder) {
    await mutate(
      `/api/commerce/orders/${encodeURIComponent(order.id)}/confirm`,
      {},
      `${order.id} 발주 확인을 저장했어요.`,
    )
  }

  function openInvoiceModal(order: CommerceOrder) {
    setInvoiceOrder(order)
    setCarrier(order.carrier ?? CARRIER_PRESETS[0])
    setTrackingNumber(order.trackingNumber ?? '')
    setInvoiceError('')
  }

  async function handleInvoiceSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!invoiceOrder) return
    const err = validateInvoiceInput(carrier, trackingNumber)
    if (err) {
      setInvoiceError(err)
      return
    }
    setInvoiceError('')
    const ok = await mutate(
      `/api/commerce/orders/${encodeURIComponent(invoiceOrder.id)}/invoice`,
      {
        carrier: carrier.trim(),
        trackingNumber: trackingNumber.trim(),
      },
      `${invoiceOrder.id} 송장을 등록하고 완제품 LOT을 차감했어요.`,
    )
    if (ok) {
      setInvoiceOrder(null)
    }
  }

  function renderChannelCard(
    title: string,
    Icon: typeof ShoppingBag,
    channel: SyncStatus | undefined,
    extraPending?: number,
  ) {
    const isMock = !channel || channel.mode === 'mock'
    return (
      <section className="intg-card" aria-label={`${title} 연동 상태`}>
        <div className="intg-head">
          <h2 className="intg-title">
            <Icon size={18} />
            {title}
          </h2>
          <div className="row" style={{ gap: 'var(--space-2)' }}>
            {typeof extraPending === 'number' && extraPending > 0 && (
              <span className="intg-badge pending num">전달 대기 {extraPending}건</span>
            )}
            <span className={'intg-badge ' + (isMock ? 'mock' : 'live')}>
              {isMock ? '가상 데이터 · Mock' : `실연동 · ${channel.mode}`}
            </span>
          </div>
        </div>

        {!channel ? (
          <p className="intg-empty">{loading ? '연동 상태를 불러오는 중…' : '연동 상태 정보가 없어요.'}</p>
        ) : (
          <>
            <div className="intg-kv-grid num">
              <div className="intg-kv">
                <span>마지막 동기화</span>
                <strong>{formatSyncTimestamp(channel.lastSyncAt)}</strong>
              </div>
              <div className="intg-kv">
                <span>동기화 커서</span>
                <strong>{formatSyncTimestamp(channel.cursor)}</strong>
              </div>
              <div className="intg-kv">
                <span>호출 제한 (잔여 / 한도)</span>
                <strong>
                  {Math.floor(channel.rateLimit.remaining)} / {channel.rateLimit.capacity}회
                  {channel.rateLimit.throttled ? ' · 제한 중' : ''}
                </strong>
              </div>
              <div className="intg-kv">
                <span>토큰 충전 · 연속 실패</span>
                <strong>
                  초당 {channel.rateLimit.refillPerSecond}회 · 실패 {channel.failures}회
                </strong>
              </div>
            </div>

            {channel.lastError && (
              <div className="intg-error-box" role="alert">
                <AlertTriangle size={17} />
                <div>
                  <div>{channel.lastError}</div>
                  {channel.retryAt && (
                    <div className="small num">
                      다음 재시도 예정: {formatSyncTimestamp(channel.retryAt)}
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </section>
    )
  }

  return (
    <div className="intg">
      {/* Mock 가상 데이터 강조 배너 */}
      {hasMockChannel && (
        <section className="intg-mock-banner" aria-label="가상 데이터 연동 안내">
          <div className="intg-mock-banner-body">
            <FlaskConical size={20} />
            <div>
              <strong>가상 데이터(Mock) 연동 모드</strong>
              <p>
                외부 스마트스토어·구글 캘린더로 실제 요청이나 발송을 보내지 않고, 로컬 모의
                어댑터로 동기화·발주 확인·송장 등록 흐름을 검증합니다.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn"
            disabled={loading}
            onClick={() => setRefreshTick((n) => n + 1)}
          >
            <RefreshCw size={16} className={loading ? 'spin' : ''} />
            상태 새로고침
          </button>
        </section>
      )}

      {loadError && (
        <div className="intg-error-box" role="alert">
          <AlertTriangle size={17} />
          <span>{loadError}</span>
        </div>
      )}

      {/* 1. 연동 상태 카드 (커머스 / 캘린더) */}
      <div className="intg-status-grid">
        {renderChannelCard(
          '스마트스토어 (커머스)',
          ShoppingBag,
          overview?.commerce,
          overview?.pending ?? pendingCommerce.length,
        )}
        {renderChannelCard('구글 캘린더', CalendarSync, overview?.calendar)}
      </div>

      {/* 2. 스마트스토어 주문 목록 */}
      <section className="intg-card" aria-label="스마트스토어 주문 목록">
        <div className="intg-head">
          <h2 className="intg-title">
            <ShoppingBag size={18} />
            스마트스토어 주문
            <span className="small muted num">{commerceOrders.length}건</span>
          </h2>
          {(overview?.pending ?? pendingCommerce.length) > 0 && (
            <span className="intg-badge pending num">
              <Clock size={12} />
              전달 대기 {overview?.pending ?? pendingCommerce.length}건
            </span>
          )}
        </div>

        {/* 반품·교환 확인 업무 안내 */}
        {returnTasks.length > 0 && (
          <div className="intg-task-callout">
            <div>
              <strong>반품·교환 확인 업무 {returnTasks.length}건</strong>이 생성되어 있어요. 재입고·교환
              여부는 업무 화면에서 검토해 주세요.
            </div>
            <button type="button" className="btn small" onClick={() => go('tasks')}>
              <ClipboardCheck size={15} />
              업무 화면으로 이동
              <ArrowRight size={14} />
            </button>
          </div>
        )}

        {/* 상태별 필터 */}
        <div className="intg-filters" role="tablist" aria-label="주문 상태 필터">
          {ORDER_STATUS_FILTERS.map((filter) => (
            <button
              key={filter}
              type="button"
              role="tab"
              aria-selected={statusFilter === filter}
              className={'intg-filter-btn num ' + (statusFilter === filter ? 'active' : '')}
              onClick={() => setStatusFilter(filter)}
            >
              <span>{formatOrderFilterLabel(filter)}</span>
              <span>{orderCounts[filter]}</span>
            </button>
          ))}
        </div>

        {visibleOrders.length === 0 ? (
          <p className="intg-empty">
            {commerceOrders.length === 0
              ? '동기화된 스토어 주문이 아직 없어요. 잠시 후 새로고침해 주세요.'
              : '선택한 상태에 해당하는 주문이 없어요.'}
          </p>
        ) : (
          <div className="intg-order-list">
            {visibleOrders.map((order) => {
              const isPending = pendingOrderIds.has(order.id)
              const claim = isClaimStatus(order.status)
              const cancelled = order.status === '취소'
              const tone = orderStatusTone(order.status)
              return (
                <article
                  key={order.id}
                  className={
                    'intg-order-card ' +
                    (claim ? 'is-claim' : cancelled ? 'is-cancelled' : '')
                  }
                >
                  <div>
                    <div className="intg-order-top">
                      <span className="intg-order-id num">{order.id}</span>
                      <div className="row wrap" style={{ gap: 'var(--space-2)' }}>
                        {isPending && <span className="intg-badge pending">전달 대기</span>}
                        <span className={`intg-badge ${tone}`}>{order.status}</span>
                      </div>
                    </div>
                    <h3 className="intg-order-product">
                      {order.product} · <span className="num">{order.quantity}개</span>
                    </h3>
                    <div className="intg-order-meta num">
                      <span>변경 시각: {formatSyncTimestamp(order.changedAt)}</span>
                      {order.carrier && order.trackingNumber && (
                        <span>
                          송장: {order.carrier} · {order.trackingNumber}
                        </span>
                      )}
                    </div>
                  </div>

                  {(canConfirmOrder(order) || canRegisterInvoice(order) || claim) && (
                    <div className="intg-order-actions">
                      {canConfirmOrder(order) && (
                        <button
                          type="button"
                          className="btn primary"
                          disabled={busy}
                          onClick={() => void handleConfirmOrder(order)}
                        >
                          <CheckCircle2 size={16} />
                          발주 확인
                        </button>
                      )}
                      {canRegisterInvoice(order) && (
                        <button
                          type="button"
                          className="btn primary"
                          disabled={busy}
                          onClick={() => openInvoiceModal(order)}
                        >
                          <Truck size={16} />
                          송장 등록
                        </button>
                      )}
                      {claim && (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => go('tasks')}
                        >
                          <ClipboardCheck size={16} />
                          확인 업무 보기
                          <ArrowRight size={14} />
                        </button>
                      )}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </section>

      {/* 3. 캘린더 매핑 목록 */}
      <section className="intg-card" aria-label="캘린더 매핑 목록">
        <div className="intg-head">
          <h2 className="intg-title">
            <CalendarSync size={18} />
            캘린더 매핑
            <span className="small muted num">{sortedCalendarLinks.length}건</span>
          </h2>
          <span className="small muted">내부 수업·생산 ↔ 외부 이벤트 ID</span>
        </div>

        {/* 외부 일정 변경 확인 업무 안내 */}
        {calendarTasks.length > 0 && (
          <div className="intg-task-callout">
            <div>
              <strong>외부 일정 변경 확인 업무 {calendarTasks.length}건</strong>이 있어요. 내부
              예약·생산 반영 여부를 업무 화면에서 확인해 주세요.
            </div>
            <button type="button" className="btn small" onClick={() => go('tasks')}>
              <ClipboardCheck size={15} />
              업무 화면으로 이동
              <ArrowRight size={14} />
            </button>
          </div>
        )}

        {sortedCalendarLinks.length === 0 ? (
          <p className="intg-empty">
            아직 동기화된 캘린더 매핑이 없어요. 자동 동기화 주기 후 새로고침해 주세요.
          </p>
        ) : (
          <div className="intg-cal-table" role="table" aria-label="캘린더 외부 매핑 목록">
            <div className="intg-cal-row intg-cal-head" role="row">
              <span role="columnheader">종류</span>
              <span role="columnheader">일시</span>
              <span role="columnheader">내부 일정</span>
              <span role="columnheader">외부 이벤트 ID</span>
              <span role="columnheader">반영 상태</span>
            </div>
            {sortedCalendarLinks.map((link) => {
              const ev = link.event
              const isBooking = ev.kind === 'booking'
              return (
                <div key={`${ev.kind}-${ev.id}`} className="intg-cal-row" role="row">
                  <div role="cell">
                    <span className="intg-cal-label">종류</span>
                    <span className={'intg-badge ' + (isBooking ? 'info' : 'warn')}>
                      {isBooking ? '수업' : '생산'}
                    </span>
                  </div>
                  <div className="num" role="cell">
                    <span className="intg-cal-label">일시</span>
                    {ev.date} {ev.time || '(생산)'}
                  </div>
                  <div className="intg-cal-wide" role="cell">
                    <span className="intg-cal-label">내부 일정</span>
                    <strong>{ev.title}</strong>
                  </div>
                  <div className="intg-cal-wide" role="cell">
                    <span className="intg-cal-label">외부 이벤트 ID</span>
                    <span className="intg-cal-ext">{link.externalId}</span>
                  </div>
                  <div role="cell">
                    <span className="intg-cal-label">반영 상태</span>
                    <span
                      className={
                        'intg-badge ' + (ev.status === 'cancelled' ? 'muted' : 'done')
                      }
                    >
                      {calendarEventStatusLabel(ev.status)}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* 송장 등록 확인 모달 (완제품 LOT 차감 안내 필수) */}
      {invoiceOrder && (
        <Modal title="송장 등록 및 완제품 출고 확인" onClose={() => setInvoiceOrder(null)}>
          <form className="intg-invoice-form" onSubmit={handleInvoiceSubmit}>
            <div
              className={
                'intg-lot-warn num ' +
                (invoiceAvailableStock < invoiceOrder.quantity ? 'is-short' : '')
              }
            >
              <strong>
                {invoiceOrder.id} · {invoiceOrder.product} {invoiceOrder.quantity}개
              </strong>
              <span>
                송장 등록을 확정하면 주문 상태가 <b>출고</b>로 바뀌며, 해당 제품의{' '}
                <b>완제품 LOT 재고가 생산일 순으로 즉시 차감</b>돼요.
              </span>
              <span>
                현재 출고 가능 완제품 잔량: <b>{invoiceAvailableStock}개</b>
                {invoiceAvailableStock < invoiceOrder.quantity
                  ? ' (재고 부족 — 생산 관리에서 완제품 생산 완료 후 등록해 주세요)'
                  : ''}
              </span>
            </div>

            <div className="field">
              <span>택배사</span>
              <div className="intg-carrier-presets">
                {CARRIER_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={'intg-carrier-chip ' + (carrier === preset ? 'selected' : '')}
                    onClick={() => {
                      setCarrier(preset)
                      setInvoiceError('')
                    }}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <input
                type="text"
                aria-label="택배사 입력"
                required
                maxLength={MAX_INVOICE_FIELD_LENGTH}
                placeholder="택배사 이름 (최대 50자)"
                value={carrier}
                onChange={(e) => {
                  setCarrier(e.target.value)
                  setInvoiceError('')
                }}
              />
            </div>

            <label className="field">
              송장번호
              <input
                type="text"
                aria-label="송장번호 입력"
                required
                maxLength={MAX_INVOICE_FIELD_LENGTH}
                placeholder="예: 6543-2109-8765"
                value={trackingNumber}
                onChange={(e) => {
                  setTrackingNumber(e.target.value)
                  setInvoiceError('')
                }}
              />
            </label>

            {invoiceError && (
              <div className="intg-error-box" role="alert">
                <AlertTriangle size={17} />
                <span>{invoiceError}</span>
              </div>
            )}

            <div className="row">
              <button
                type="button"
                className="btn block"
                disabled={busy}
                onClick={() => setInvoiceOrder(null)}
              >
                취소
              </button>
              <button type="submit" className="btn primary block" disabled={busy}>
                <Truck size={17} />
                출고 · 송장 등록 확정
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
