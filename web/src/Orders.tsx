import { useEffect, useState } from 'react'
import { Truck } from 'lucide-react'
import type { Props } from './types'

interface Summary {
  orders: { id: string; product: string; quantity: number; status: string }[]
  products: { name: string; ordered: number; cancelled: number; shipped: number; open: number; planned: number; completed: number; available: number; missing: number }[]
}

export default function Orders(p: Props) {
  const [state, set] = useState<Summary>()
  const [error, fail] = useState(false)
  const [shipNote, setShipNote] = useState('')
  const shipments = p.state.workshop.shipments ?? []

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/mock/store', { signal: controller.signal })
      .then(r => { if (!r.ok) throw Error(); return r.json() })
      .then(set)
      .catch(() => { if (!controller.signal.aborted) fail(true) })
    return () => controller.abort()
  }, [p.state.revision])

  async function ship(orderId: string) {
    setShipNote('')
    if (shipments.some(s => s.orderId === orderId)) {
      const msg = '이미 출고 처리된 주문이에요.'
      setShipNote(msg)
      p.toast(msg)
      return
    }
    const ok = await p.mutate(
      '/api/mock/orders/' + encodeURIComponent(orderId) + '/ship',
      {},
      `${orderId} 주문을 모의 출고했어요.`,
    )
    if (!ok) {
      setShipNote(`${orderId} 주문을 출고하지 못했어요. 완제품 재고 또는 중복 출고 여부를 확인해 주세요.`)
    }
  }

  if (error) return <p className="warning">주문 예시를 불러오지 못했어요.</p>
  if (!state) return <p className="muted">주문 불러오는 중…</p>

  return <>
    <p className="notice">스마트스토어 연동 체험입니다. 이번 달 가상 주문과 생산 계획을 비교하고, 생산 완료된 완제품 LOT으로 모의 출고할 수 있어요. 실제 발송이나 결제는 진행되지 않아요.</p>
    {shipNote && <p role="alert" className="warning">{shipNote}</p>}
    <div className="grid">{state.products.map(prod => <section key={prod.name} className="card stack">
      <div className="between wrap">
        <h3>{prod.name}</h3>
        <span className={'pill ' + (prod.missing ? 'warn' : '')}>{prod.missing ? '추가 생산 ' + prod.missing + '개' : '수량 충족'}</span>
      </div>
      <div className="mg-data">
        <div><span>총 주문</span><b>{prod.ordered}개</b></div>
        <div><span>취소</span><b>{prod.cancelled}개</b></div>
        <div><span>미출고</span><b className={prod.open > 0 ? 'mg-low' : ''}>{prod.open}개</b></div>
      </div>
      <ul className="mg-list">
        <li><span>생산 예정 / 완료</span><b>{prod.planned}개 / {prod.completed}개</b></li>
        <li><span>출고 완료</span><b>{prod.shipped}개</b></li>
        <li><span>판매 가능</span><b>{prod.available}개</b></li>
      </ul>
    </section>)}</div>
    <section className="card stack">
      <div className="between wrap">
        <h2>주문별 처리 상태</h2>
        <span className="small muted">모의 출고는 생산일 순 LOT 차감</span>
      </div>
      <ul className="mg-list">{state.orders.map(o => {
        const record = shipments.find(s => s.orderId === o.id)
        const pillClass = o.status === '주문취소' ? 'pill warn' : o.status === '배송완료' ? 'pill' : 'pill demo'
        return <li key={o.id} className="mg-order-row">
          <div>
            <b>{o.product} · {o.quantity}개</b>
            <br />
            <small className="muted tabular">{o.id}{record ? ` · ${record.shippedAt} 출고` : ''}</small>
          </div>
          <div className="row wrap mg-order-actions">
            <span className={pillClass}>{o.status}</span>
            {o.status === '주문접수' && (
              <button
                type="button"
                className="btn small primary"
                disabled={p.busy}
                onClick={() => void ship(o.id)}
              >
                <Truck size={15} />출고 처리
              </button>
            )}
          </div>
        </li>
      })}</ul>
    </section>
  </>
}
