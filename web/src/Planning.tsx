import { useState } from 'react'
import { AlertTriangle, ArrowRight, CheckCircle2, ChevronDown, ClipboardCopy, Printer, ShoppingBasket, Store, Truck } from 'lucide-react'
import type { Part, Props, Sheet, Workshop } from './types'
import type { CatalogPlan, PurchaseLine } from './catalogTypes'
import { Modal, Period, grams, shortDate, won } from './ui'
import { menuText, recipeFor, statusText } from './Bookings'
import PurchaseQueue from './PurchaseQueue'

export function Planning(props:Props) {
  return <div className="stack planning">
    <Period {...props} today={props.state.today}/>
    <div className="print-heading">Mungs · {props.page==='prep'?'수업 준비표':'장보기 목록'} · {props.from} – {props.to}</div>
    {props.page==='prep'?<Prep {...props}/>:<Shopping {...props}/>}
  </div>
}
const ingredient=(w:Workshop,id:string)=>w.ingredients.find(i=>i.id===id)!

function Shopping(props:Props) {
  const {state:{plan,workshop:w,earlier},from,to,session,go,toast,setRange}=props
  const [manual,show]=useState(false)
  const prices=session.role!=='staff'
  const v7Plan=plan as CatalogPlan
  const needByIngredient=new Map(plan.needs.map(n=>[n.ingredientId,n]))
  const purchaseLines: PurchaseLine[] = v7Plan.purchaseLines ?? plan.needs.filter(n=>n.packs>0).map(n=>{
    const i=ingredient(w,n.ingredientId)
    return {ingredientId:n.ingredientId,supplier:i.supplier,name:i.name,packGrams:i.packGrams,packPrice:i.packPrice,packs:n.packs,subtotal:n.amount}
  })
  const supplierTotals=prices?(v7Plan.supplierTotals??[]):[]
  const supplierTotalMap=new Map(supplierTotals.map(t=>[t.supplier||'구매처 미지정',t]))
  const unavailable=v7Plan.unavailable??[]
  const supplierName=(s:string)=>s||'구매처 미지정'
  const stores=[...new Set(purchaseLines.map(l=>supplierName(l.supplier)))]
  const groups=stores.map(name=>({
    name,
    items:purchaseLines.filter(l=>supplierName(l.supplier)===name),
    total:supplierTotalMap.get(name)
  }))
  const text=[
    'Mungs 장보기 · '+from+(from===to?'':' ~ '+to),
    ...groups.flatMap(g=>[
      '['+g.name+']'+(prices&&g.total?' ('+g.total.reason+')':''),
      ...g.items.map(l=>{
        const i=ingredient(w,l.ingredientId)
        const itemLabel=l.name&&l.name!==i.name?`${i.name} (${l.name})`:i.name
        const sub=l.subtotal??l.packPrice*l.packs
        return itemLabel+' '+grams(l.packGrams)+' × '+l.packs+'팩'+(prices?' · '+won(sub):'')
      }),
      ...(prices&&g.total?['  소계 '+won(g.total.subtotal)+' · 배송비 '+(g.total.shippingFee>0?won(g.total.shippingFee):'무료')+' → '+won(g.total.amount)]:[])
    ]),
    ...(unavailable.length?['[구매 불가]',...unavailable.map(u=>ingredient(w,u.ingredientId).name+' · '+u.reason)]:[]),
    ...(prices&&purchaseLines.length?['구매 예상액 '+won(plan.amount)+' (배송비 포함)']:[])
  ].join('\n')
  async function copy() {
    try {await navigator.clipboard.writeText(text);toast('목록을 복사했어요.')}
    catch {show(true)}
  }
  return <>
    {earlier&&<div className="warning stack">
      <b>아래 목록에 앞선 미완료 일정 {earlier.count}건은 빠져 있어요.</b>
      <p>앞선 일정 포함 시 {earlier.shortages.length
        ? earlier.shortages.map(s=>ingredient(w,s.ingredientId).name+' '+grams(s.grams)).join(', ')+' 부족'
        : '추가 구매가 필요 없어요.'}</p>
      <button className="btn no-print" onClick={()=>setRange(earlier.from,to)}>{shortDate(earlier.from)}부터 합산하기</button>
    </div>}
    <div className="card plan-summary between wrap">
      <div><p>구매 필요 · {purchaseLines.length}종{unavailable.length>0?` (구매 불가 ${unavailable.length}종)`:''}</p>
        <h2>{prices?won(plan.amount):stores.length+'곳'} <small>{prices?'예상 결제액 (배송비 포함)':'구매처'}</small></h2>
      </div>
      {!!(purchaseLines.length||unavailable.length)&&<div className="row no-print">
        <button className="btn" onClick={copy}><ClipboardCopy size={17}/>목록 복사</button>
        <button className="icon-btn desktop-print" onClick={()=>window.print()} aria-label="장보기 인쇄"><Printer size={18}/></button>
      </div>}
    </div>
    <p className="small muted">선택 기간의 예정 수업과 생산에 안전재고를 더하고 보유량 및 입고 예정량을 뺐어요. {prices?'구매처별 배송비와 무료배송 조건을 반영한 예상 결제액이며 실제 주문은 진행되지 않아요.':'실제 주문은 진행되지 않아요.'}</p>
    {unavailable.length>0&&<section className="card stack" aria-label="품절 또는 구매 불가 재료">
      <div className="between wrap">
        <h2 className="row" style={{color:'var(--clay)'}}><AlertTriangle size={19}/>구매 불가 재료 {unavailable.length}종</h2>
        {prices&&<button className="btn small no-print" onClick={()=>go('catalog')}>구매처·가격에서 확인<ArrowRight size={15}/></button>}
      </div>
      <div className="stack">
        {unavailable.map(u=>{
          const i=ingredient(w,u.ingredientId)
          const need=needByIngredient.get(u.ingredientId)
          return <div key={u.ingredientId} className="warning between wrap">
            <div>
              <strong>{i.name}</strong>
              <div className="small">{u.reason}</div>
            </div>
            {need&&<strong className="tabular">{grams(need.shortage)} 부족</strong>}
          </div>
        })}
      </div>
    </section>}
    {!purchaseLines.length&&!unavailable.length&&<p className="card row"><CheckCircle2/>추가로 구매할 재료가 없어요.</p>}
    <div className="grid">
      {groups.map(group=><section className="card" key={group.name}>
        <div className="between wrap">
          <h2 className="row store"><Store size={20}/>{group.name}</h2>
          {prices&&group.total&&<span className={'pill '+(group.total.shippingFee===0?'':'warn')}>
            <Truck size={13}/>{group.total.shippingFee===0?'무료배송':`배송비 ${won(group.total.shippingFee)}`}
          </span>}
        </div>
        {prices&&group.total&&<div className="notice" style={{marginTop:'10px'}}>
          <div className="between wrap tabular">
            <span>상품 소계 {won(group.total.subtotal)}</span>
            <strong>합계 {won(group.total.amount)}</strong>
          </div>
          <div className="small">{group.total.reason}</div>
        </div>}
        {group.items.map(l=>{
          const i=ingredient(w,l.ingredientId)
          const need=needByIngredient.get(l.ingredientId)
          const sub=l.subtotal??l.packPrice*l.packs
          return <div className="shopping-line" key={l.productId??i.id}>
            <div className="between">
              <h3>{i.name}{l.name&&l.name!==i.name&&<small className="muted"> · {l.name}</small>}</h3>
              <strong>{grams(l.packGrams)} × {l.packs}팩</strong>
            </div>
            <div className="between">
              <span className="low">{need?grams(need.shortage)+' 부족':''}</span>
              {prices&&<b>{won(sub)}</b>}
            </div>
            {l.reason&&<p className="small muted">{l.reason}{l.leadDays&&l.leadDays>0?` · 배송 약 ${l.leadDays}일`:''}</p>}
            {need&&<p className="small muted">필요 {grams(need.required)} · 안전 {grams(i.safety)}<br/>보유 {grams(i.stock)} · 입고 예정 {grams(i.incoming)}</p>}
          </div>
        })}
      </section>)}
    </div>
    <PurchaseQueue {...props}/>
    <div className="row wrap no-print">
      <button className="btn" onClick={()=>go('inventory')}>LOT·소비기한에서 입고하기<ArrowRight size={17}/></button>
      {prices&&<button className="btn" onClick={()=>go('catalog')}>구매처·가격 관리</button>}
      <button className="btn" onClick={()=>go('prep')}>준비표 확인</button>
    </div>
    {manual&&<Modal title="장보기 목록" onClose={()=>show(false)}><div className="stack">
      <p>아래 내용을 길게 눌러 복사하세요.</p><textarea rows={10} readOnly value={text} onFocus={e=>e.target.select()}/>
    </div></Modal>}
  </>
}
const rawFmt = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 })
const rawGrams = (value: number) => rawFmt.format(value) + 'g'

