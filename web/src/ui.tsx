import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, X, CalendarDays } from 'lucide-react'
import type { Props } from './types'

const number = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 6 })
export const grams = (value: number) => number.format(value) + 'g'
export const won = (value: number) => Math.round(value).toLocaleString('ko-KR') + '원'
export const dayNames = ['일', '월', '화', '수', '목', '금', '토']
const asDate = (day:string) => new Date(day + 'T12:00:00Z')
export const shortDate = (day:string) => {
  const date = asDate(day)
  return `${date.getUTCMonth()+1}월 ${date.getUTCDate()}일 (${dayNames[date.getUTCDay()]})`
}
export const add = (day:string, days:number) => {
  const date = asDate(day)
  date.setUTCDate(date.getUTCDate()+days)
  return date.toISOString().slice(0,10)
}
export const weekStart = (day:string) => add(day,-((asDate(day).getUTCDay()+6)%7))
export const monthStart = (day:string, shift=0) => {
  const date = asDate(day)
  date.setUTCMonth(date.getUTCMonth()+shift,1)
  return date.toISOString().slice(0,10)
}

export function Modal({title, onClose, children}: { title:string; onClose:()=>void; children:ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    const scrollY = window.scrollY
    const root = document.documentElement
    const body = document.body
    const prev = {
      rootOverflow: root.style.overflow,
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
    }
    root.style.overflow = 'hidden'
    body.style.overflow = 'hidden'
    body.style.position = 'fixed'
    body.style.top = `-${scrollY}px`
    body.style.left = '0'
    body.style.right = '0'
    return () => {
      dialog.close()
      root.style.overflow = prev.rootOverflow
      body.style.overflow = prev.overflow
      body.style.position = prev.position
      body.style.top = prev.top
      body.style.left = prev.left
      body.style.right = prev.right
      window.scrollTo(0, scrollY)
    }
  }, [])
  return <dialog aria-label={title} ref={ref} onCancel={e => { e.preventDefault(); onClose() }} onClick={e=>{if(e.target===e.currentTarget) onClose()}}>
    <div className="modal-body">
      <div className="between modal-head"><h2>{title}</h2><button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}><X/></button></div>
      {children}
    </div>
  </dialog>
}

type PeriodProps = Pick<Props,'from'|'to'|'setRange'> & {today:string; single?:boolean}
export function Period({from,to,setRange,today,single}: PeriodProps) {
  const [custom, setCustom] = useState(false)
  const day = from===to
  const week = weekStart(from)===from && to===add(from,6)
  const month = monthStart(from)===from && to===add(monthStart(from,1),-1)
  const shift = (n:number) => {
    if(month && !single) setRange(monthStart(from,n),add(monthStart(from,n+1),-1))
    else {
      const offset = (single ? 1 : Math.round((+asDate(to)-+asDate(from))/86400000)+1)*n
      setRange(add(from,offset),add(single ? from : to,offset))
    }
  }
  return <div className="period">
    <div className="row">
      <button className="icon-btn" aria-label="이전 기간" onClick={()=>shift(-1)}><ChevronLeft/></button>
      <button className="date-btn row" onClick={()=>setCustom(true)}>
        <CalendarDays size={18}/>{single||day?shortDate(from):month?`${from.slice(0,4)}년 ${Number(from.slice(5,7))}월`:`${from.slice(5).replace('-','.')} – ${to.slice(5).replace('-','.')}`}
      </button>
      <button className="icon-btn" aria-label="다음 기간" onClick={()=>shift(1)}><ChevronRight/></button>
    </div>
    <div className="segments">
      <button className={day&&from===today?'selected':''} onClick={()=>setRange(today)}>오늘</button>
      <button className={day&&from===add(today,1)?'selected':''} onClick={()=>setRange(add(today,1))}>내일</button>
      {!single && <>
        <button className={week?'selected':''} onClick={()=>setRange(weekStart(today),add(weekStart(today),6))}>이번 주</button>
        <button className={month?'selected':''} onClick={()=>setRange(monthStart(today),add(monthStart(today,1),-1))}>이번 달</button>
      </>}
    </div>
    {custom && <Modal title={single?'날짜 선택':'조회 기간'} onClose={()=>setCustom(false)}>
      <form className="stack" onSubmit={e=>{
        e.preventDefault()
        const form=new FormData(e.currentTarget)
        setRange(String(form.get('from')), single?undefined:String(form.get('to')))
        setCustom(false)
      }}>
        <label className="field">{single?'날짜':'시작일'}<input type="date" required name="from" defaultValue={from} onChange={e=>{
          const end=e.currentTarget.form?.elements.namedItem('to') as HTMLInputElement|null
          if(end) {end.min = e.target.value; if(end.value<end.min) end.value=end.min}
        }}/></label>
        {!single&&<label className="field">종료일<input type="date" required name="to" defaultValue={to} min={from}/></label>}
        <button className="btn primary">조회하기</button>
      </form>
    </Modal>}
  </div>
}
