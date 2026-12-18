import { useMemo, useState } from 'react'
import { Info, Search } from 'lucide-react'
import type { CommerceOrder, Props } from './types'
import { Modal, won } from './ui'
import './orders.css'

type OrderStage =
  | 'all'
  | '결제완료'
  | '발주확인'
  | '출고·배송중'
  | '배송완료'
  | '취소·반품·교환'

const STAGE_ORDER: readonly OrderStage[] = [
  'all',
  '결제완료',
  '발주확인',
  '출고·배송중',
  '배송완료',
  '취소·반품·교환',
] as const

const STAGE_LABELS: Record<OrderStage, string> = {
  all: '전체',
  결제완료: '결제완료',
  발주확인: '발주확인',
  '출고·배송중': '출고·배송중',
  배송완료: '배송완료',
  '취소·반품·교환': '취소·반품·교환',
}

function stageOfStatus(status: string): Exclude<OrderStage, 'all'> {
  if (status === '결제완료' || status === '주문접수') return '결제완료'
  if (status === '발주확인') return '발주확인'
  if (status === '출고' || status === '배송중') return '출고·배송중'
  if (status === '배송완료') return '배송완료'
  return '취소·반품·교환'
}

function badgeTone(status: string): string {
  const stage = stageOfStatus(status)
  if (stage === '배송완료') return 'ok'
  if (stage === '취소·반품·교환') return 'danger'
  if (stage === '결제완료' || stage === '발주확인') return 'warn'
  return ''
}

function formatOrderDate(value: string | null | undefined): string {
  if (!value) return '—'
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/)
  if (!m) return value
  return m[4] ? `${m[2]}.${m[3]} ${m[4]}:${m[5]}` : `${m[1]}-${m[2]}-${m[3]}`
}

