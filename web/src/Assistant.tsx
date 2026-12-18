import { useEffect, useState } from 'react'
import { Send, Sparkles, Clock3 } from 'lucide-react'
import type { Props } from './types'

interface Answer { text:string; revision:number; preview?:{kind:string;ingredientId:string;grams:number;note:string} }
interface Automation { heartbeat:string; paused:boolean; jobs:{key:string;title:string;status:string;at:string;summary:string}[] }
const examples=['이번 주 필요한 재료 알려줘','내일 수업 준비표 보여줘','이번 달 부족한 재료','닭가슴살 두 팩 입고됐어','당근은 현재 500g 남았어','콩이 주의 재료 알려줘']
const statuses:Record<string,string>={Pending:'대기',Running:'실행 중',Verifying:'검증 중',Completed:'완료',Retry:'재시도',Failed:'실패',ReviewRequired:'확인 필요',Cancelled:'취소',ApprovalRequired:'승인 필요'}
function time(value:string){return new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'short',timeStyle:'short'})}
export default function Assistant(p:Props){
  const [message,setMessage]=useState('')
  const [answer,setAnswer]=useState<Answer>()
  const [waiting,setWaiting]=useState(false)
  const [worker,setWorker]=useState<Automation>()
  const [failed,error]=useState(false)
  async function refresh(){
    try{
      const r=await fetch('/api/automation')
      if(!r.ok)throw Error()
      setWorker(await r.json());error(false)
    }catch{error(true)}
  }
  useEffect(()=>{
    refresh()
    const id=setInterval(refresh,20000)
    return ()=>clearInterval(id)
  },[])
  async function toggle(){
    if(!worker)return
    setWaiting(true)
    try{
      const r=await fetch('/api/automation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({paused:!worker.paused})})
      if(!r.ok)throw Error()
      await refresh()
    }catch{p.toast('자동화 상태를 변경하지 못했어요.')}finally{setWaiting(false)}
  }
  async function ask(text:string){
    setWaiting(true);setMessage(text);setAnswer(undefined)
    try{
      const r=await fetch('/api/assistant',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})})
      if(!r.ok)throw Error()
      setAnswer(await r.json())
    }catch{p.toast('요청을 다시 확인해 주세요.')}finally{setWaiting(false)}
  }
  return <div className="grid">
    <section className="card stack">
      <div className="row"><Sparkles size={19}/><h2>무엇을 도와드릴까요?</h2></div>
      <p className="small muted">정해진 문장을 이해하는 체험용 비서예요. 외부 AI로 데이터를 보내지 않아요.</p>
      <form className="stack" onSubmit={e=>{e.preventDefault();ask(message)}}>
        <textarea rows={2} required aria-label="비서에게 요청" placeholder={examples[0]} maxLength={200} value={message} onChange={e=>{setMessage(e.target.value);setAnswer(undefined)}} disabled={waiting}/>
        <button className="btn primary" disabled={waiting||p.busy||!message.trim()}><Send size={17}/>요청하기</button>
      </form>
      {answer&&<div className="notice stack">
        <p className="mg-answer">{answer.text}</p>
        {answer.preview&&(answer.revision!==p.state.revision?<p>새로고침 후 다시 요청해 주세요.</p>:
          <div className="row">
            <button className="btn" disabled={p.busy} onClick={()=>setAnswer(undefined)}>취소</button>
            <button className="btn primary" disabled={p.busy} onClick={async()=>{
              if(await p.mutate('/api/stock',answer.preview!,'재고에 반영했어요.')){setAnswer(undefined);setMessage('')}
            }}>확인 후 반영</button>
          </div>)}
      </div>}
      <h3>이렇게 말해보세요</h3>
      <div className="row wrap">{examples.map(t=><button key={t} className="btn small mg-prompt" disabled={waiting||p.busy} onClick={()=>ask(t)}>{t}</button>)}</div>
    </section>
    <section className="card stack">
      <div className="between wrap"><div className="row"><Clock3 size={19}/><h2>자동 업무</h2></div>
        {worker&&<span className={'pill '+(worker.paused||failed?'warn':'')}>{failed?'확인 필요':worker.paused?'정지됨':'실행 중'}</span>}
      </div>
      <p className="muted small">이 PC의 서버가 켜져 있을 때 당일 브리핑과 다음 날 준비표를 자동으로 작성해요.</p>
      {failed?<p className="warning">자동 업무 상태를 확인할 수 없어요.</p>:worker&&<>
        <p className="small muted">마지막 신호 · {worker.heartbeat?time(worker.heartbeat):'대기 중'}</p>
        {worker.jobs.length===0&&<p>아직 실행된 업무가 없어요.</p>}
        {worker.jobs.slice(0,6).map(j=><div key={j.key} className="stack mg-job">
          <div className="between wrap"><b>{j.title}</b><span>{statuses[j.status]??j.status}</span></div>
          <span className="muted">{time(j.at)}</span>
          <p className="mg-preserve">{j.summary}</p>
        </div>)}
        {p.session.role==='admin'&&<button className={'btn '+(worker.paused?'primary':'danger')} disabled={waiting} onClick={toggle}>{worker.paused?'자동 업무 다시 시작':'자동 업무 긴급 정지'}</button>}
      </>}
    </section>
  </div>
}
