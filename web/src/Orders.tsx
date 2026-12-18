import { useEffect, useState } from 'react'
interface Summary{
  orders:{id:string;product:string;quantity:number;status:string}[]
  products:{name:string;ordered:number;cancelled:number;shipped:number;open:number;planned:number;completed:number;available:number;missing:number}[]
}
export default function Orders({revision}:{revision:number}){
  const [state,set]=useState<Summary>()
  const [error,fail]=useState(false)
  useEffect(()=>{
    const controller=new AbortController()
    fetch('/api/mock/store',{signal:controller.signal}).then(r=>{if(!r.ok) throw Error();return r.json()}).then(set)
      .catch(()=>{if(!controller.signal.aborted)fail(true)})
    return ()=>controller.abort()
  },[revision])
  if(error)return <p className="warning">주문 예시를 불러오지 못했어요.</p>
  if(!state)return <p>주문 불러오는 중…</p>
  return <>
    <p className="notice">스마트스토어 연동 체험입니다. 이번 달 가상 주문과 같은 제품명의 생산 계획을 비교해요. 실제 주문이나 재고에는 영향을 주지 않아요.</p>
    <div className="grid">{state.products.map(p=><section key={p.name} className="card stack">
      <div className="between wrap"><h3>{p.name}</h3><span className={'pill '+(p.missing?'warn':'')}>{p.missing?'추가 생산 '+p.missing+'개':'수량 충족'}</span></div>
      <div className="mg-data">
        <div><span>총 주문</span><b>{p.ordered}개</b></div>
        <div><span>취소</span><b>{p.cancelled}개</b></div>
        <div><span>미출고</span><b>{p.open}개</b></div>
      </div>
      <ul className="mg-list">
        <li><span>생산 예정 / 완료</span><b>{p.planned}개 / {p.completed}개</b></li>
        <li><span>출고 완료</span><b>{p.shipped}개</b></li>
        <li><span>판매 가능</span><b>{p.available}개</b></li>
      </ul>
    </section>)}</div>
    <section className="card stack">
      <h2>주문별 처리 상태</h2>
      <ul className="mg-list">{state.orders.map(o=><li key={o.id}>
        <div><b>{o.product} · {o.quantity}개</b><br/><small className="muted">{o.id}</small></div>
        <span className="pill">{o.status}</span>
      </li>)}</ul>
    </section>
  </>
}
