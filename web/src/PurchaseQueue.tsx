import { useState } from 'react'
import type { Props } from './types'
import type { CatalogPlan, CatalogPurchase, CatalogWorkshop } from './catalogTypes'
import { grams, Modal, won } from './ui'

export default function PurchaseQueue({state,session,mutate,busy,from,to}:Props){
  const w=state.workshop as CatalogWorkshop
  const plan=state.plan as CatalogPlan
  const {purchaseLimit}=state
  const [confirm,set]=useState<{action:'approve'|'cancel';request:CatalogPurchase}>()
  const pending=w.purchases.filter(p=>p.status==='ApprovalRequired')
  const recent=w.purchases.filter(p=>p.status!=='ApprovalRequired').slice(0,5)
  const manager=session.role!=='staff'
  const purchaseLines=plan.purchaseLines ?? plan.needs.filter(n=>n.packs>0).map(n=>({ingredientId:n.ingredientId}))
  const unavailable=plan.unavailable ?? []
  const overlap=pending.some(p=>p.lines.some(l=>purchaseLines.some(n=>n.ingredientId===l.ingredientId)))
  const title=(r:CatalogPurchase)=>r.from+(r.from!==r.to?' ~ '+r.to:'')+' · '+r.actor+' 요청'
  async function decide(){
    if(!confirm)return
    const {action,request}=confirm
    if(await mutate('/api/purchases/'+request.id+'/'+action,{},action==='approve'?'입고 예정량을 늘렸어요.':'구매 요청을 취소했어요.'))set(undefined)
  }
  if(!w.purchases.length&&!purchaseLines.length&&!unavailable.length)return null
  return <section className="stack card no-print">
    <div className="between wrap"><h2>구매 요청</h2><span className={'pill '+(pending.length?'warn':'demo')}>승인 대기 {pending.length}건</span></div>
    <p className="small muted">모든 기간의 요청을 보여 드려요. 체험용 승인은 입고 예정량에만 반영되며 주문이나 결제는 진행하지 않아요.</p>
    {unavailable.length>0 ? (
      <p className="warning">구매 불가 재료({unavailable.length}종)가 있어 요청할 수 없어요. 품절 해제 또는 대체 상품을 먼저 확인해 주세요.</p>
    ) : !!purchaseLines.length&&(overlap?<p className="notice">현재 목록과 겹치는 요청이 승인 대기 중이에요.</p>:
      <button className="btn primary" disabled={busy} onClick={()=>mutate('/api/purchases',{from,to},'선택 기간의 구매 요청을 등록했어요.')}>선택 기간 {purchaseLines.length}종 승인 요청</button>)}
    {pending.map(r=><div className="stack mg-details" key={r.id}>
      <b>{title(r)}</b>
      <ul className="mg-list">{r.lines.map(l=>{
        const ingName=w.ingredients.find(i=>i.id===l.ingredientId)?.name??l.ingredientId
        const label=l.name&&l.name!==ingName?`${ingName} (${l.name})`:ingName
        const sub=l.subtotal??l.packPrice*l.packs
        return <li key={l.productId??l.ingredientId}>
          <span>{label}<br/><small className="muted">{l.supplier||'구매처 미지정'}{l.reason?` · ${l.reason}`:''}</small></span>
          <span>{grams(l.packGrams)} × {l.packs}팩{manager&&<><br/><small className="muted">한 팩 {won(l.packPrice)} · 소계 {won(sub)}</small></>}</span>
        </li>
      })}</ul>
      {manager&&r.supplierTotals&&r.supplierTotals.length>0&&<div className="stack" style={{gap:'4px'}}>
        {r.supplierTotals.map(t=><div key={t.supplier||'none'} className="between wrap small muted tabular">
          <span>{t.supplier||'구매처 미지정'} · {t.reason}</span>
          <span>{t.shippingFee>0?`배송비 ${won(t.shippingFee)} · `:''}{won(t.amount)}</span>
        </div>)}
      </div>}
      {manager&&<>
        <div className="between wrap"><strong>예상 {won(r.amount)} <small className="muted">(배송비 포함)</small></strong><span className="small muted">건별 한도 {won(purchaseLimit)}</span></div>
        {r.amount>purchaseLimit&&<p className="warning">한도를 초과해 승인할 수 없어요.</p>}
        <div className="row wrap">
          <button className="btn" onClick={()=>set({action:'cancel',request:r})}>요청 취소</button>
          <button className="btn primary" disabled={busy||r.amount>purchaseLimit} onClick={()=>set({action:'approve',request:r})}>모의 승인</button>
        </div>
      </>}
    </div>)}
    {recent.length>0&&<details className="mg-details">
      <summary>최근 처리한 구매 요청</summary>
      <ul className="mg-list">{recent.map(r=><li key={r.id}><span>{title(r)}<br/><small>{r.lines.length}종 {manager&&`${won(r.amount)} (배송비 포함)`}</small></span>
        <span>{r.decidedBy} · {r.status==='Completed'?'승인':'취소'}</span></li>)}</ul>
    </details>}
    {confirm&&<Modal title={confirm.action==='approve'?'모의 승인할까요?':'요청을 취소할까요?'} onClose={()=>set(undefined)}>
      <div className="stack">
        <b>{title(confirm.request)}</b>
        <p>{confirm.request.lines.length}종 · {won(confirm.request.amount)} (배송비 포함)</p>
        {confirm.request.supplierTotals&&confirm.request.supplierTotals.length>0&&<div className="stack" style={{gap:'4px'}}>
          {confirm.request.supplierTotals.map(t=><div key={t.supplier||'none'} className="between small muted tabular">
            <span>{t.supplier||'구매처 미지정'} ({t.shippingFee>0?`배송비 ${won(t.shippingFee)}`:'무료배송'})</span>
            <span>{won(t.amount)}</span>
          </div>)}
        </div>}
        <p className="notice">{confirm.action==='approve'?'현재 장보기와 선택 상품·수량·가격·배송 조건이 같을 때만 입고 예정에 반영해요. 실제 결제는 없어요.':'이 요청을 종료해요. 보유량과 입고 예정량은 그대로 유지돼요.'}</p>
        <button className="btn primary" disabled={busy} onClick={decide}>{confirm.action==='approve'?'입고 예정 반영':'요청 취소 확정'}</button>
      </div>
    </Modal>}
  </section>
}
