import { useMemo, useState } from 'react'
import type { Props } from './types'
import type { CatalogPlan, CatalogPurchase, CatalogWorkshop } from './catalogTypes'
import { DataList, grams, Modal, won, type ListColumn } from './ui'

export default function PurchaseQueue({ state, session, mutate, busy, from, to }: Props) {
  const w = state.workshop as CatalogWorkshop
  const plan = state.plan as CatalogPlan
  const { purchaseLimit } = state
  const [selected, setSelected] = useState<CatalogPurchase>()
  const [confirm, set] = useState<{ action: 'approve' | 'cancel'; request: CatalogPurchase }>()
  const pending = w.purchases.filter(p => p.status === 'ApprovalRequired')
  const recent = w.purchases.filter(p => p.status !== 'ApprovalRequired').slice(0, 5)
  const manager = session.role !== 'staff'
  const purchaseLines = plan.purchaseLines ?? plan.needs.filter(n => n.packs > 0).map(n => ({ ingredientId: n.ingredientId }))
  const unavailable = plan.unavailable ?? []
  const overlap = pending.some(p => p.lines.some(l => purchaseLines.some(n => n.ingredientId === l.ingredientId)))
  const rangeText = (r: CatalogPurchase) => r.from + (r.from !== r.to ? ' ~ ' + r.to : '')
  const title = (r: CatalogPurchase) => rangeText(r) + ' · ' + r.actor + ' 요청'

  const columns: ListColumn<CatalogPurchase>[] = useMemo(() => {
    const cols: ListColumn<CatalogPurchase>[] = [
      {
        key: 'range',
        label: '기간 · 요청자',
        width: 'minmax(0, 1.6fr)',
        mobileRole: 'primary',
        render: r => <span className="dl-title">{title(r)}</span>,
      },
      {
        key: 'items',
        label: '품목',
        width: '80px',
        align: 'right',
        mobileRole: 'secondary',
        render: r => <span className="dl-sub">{r.lines.length}종</span>,
      },
      {
        key: 'status',
        label: '상태',
        width: '104px',
        align: 'center',
        mobileRole: 'rightSub',
        render: r => {
          if (r.status === 'ApprovalRequired') return <span className="dl-status warn">승인 대기</span>
          return (
            <span className={'dl-status ' + (r.status === 'Completed' ? '' : 'muted')}>
              {r.status === 'Completed' ? '승인' : '취소'}{r.decidedBy ? ` · ${r.decidedBy}` : ''}
            </span>
          )
        },
      },
    ]
    if (manager) {
      cols.splice(2, 0, {
        key: 'amount',
        label: '예상 금액',
        width: '116px',
        align: 'right',
        mobileRole: 'right',
        render: r => (
          <b className={r.status === 'ApprovalRequired' && r.amount > purchaseLimit ? 'dl-danger-text' : ''}>
            {won(r.amount)}
          </b>
        ),
      })
    } else {
      cols[1] = { ...cols[1], mobileRole: 'right' }
    }
    return cols
  }, [manager, purchaseLimit])

  async function decide() {
    if (!confirm) return
    const { action, request } = confirm
    if (await mutate('/api/purchases/' + request.id + '/' + action, {}, action === 'approve' ? '입고 예정량을 늘렸어요.' : '구매 요청을 취소했어요.')) {
      set(undefined)
      setSelected(undefined)
    }
  }

  if (!w.purchases.length && !purchaseLines.length && !unavailable.length) return null

  const groups = [
    ...(pending.length ? [{ key: 'pending', label: '승인 대기', items: pending }] : []),
    ...(recent.length ? [{ key: 'recent', label: '최근 처리 내역', items: recent }] : []),
  ]

  return <section className="stack no-print" style={{ paddingTop: '8px' }}>
    <div className="ledger-head">
      <h2>구매 요청</h2>
      <span className={'pill ' + (pending.length ? 'warn' : 'demo')}>승인 대기 {pending.length}건</span>
    </div>
    <p className="small muted">모든 기간의 요청을 보여 드려요. 체험용 승인은 입고 예정량에만 반영되며 주문이나 결제는 진행하지 않아요.</p>

    {unavailable.length > 0 ? (
      <p className="warning">구매 불가 재료({unavailable.length}종)가 있어 요청할 수 없어요. 품절 해제 또는 대체 상품을 먼저 확인해 주세요.</p>
    ) : !!purchaseLines.length && (overlap ? <p className="notice">현재 목록과 겹치는 요청이 승인 대기 중이에요.</p> :
      <button className="btn primary" disabled={busy} onClick={() => mutate('/api/purchases', { from, to }, '선택 기간의 구매 요청을 등록했어요.')}>선택 기간 {purchaseLines.length}종 승인 요청</button>)}

    {groups.length > 0 && (
      <DataList
        plain
        ariaLabel="구매 요청 목록"
        columns={columns}
        groups={groups}
        rowKey={r => r.id}
        onRowClick={r => setSelected(r)}
      />
    )}

    {selected && !confirm && <Modal title={title(selected)} onClose={() => setSelected(undefined)}>
      <div className="stack">
        <div className="between wrap">
          <span className={'pill ' + (selected.status === 'ApprovalRequired' ? 'warn' : selected.status === 'Completed' ? '' : 'demo')}>
            {selected.status === 'ApprovalRequired' ? '승인 대기' : selected.status === 'Completed' ? '승인 완료' : '취소됨'}
          </span>
          {selected.decidedBy && <span className="small muted">처리: {selected.decidedBy}</span>}
        </div>
        <ul className="mg-list">
          {selected.lines.map(l => {
            const ingName = w.ingredients.find(i => i.id === l.ingredientId)?.name ?? l.ingredientId
            const label = l.name && l.name !== ingName ? `${ingName} (${l.name})` : ingName
            const sub = l.subtotal ?? l.packPrice * l.packs
            return <li key={l.productId ?? l.ingredientId}>
              <span>{label}<br /><small className="muted">{l.supplier || '구매처 미지정'}{l.reason ? ` · ${l.reason}` : ''}</small></span>
              <span>{grams(l.packGrams)} × {l.packs}팩{manager && <><br /><small className="muted">한 팩 {won(l.packPrice)} · 소계 {won(sub)}</small></>}</span>
            </li>
          })}
        </ul>
        {manager && selected.supplierTotals && selected.supplierTotals.length > 0 && <div className="stack" style={{ gap: '4px' }}>
          {selected.supplierTotals.map(t => <div key={t.supplier || 'none'} className="between wrap small muted tabular">
            <span>{t.supplier || '구매처 미지정'} · {t.reason}</span>
            <span>{t.shippingFee > 0 ? `배송비 ${won(t.shippingFee)} · ` : ''}{won(t.amount)}</span>
          </div>)}
        </div>}
        {manager && <>
          <div className="between wrap">
            <strong>예상 {won(selected.amount)} <small className="muted">(배송비 포함)</small></strong>
            <span className="small muted">건별 한도 {won(purchaseLimit)}</span>
          </div>
          {selected.status === 'ApprovalRequired' && selected.amount > purchaseLimit && (
            <p className="warning">한도를 초과해 승인할 수 없어요.</p>
          )}
          {selected.status === 'ApprovalRequired' && <div className="row wrap">
            <button className="btn block" onClick={() => set({ action: 'cancel', request: selected })}>요청 취소</button>
            <button className="btn primary block" disabled={busy || selected.amount > purchaseLimit} onClick={() => set({ action: 'approve', request: selected })}>모의 승인</button>
          </div>}
        </>}
      </div>
    </Modal>}

    {confirm && <Modal title={confirm.action === 'approve' ? '모의 승인할까요?' : '요청을 취소할까요?'} onClose={() => set(undefined)}>
      <div className="stack">
        <b>{title(confirm.request)}</b>
        <p>{confirm.request.lines.length}종 · {won(confirm.request.amount)} (배송비 포함)</p>
        {confirm.request.supplierTotals && confirm.request.supplierTotals.length > 0 && <div className="stack" style={{ gap: '4px' }}>
          {confirm.request.supplierTotals.map(t => <div key={t.supplier || 'none'} className="between small muted tabular">
            <span>{t.supplier || '구매처 미지정'} ({t.shippingFee > 0 ? `배송비 ${won(t.shippingFee)}` : '무료배송'})</span>
            <span>{won(t.amount)}</span>
          </div>)}
        </div>}
        <p className="notice">{confirm.action === 'approve' ? '현재 장보기와 선택 상품·수량·가격·배송 조건이 같을 때만 입고 예정에 반영해요. 실제 결제는 없어요.' : '이 요청을 종료해요. 보유량과 입고 예정량은 그대로 유지돼요.'}</p>
        <button className="btn primary" disabled={busy} onClick={decide}>{confirm.action === 'approve' ? '입고 예정 반영' : '요청 취소 확정'}</button>
      </div>
    </Modal>}
  </section>
}