function Parts({parts,rawParts,w}:{parts:Part[];rawParts?:Part[]|null;w:Workshop}) {
  return <div className="weights">{parts.map(p=>{
    const raw=rawParts?.find(r=>r.ingredientId===p.ingredientId)?.grams
    const diff=raw!==undefined&&Math.abs(raw-p.grams)>0.0001
    return <div className="between" key={p.ingredientId}>
      <span>{ingredient(w,p.ingredientId).name}</span>
      <span className="weight-val"><b>{grams(p.grams)}</b>{diff&&<small className="raw-sub">원재료 {rawGrams(raw)}</small>}</span>
    </div>
  })}</div>
}
function Weighing({sheet:s,w,prices}:{sheet:Sheet;w:Workshop;prices:boolean}) {
  const booking=w.bookings.find(b=>b.id===s.id)
  const batch=w.batches.find(b=>b.id===s.id)
  const dog=booking&&w.dogs.find(d=>d.id===booking.dogId)
  const activity=booking??batch!
  const title=dog?dog.name+' · '+dog.owner+'님':batch?.name+' '+batch?.quantity+'개'
  return <section className="card stack">
    <div className="between wrap"><h3>{title}</h3><span className="pill">{batch?'생산':'수업'} {statusText[activity.status]}</span></div>
    <p className="muted small">{shortDate(activity.date)} {booking&&booking.time+' · '+booking.staff}</p>
    {!!s.warnings.length&&<p className="warning">식이 주의 · {s.warnings.join(', ')} 포함</p>}
    {booking?.note&&<p className="notice">{booking.note}</p>}
    <p>{menuText(w,activity.menus)}{batch&&' × '+batch.quantity+'개'}</p>
    <Parts parts={s.parts} rawParts={s.rawParts} w={w}/>
    {s.byMenu&&activity.menus.map((m,index)=>{
      const recipe=recipeFor(w,m)
      return <details key={m.recipeId}>
        <summary className="between">{recipe.name} · {m.scale}배{batch?' × '+batch.quantity+'개 총량':''}<ChevronDown size={18}/></summary>
        <Parts parts={s.byMenu![index]} rawParts={s.rawByMenu?.[index]} w={w}/>
        {recipe.method&&<p className="muted small">{recipe.method}</p>}
      </details>
    })}
    {prices&&<div className="between"><span className="muted">재료비</span><b>{won(s.cost)}</b></div>}
  </section>
}
function Prep({state:{workshop:w,plan},go,session}:Props) {
  const [view,choose]=useState<'all'|'bookings'|'batches'>('all')
  const prices=session.role!=='staff'
  const sheets=plan.sheets.filter(s=>view!=='all'&&w[view].some(x=>x.id===s.id))
  const needs=plan.needs.filter(n=>n.required>0)
  const plannedBookings=new Set(w.bookings.filter(b=>b.status==='planned').map(b=>b.id))
  const plannedBatches=new Set(w.batches.filter(b=>b.status==='planned').map(b=>b.id))
  const netClass=new Map<string,number>()
  const netProd=new Map<string,number>()
  for(const s of plan.sheets) {
    const target=plannedBookings.has(s.id)?netClass:plannedBatches.has(s.id)?netProd:null
    if(!target) continue
    for(const p of s.parts) target.set(p.ingredientId,(target.get(p.ingredientId)??0)+p.grams)
  }
  const rows=needs.map(n=>{
    const ing=ingredient(w,n.ingredientId)
    const clsNet=netClass.get(n.ingredientId)??0
    const prodNet=netProd.get(n.ingredientId)??0
    const totalNet=clsNet+prodNet
    const diff=Math.abs(n.required-totalNet)>0.0001
    const clsDiff=Math.abs(n.classes-clsNet)>0.0001
    const prodDiff=Math.abs(n.production-prodNet)>0.0001
    return {n,ing,clsNet,prodNet,totalNet,diff,clsDiff,prodDiff}
  })
  const anyDiff=rows.some(r=>r.diff)
  return <>
    <div className="between wrap">
      <div className="segments prep-tabs">
        <button className={view==='all'?'selected':''} onClick={()=>choose('all')}>통합 재료</button>
        <button className={view==='bookings'?'selected':''} onClick={()=>choose('bookings')}>고객별 계량</button>
        <button className={view==='batches'?'selected':''} onClick={()=>choose('batches')}>생산별 계량</button>
      </div>
      <button className="icon-btn no-print desktop-print" aria-label="준비표 인쇄" onClick={()=>window.print()}><Printer size={18}/></button>
    </div>
    {view==='all'?<>
      <section className="card stack">
        <div className="between wrap"><h2>준비 재료 {needs.length}종</h2>{prices&&<b className="tabular">재료비 {won(plan.cost)}</b>}</div>
        <p className="muted small">기간 내 예정된 수업과 판매용 생산을 합산했어요. 완료한 일정은 개별 계량표에서 볼 수 있어요.{anyDiff?' 손질 손실률이 있는 재료는 순중량 아래에 원재료량을 함께 표시해요.':''}</p>
        {rows.length?<div className="requirements">
          <div><span>재료</span><span>수업</span><span>생산</span><span>합계</span></div>
          {rows.map(({n,ing,clsNet,prodNet,totalNet,diff,clsDiff,prodDiff})=><div key={n.ingredientId}>
            <span className="req-cell"><b>{ing.name}</b>{diff&&(ing.loss??0)>0&&<small className="raw-sub">손실률 {Number((ing.loss!*100).toFixed(2))}%</small>}</span>
            <span className="req-cell"><span>{clsNet?grams(clsNet):'–'}</span>{clsDiff&&<small className="raw-sub">원 {rawGrams(n.classes)}</small>}</span>
            <span className="req-cell"><span>{prodNet?grams(prodNet):'–'}</span>{prodDiff&&<small className="raw-sub">원 {rawGrams(n.production)}</small>}</span>
            <span className="req-cell"><b className="req-total">{grams(totalNet)}</b>{diff&&<small className="raw-sub">원재료 {rawGrams(n.required)}</small>}</span>
          </div>)}
        </div>:<p className="empty">준비할 일정이 없어요.</p>}
      </section>
      <div className="row wrap no-print">
        <button className="btn primary" onClick={()=>go('shopping')}><ShoppingBasket size={18}/>장보기 목록 보기</button>
        <button className="btn" onClick={()=>go('bookings')}>예약 관리</button>
      </div>
    </>:sheets.length?<div className="grid">{sheets.map(sheet=><Weighing key={sheet.id} sheet={sheet} w={w} prices={prices}/>)}</div>:<p className="card empty">해당 기간의 계량표가 없어요.</p>}
  </>
}