export default function Orders(props: Props) {
  const { state, session } = props
  const manager = session.role !== 'staff'
  const orders: CommerceOrder[] = state.workshop.commerceOrders ?? []

  const [stage, setStage] = useState<OrderStage>('all')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<CommerceOrder | null>(null)

  const counts = useMemo(() => {
    const map: Record<OrderStage, number> = {
      all: orders.length,
      결제완료: 0,
      발주확인: 0,
      '출고·배송중': 0,
      배송완료: 0,
      '취소·반품·교환': 0,
    }
    for (const o of orders) {
      map[stageOfStatus(o.status)] += 1
    }
    return map
  }, [orders])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return [...orders]
      .filter((o) => {
        if (stage !== 'all' && stageOfStatus(o.status) !== stage) return false
        if (!q) return true
        const fields = [
          o.id,
          o.product,
          o.status,
          o.ordererName ?? '',
          o.shippingRegion ?? '',
          o.carrier ?? '',
          o.trackingNumber ?? '',
        ]
        return fields.some((f) => f.toLowerCase().includes(q))
      })
      .sort((a, b) => {
        const da = a.orderedAt ?? a.changedAt ?? ''
        const db = b.orderedAt ?? b.changedAt ?? ''
        if (da !== db) return db.localeCompare(da)
        return b.id.localeCompare(a.id)
      })
  }, [orders, stage, query])

  return (
    <div className="ord">
      <div className="ord-banner" role="note">
        <Info size={18} />
        <span>
          현재 가상 주문입니다. 실제 스마트스토어 연결은 승인 후 진행합니다. 주문 확인·송장 등록 등 처리는 스마트스토어에서 진행해 주세요.
        </span>
      </div>

      <section className="ord-card">
        <div className="ord-chips" role="group" aria-label="주문 단계 필터">
          {STAGE_ORDER.map((s) => (
            <button
              key={s}
              type="button"
              className={`ord-chip${stage === s ? ' active' : ''}`}
              aria-pressed={stage === s}
              onClick={() => setStage(s)}
            >
              <span>{STAGE_LABELS[s]}</span>
              <span className="ord-chip-count num">{counts[s]}</span>
            </button>
          ))}
        </div>

        <div className="ord-search-row">
          <label className="ord-search">
            <Search size={17} />
            <input
              type="search"
              aria-label="주문 검색"
              placeholder="주문번호, 상품명, 주문자, 배송 지역, 송장번호 검색"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <span className="small muted num">표시 {filtered.length}건</span>
        </div>

        {filtered.length === 0 ? (
          <div className="ord-empty">
            {orders.length === 0
              ? '표시할 가상 주문이 아직 없어요.'
              : '검색 조건에 맞는 주문이 없어요.'}
          </div>
        ) : (
          <div className="ord-table" role="table" aria-label="주문 목록">
            <div
              className={`ord-row ord-thead${manager ? '' : ' staff-cols'}`}
              role="row"
            >
              <span role="columnheader">주문일</span>
              <span role="columnheader">상품 · 수량</span>
              <span role="columnheader">주문자 · 지역</span>
              {manager && <span className="ord-cell r" role="columnheader">금액</span>}
              <span role="columnheader">상태</span>
              <span className="ord-cell r" role="columnheader">상세</span>
            </div>

            {filtered.map((o) => (
              <div
                key={o.id}
                className={`ord-row${manager ? '' : ' staff-cols'}`}
                role="row"
              >
                <div className="ord-cell num" role="cell">
                  <span className="ord-mlabel">주문일</span>
                  {formatOrderDate(o.orderedAt ?? o.changedAt)}
                  <div className="small muted">{o.id}</div>
                </div>
                <div className="ord-cell" role="cell">
                  <strong>{o.product}</strong>{' '}
                  <span className="num muted">· {o.quantity}개</span>
                  {o.trackingNumber && (
                    <div className="small muted num">
                      {o.carrier ? `${o.carrier} ` : ''}
                      {o.trackingNumber}
                    </div>
                  )}
                </div>
                <div className="ord-cell" role="cell">
                  <span className="ord-mlabel">주문자</span>
                  {o.ordererName ?? '미기재'}
                  {o.shippingRegion && (
                    <div className="small muted">{o.shippingRegion}</div>
                  )}
                </div>
                {manager && (
                  <div className="ord-cell r num" role="cell">
                    <span className="ord-mlabel">금액</span>
                    <strong>{o.amount != null && o.amount > 0 ? won(o.amount) : '—'}</strong>
                  </div>
                )}
                <div className="ord-cell" role="cell">
                  <span className={`ord-badge ${badgeTone(o.status)}`}>{o.status}</span>
                </div>
                <div className="ord-cell r" role="cell">
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => setSelected(o)}
                  >
                    상세
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {selected && (
        <Modal title="주문 상세 (조회 전용)" onClose={() => setSelected(null)}>
          <div className="stack">
            <div className="between wrap">
              <strong className="num">{selected.id}</strong>
              <span className={`ord-badge ${badgeTone(selected.status)}`}>{selected.status}</span>
            </div>
            <div className="ord-detail-list num">
              <div className="ord-detail-row">
                <span>주문일</span>
                <strong>{formatOrderDate(selected.orderedAt ?? selected.changedAt)}</strong>
              </div>
              <div className="ord-detail-row">
                <span>상품</span>
                <strong>{selected.product}</strong>
              </div>
              <div className="ord-detail-row">
                <span>수량</span>
                <strong>{selected.quantity}개</strong>
              </div>
              {manager && (
                <div className="ord-detail-row">
                  <span>금액</span>
                  <strong>
                    {selected.amount != null && selected.amount > 0 ? won(selected.amount) : '—'}
                  </strong>
                </div>
              )}
              <div className="ord-detail-row">
                <span>주문자</span>
                <strong>{selected.ordererName ?? '미기재'}</strong>
              </div>
              <div className="ord-detail-row">
                <span>연락처</span>
                <strong>
                  {selected.ordererPhone ?? (manager ? '미기재' : '직원 화면 미노출')}
                </strong>
              </div>
              <div className="ord-detail-row">
                <span>배송 지역</span>
                <strong>{selected.shippingRegion ?? '미기재'}</strong>
              </div>
              <div className="ord-detail-row">
                <span>송장</span>
                <strong>
                  {selected.trackingNumber
                    ? `${selected.carrier ? selected.carrier + ' ' : ''}${selected.trackingNumber}`
                    : '미등록'}
                </strong>
              </div>
            </div>
            <p className="small muted">
              현재 가상 주문입니다. 발주 확인·송장 등록 등 처리는 스마트스토어에서 진행해 주세요.
            </p>
          </div>
        </Modal>
      )}
    </div>
  )
}
