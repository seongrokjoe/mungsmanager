import { useState, type FormEvent } from 'react'
import {
  ArrowRight, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, ClipboardList,
  CookingPot, NotebookPen, Package, PencilLine, Pin, Plus, ShoppingBasket, Trash2
} from 'lucide-react'
import type { Booking, DayNote, Menu, ProductionRun, Props, Workshop } from './types'
import { Modal, Period, add, dayNames, grams, monthStart, shortDate, weekStart, won } from './ui'
import { AlertsPanel } from './AlertsPanel'
import { InstallBanner } from './Install'
import { classifyDogConflicts, classifySheetWarnings } from './dogProfileMath'
import { MAX_CLASS_PRICE, validateClassPrice } from './settlementMath'
import type { TasksState } from './tasksTypes'
import './calendar.css'

const sorted=(w:Workshop,from:string,to:string) => w.bookings.filter(b=>b.date>=from&&b.date<=to)
  .sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time))
export const recipeFor=(w:Workshop,m:Menu)=>w.recipes.find(r=>r.id===m.recipeId&&r.version===m.version)!
export const menuText=(w:Workshop,menus:Menu[])=>menus.map(m=>recipeFor(w,m).name+' '+m.scale+'배').join(' · ')
export const statusText={planned:'예정',completed:'완료',cancelled:'취소'}
type ScheduleProps = Props & { addBooking:()=>void }

function runsOnDay(w: Workshop, day: string, includeCancelled = false): ProductionRun[] {
  return (w.productionRuns ?? []).filter(
    (r) =>
      r.startDate <= day &&
      r.endDate >= day &&
      (includeCancelled || r.status !== 'cancelled'),
  )
}

function dayNotesOnDay(w: Workshop, day: string): DayNote[] {
  return (w.dayNotes ?? []).filter((n) => n.date === day)
}

function formatRunPeriod(r: ProductionRun): string {
  const s = r.startDate.slice(5).replace('-', '.')
  const e = r.endDate.slice(5).replace('-', '.')
  return r.startDate === r.endDate ? s : `${s}~${e}`
}

function formatNoteTime(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  return m ? `${m[2]}.${m[3]} ${m[4]}:${m[5]}` : iso
}

export function Dashboard(props:ScheduleProps) {
  const {state:{workshop:w,today,plan},go,addBooking}=props
  const [detail,show] = useState<Booking>()
  const bookings=sorted(w,today,today).filter(b=>b.status!=='cancelled')
  const todayRuns=runsOnDay(w,today)
  const batches=w.batches.filter(b=>b.date===today&&b.status!=='cancelled')
  const plannedProductionCount=
    todayRuns.filter(r=>r.status==='planned').length +
    batches.filter(b=>b.status==='planned').length
  const shortage=plan.needs.filter(n=>n.shortage>0)
  const count=bookings.filter(b=>b.status==='planned').length
  const warn=plan.sheets.filter(s=>s.warnings.length&&bookings.some(b=>b.id===s.id&&b.status==='planned'))
  const visibleAlertCount=((props.state as TasksState).alerts ?? []).filter(a=>a.kind!=='expiry').length
  const items=[
    ['bookings',ClipboardList,'수업 예정',count,'팀'],
    ['production',Package,'생산 예정',plannedProductionCount,'건'],
    ['shopping',ShoppingBasket,'구매 필요',shortage.length,'종'],
  ] as const
  return <div className="stack dashboard">
    <InstallBanner onOpen={()=>go('install')}/>
    <section className="hero">
      <div className="hero-meta">
        <div className="hero-date row"><CalendarDays size={15}/>{shortDate(today)}</div>
        <h2>{count ? <>오늘은 <em>{count}팀</em>과 함께해요</>:bookings.length?'오늘도 수고하셨어요':'오늘은 수업이 없어요'}</h2>
      </div>
      <button className="btn primary" onClick={()=>go('prep')}><CookingPot size={17}/>준비표 보기<ArrowRight size={15}/></button>
    </section>
    <div className="stats">
      {items.map(([page,Icon,label,n,unit])=>
        <button key={page} className={'stat '+page+(page==='shopping'&&n>0?' alert':'')} onClick={()=>go(page)}>
          <div className="stat-top">
            <span className="stat-label">{label}</span>
            <span className="stat-icon"><Icon/></span>
          </div>
          <div className="stat-bottom">
            <span className="stat-value"><b>{n}</b>{unit}</span>
            <ChevronRight className="stat-arrow"/>
          </div>
        </button>)}
    </div>
    {visibleAlertCount>0&&<AlertsPanel state={props.state} go={go} openConsult={props.openConsult} compact/>}
    <div className="overview">
      <section className="card stack">
        <div className="between"><h2>오늘의 일정</h2><button className="text-btn" onClick={()=>go('calendar')}>캘린더<ChevronRight/></button></div>
        <div>
          {bookings.map(b=><div key={b.id} className="booking-item">
            <BookingRow {...props} booking={b} open={()=>show(b)} compact={Boolean(props.openConsult)}/>
            {props.openConsult&&<button type="button" className="btn small consult-entry"
              aria-label={(w.dogs.find(d=>d.id===b.dogId)?.name??'')+' 수업 진행 열기'}
              onClick={()=>props.openConsult?.(b.id)}><NotebookPen size={15}/>수업 진행</button>}
          </div>)}
          {todayRuns.map(r=><button key={r.id} className="cal-run-row" onClick={()=>go('production')}>
            <span className="slot">생산</span>
            <span><strong>{r.name}</strong><small>{formatRunPeriod(r)} · {r.items.length}품목 · {statusText[r.status]}</small></span>
            <ChevronRight/>
          </button>)}
          {batches.map(b=><button key={b.id} className="booking-row" onClick={()=>go('production')}>
            <span className="slot batch">생산</span>
            <span><strong>{b.name}</strong><small>{b.quantity}개 · {statusText[b.status]}</small></span><ChevronRight/>
          </button>)}
          {!bookings.length&&!todayRuns.length&&!batches.length&&<p className="empty">오늘 등록된 일정이 없어요.</p>}
        </div>
        <button className="btn block mobile-add" onClick={addBooking}><Plus size={18}/>예약 등록</button>
      </section>
      <section className="card stack reminders">
        <h2>확인할 일</h2>
        {warn.map(s=>{
          const b=bookings.find(b=>b.id===s.id)!
          const dog=w.dogs.find(d=>d.id===b.dogId)!
          const info=classifySheetWarnings(s.warnings)
          const label=info.allergies.length?'알레르기 주의':info.avoids.length?'식이 주의':'질환 메모 확인'
          const parts=[
            ...(info.allergies.length?[`알레르기: ${info.allergies.join(', ')}`]:[]),
            ...(info.avoids.length?[`주의: ${info.avoids.join(', ')}`]:[]),
            ...(info.hasMedical?['질환 메모 확인 필요']:[]),
          ]
          return <button key={b.id} className={'reminder row'+(info.allergies.length?'':' caution-note')} onClick={()=>show(b)}>
            <CircleAlert/><span><strong>{dog.name} {label}</strong><small>{parts.join(' · ')} · {b.time} 수업</small></span><ChevronRight size={17}/>
          </button>
        })}
        {shortage.length>0&&<button className="reminder stock-note row" onClick={()=>go('shopping')}>
          <ShoppingBasket/><span><strong>재료 {shortage.length}종 구매 필요</strong><small>{shortage.map(s=>w.ingredients.find(i=>i.id===s.ingredientId)?.name).join(', ')}</small></span><ChevronRight size={17}/>
        </button>}
        {!warn.length&&!shortage.length&&<p className="empty">오늘은 확인할 알림이 없어요.</p>}
        <button className="text-btn" onClick={()=>go('stock')}>재고 관리하기<ChevronRight/></button>
      </section>
    </div>
    {detail&&<BookingDetails {...props} booking={detail} close={()=>show(undefined)}/>}
  </div>
}

interface CalLine {
  kind: 'booking' | 'production' | 'note'
  text: string
  shortText: string
}

function Calendar({state:{workshop:w,today},from,setRange}:Props) {
  const first=monthStart(from)
  const start=weekStart(first)
  const last=weekStart(add(monthStart(from,1),-1))
  const days=Array.from({length:42},(_,n)=>add(start,n)).filter(day=>day<=add(last,6))
  const dogById=new Map(w.dogs.map(d=>[d.id,d]))

  return <section className="cal-card">
    <div className="cal-head">
      <div className="cal-nav">
        <button type="button" className="icon-btn" aria-label="이전 달" onClick={()=>setRange(monthStart(from,-1))}><ChevronLeft/></button>
        <h2>{from.slice(0,4)}년 {Number(from.slice(5,7))}월</h2>
        <button type="button" className="icon-btn" aria-label="다음 달" onClick={()=>setRange(monthStart(from,1))}><ChevronRight/></button>
      </div>
      <button type="button" className="btn small" onClick={()=>setRange(today)}>오늘</button>
    </div>

    <div className="cal-weekdays">
      {[...dayNames.slice(1),dayNames[0]].map(name=><span key={name}>{name}</span>)}
    </div>

    <div className="cal-grid">
      {days.map(day=>{
        const dayBookings=w.bookings
          .filter(b=>b.date===day&&b.status!=='cancelled')
          .sort((a,b)=>a.time.localeCompare(b.time))
        const dayRuns=runsOnDay(w,day)
        const dayBatches=w.batches.filter(b=>b.date===day&&b.status!=='cancelled')
        const notes=dayNotesOnDay(w,day)

        const entries: CalLine[] = [
          ...dayBookings.map(b=>{
            const dog=dogById.get(b.dogId)
            const dogName=dog?.name??b.dogId
            const ownerName=dog?.owner?`${dog.owner}님`:''
            return {
              kind: 'booking' as const,
              text: `${b.time} · ${dogName}${ownerName?' · '+ownerName:''}`,
              shortText: dogName,
            }
          }),
          ...dayRuns.map(r=>({
            kind: 'production' as const,
            text: `생산 · ${r.name}`,
            shortText: `생산`,
          })),
          ...dayBatches.map(b=>({
            kind: 'production' as const,
            text: `생산 · ${b.name}`,
            shortText: `생산`,
          })),
          ...notes.map(n=>({
            kind: 'note' as const,
            text: n.text,
            shortText: '메모',
          })),
        ]

        const visible = entries.slice(0, 3)
        const extra = Math.max(0, entries.length - 3)
        const prodCount = dayRuns.length + dayBatches.length
        const cls = [
          'cal-cell',
          day===from ? 'selected' : day===today ? 'today' : '',
          day.slice(5,7)!==from.slice(5,7) ? 'faint' : '',
        ].filter(Boolean).join(' ')

        return <button
          key={day}
          type="button"
          className={cls}
          aria-label={`${shortDate(day)} 수업 ${dayBookings.length}건 생산 ${prodCount}건 메모 ${notes.length}건`}
          onClick={()=>setRange(day)}
        >
          <div className="cal-cell-top">
            <span className="cal-day-num">{Number(day.slice(-2))}</span>
            {notes.length>0 && (
              <span className="cal-pin-mark" aria-label={`날짜 메모 ${notes.length}건`}>
                <Pin/>
                <span>{notes.length}</span>
              </span>
            )}
          </div>

          <div className="cal-lines">
            {visible.map((e,idx)=>(
              <span key={idx} className={`cal-line ${e.kind}`} title={e.text}>
                {e.text}
              </span>
            ))}
            {extra>0 && <span className="cal-more">+{extra}</span>}
          </div>

          <div className="cal-mobile-summary">
            {dayBookings[0] && (
              <span className="cal-mobile-name">
                {dogById.get(dayBookings[0].dogId)?.name ?? dayBookings[0].dogId}
              </span>
            )}
            {(dayBookings.length>0 || prodCount>0 || notes.length>0) && (
              <span className="cal-mobile-dots">
                {dayBookings.length>0 && <><i className="cal-dot booking"/>{dayBookings.length}</>}
                {prodCount>0 && <><i className="cal-dot production"/>{prodCount}</>}
                {notes.length>0 && <><i className="cal-dot note"/>{notes.length}</>}
              </span>
            )}
          </div>
        </button>
      })}
    </div>

    <div className="cal-legend">
      <span className="cal-legend-item"><i className="cal-dot booking"/>수업</span>
      <span className="cal-legend-item"><i className="cal-dot production"/>생산 기간</span>
      <span className="cal-legend-item"><i className="cal-dot note"/>날짜 메모</span>
    </div>
  </section>
}

function DayNotesSection({state,from,mutate,busy}: Props) {
  const notes = dayNotesOnDay(state.workshop, from)
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<DayNote | null>(null)
  const [editText, setEditText] = useState('')

  async function addNote(e: FormEvent) {
    e.preventDefault()
    const trimmed = text.trim()
    if (!trimmed) return
    const ok = await mutate(
      '/api/daynotes',
      { note: { id: '', date: from, text: trimmed } },
      '날짜 메모를 저장했어요.',
    )
    if (ok) setText('')
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault()
    if (!editing) return
    const trimmed = editText.trim()
    if (!trimmed) return
    const ok = await mutate(
      '/api/daynotes',
      { note: { id: editing.id, date: editing.date, text: trimmed } },
      '날짜 메모를 수정했어요.',
    )
    if (ok) {
      setEditing(null)
      setEditText('')
    }
  }

  async function removeNote(note: DayNote) {
    await mutate(
      '/api/daynotes/' + encodeURIComponent(note.id) + '/delete',
      {},
      '날짜 메모를 삭제했어요.',
    )
  }

  return <div className="cal-notes-section">
    <div className="cal-notes-head">
      <h3 className="cal-notes-title">
        <Pin size={16}/>
        날짜 메모
        <span className="small muted num">{notes.length} / 20</span>
      </h3>
    </div>

    {notes.length > 0 ? (
      <div className="cal-note-list">
        {notes.map((n) => (
          <div key={n.id} className="cal-note-item">
            {editing?.id === n.id ? (
              <form className="cal-note-form" style={{ width: '100%' }} onSubmit={saveEdit}>
                <input
                  type="text"
                  required
                  maxLength={200}
                  aria-label="날짜 메모 수정"
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                />
                <button type="submit" className="btn small primary" disabled={busy}>저장</button>
                <button type="button" className="btn small" onClick={() => setEditing(null)}>취소</button>
              </form>
            ) : (
              <>
                <div className="cal-note-body">
                  <span className="cal-note-text">{n.text}</span>
                  <span className="cal-note-meta">{n.actor} · {formatNoteTime(n.updatedAt)}</span>
                </div>
                <div className="cal-note-actions">
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="메모 수정"
                    disabled={busy}
                    onClick={() => { setEditing(n); setEditText(n.text) }}
                  >
                    <PencilLine size={16}/>
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="메모 삭제"
                    disabled={busy}
                    onClick={() => void removeNote(n)}
                  >
                    <Trash2 size={16}/>
                  </button>
                </div>
              </>
            )}
          </div>
        ))}
      </div>
    ) : (
      <p className="small muted">이 날짜에 등록된 메모가 없어요. 휴무·발주 마감·특이 일정 등을 남겨 보세요.</p>
    )}

    {notes.length < 20 && (
      <form className="cal-note-form" onSubmit={addNote}>
        <input
          type="text"
          maxLength={200}
          placeholder="중요한 날짜 메모 입력 (최대 200자)"
          aria-label="새 날짜 메모 입력"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn primary" disabled={busy || !text.trim()}>
          <Plus size={16}/>메모 추가
        </button>
      </form>
    )}
  </div>
}

export function Schedule(props:ScheduleProps) {
  const {state:{workshop:w,today},from,to,page,go,addBooking}=props
  const [detail,show]=useState<Booking>()
  const calendar=page==='calendar'
  const bookings=sorted(w,from,calendar?from:to)
  const dayRuns=calendar?runsOnDay(w,from,true):[]
  const batches=calendar?w.batches.filter(b=>b.date===from):[]
  return <div className="stack">
    {calendar?<Calendar {...props}/>:<Period {...props} today={today}/>}
    <section className="card stack">
      <div className="between"><h2>{calendar?shortDate(from):'예약 목록'}</h2><button onClick={addBooking} className="text-btn mobile-add"><Plus/>예약 등록</button></div>
      <div>
        {bookings.map(b=><BookingRow {...props} key={b.id} booking={b} open={()=>show(b)} showDate={!calendar&&from!==to}/>)}
        {dayRuns.map(r=><button key={r.id} className="cal-run-row" onClick={()=>go('production')}>
          <span className="slot">생산</span>
          <span><strong>{r.name}</strong><small>{formatRunPeriod(r)} · {r.items.length}품목 · {statusText[r.status]}</small></span>
          <ChevronRight/>
        </button>)}
        {batches.map(b=><button key={b.id} className="booking-row" onClick={()=>go('production')}>
          <span className="slot batch">생산</span>
          <span><strong>{b.name}</strong><small>{b.quantity}개 · {statusText[b.status]}</small></span><ChevronRight/>
        </button>)}
        {!bookings.length&&!dayRuns.length&&!batches.length&&<p className="empty">등록된 {calendar?'일정':'예약'}이 없어요.</p>}
      </div>
      {calendar&&<DayNotesSection {...props}/>}
      <button className="btn block" onClick={()=>{go('prep');if(calendar)props.setRange(from)}}><CookingPot size={18}/>준비표 보기</button>
    </section>
    {detail&&<BookingDetails {...props} booking={detail} close={()=>show(undefined)}/>}
  </div>
}

function BookingRow({state:{workshop:w,plan},booking:b,open,showDate,compact}:Props&{booking:Booking;open:()=>void;showDate?:boolean;compact?:boolean}) {
  const dog=w.dogs.find(d=>d.id===b.dogId)!
  const info=classifySheetWarnings(plan.sheets.find(s=>s.id===b.id)?.warnings)
  const hasAny=info.allergies.length>0||info.avoids.length>0||info.hasMedical
  return <button className={'booking-row '+b.status} onClick={open}>
    <span className="slot">{showDate&&<small>{b.date.slice(5).replace('-','.')}</small>}{b.time}</span>
    <span>
      <strong>{dog.name} <span className="owner">{dog.owner}님</span>{b.status!=='planned'&&<span className="pill">{statusText[b.status]}</span>}</strong>
      <small>{menuText(w,b.menus)}</small>
      {hasAny&&b.status==='planned'&&<span className="row wrap booking-tags">
        {info.allergies.length>0&&<span className="pill warn">알레르기 주의</span>}
        {info.avoids.length>0&&<span className="pill caution">식이 주의</span>}
        {info.hasMedical&&<span className="pill demo">질환 메모 확인</span>}
      </span>}
    </span>{!compact&&<ChevronRight/>}
  </button>
}

type Editing = Props & {booking?:Booking;close:()=>void}
function BookingDetails(props:Editing) {
  const {state:{workshop:w,plan},close,session,mutate,busy}=props
  const b=props.booking!
  const dog=w.dogs.find(d=>d.id===b.dogId)!
  const sheet=plan.sheets.find(s=>s.id===b.id)
  const warnInfo=classifySheetWarnings(sheet?.warnings)
  const [mode,set]=useState<'detail'|'cancel'|'complete'|'edit'>('detail')
  if(mode==='edit') return <BookingEditor {...props}/>
  async function finish() {
    if(await mutate('/api/bookings/'+b.id+'/'+mode,{},mode==='cancel'?'예약을 취소했어요.':'수업을 완료하고 재고를 차감했어요.')) close()
  }
  return <Modal title={mode==='cancel'?'예약을 취소할까요?':mode==='complete'?'수업을 완료할까요?':'예약 상세'} onClose={close}>
    <div className="stack">
      <div className="between"><h3>{dog.name} · {dog.owner}님</h3><span className="pill">{statusText[b.status]}</span></div>
      <p>{shortDate(b.date)} {b.time} · 담당 {b.staff}</p>
      <p className="muted">{dog.breed} {dog.weight}kg{dog.targetWeight?` (목표 ${dog.targetWeight}kg)`:''}{dog.note?' · '+dog.note:''}</p>
      {b.note&&<p className="notice">{b.note}</p>}
      {warnInfo.allergies.length>0&&<p className="warning" role="alert">알레르기 재료 포함 · {warnInfo.allergies.join(', ')}<br/>보호자와 사용 여부를 반드시 확인하세요.</p>}
      {warnInfo.avoids.length>0&&<p className="caution" role="alert">주의 재료 포함 · {warnInfo.avoids.join(', ')}<br/>보호자와 사용 여부를 확인하세요.</p>}
      {(warnInfo.hasMedical||Boolean(dog.medicalNote?.trim()))&&<p className="notice">질환 · 병력 메모 확인 필요{dog.medicalNote?.trim()?` · ${dog.medicalNote}`:''}{'\n'}참고용 기록이며 질환 적합성은 자동 판정하지 않아요.</p>}
      {b.menus.map(m=><div className="between tabular" key={m.recipeId}>
        <b>{recipeFor(w,m).name} <small className="muted">v{m.version}</small></b><b>{m.scale}배</b>
      </div>)}
      {sheet&&<div className="weights">
        {sheet.parts.map(p=><div className="between" key={p.ingredientId}>
          {w.ingredients.find(i=>i.id===p.ingredientId)?.name}<strong>{grams(p.grams)}</strong>
        </div>)}
        {session.role!=='staff'&&<div className="between">재료비<strong>{won(sheet.cost)}</strong></div>}
        {session.role!=='staff'&&<div className="between">수업료<strong>{b.price!=null?won(b.price):'미지정'}</strong></div>}
      </div>}
      {!sheet&&session.role!=='staff'&&<div className="between small"><span className="muted">수업료</span><strong className="tabular">{b.price!=null?won(b.price):'미지정'}</strong></div>}
      {mode==='detail'&&b.status!=='cancelled'&&props.openConsult&&<button type="button" className="btn block" onClick={()=>{close();props.openConsult?.(b.id)}}><NotebookPen size={17}/>수업 진행 열기</button>}
      {mode==='detail'&&b.status==='planned'&&<>
        <div className="row"><button className="btn danger block" onClick={()=>set('cancel')}>예약 취소</button>
        <button className="btn block" onClick={()=>set('edit')}><PencilLine size={17}/>예약 수정</button></div>
        <button className="btn primary" onClick={()=>set('complete')} disabled={!sheet}><CheckCircle2 size={18}/>수업 완료</button>
      </>}
      {mode!=='detail'&&<>
        <p className="warning">{mode==='cancel'?'예약된 재료량이 해제돼요.':'제조를 마쳤다면 위 수량만큼 실제 재고에서 차감해요.'} 처리 후 되돌릴 수 없어요.</p>
        <div className="row"><button className="btn block" disabled={busy} onClick={()=>set('detail')}>돌아가기</button>
          <button className="btn primary block" disabled={busy} onClick={finish}>{mode==='cancel'?'취소 확정':'완료 및 차감'}</button></div>
      </>}
    </div>
  </Modal>
}

export function BookingEditor(props:Editing) {
  const {state:{workshop:w},session,booking:b,close,mutate,busy,from,go,setRange}=props
  const manager=session.role!=='staff'
  const [date,setDate]=useState(b?.date??from)
  const [dogId,selectDog]=useState(b?.dogId??w.dogs[0]?.id??'')
  const [priceText,setPriceText]=useState(()=>b?(b.price!=null?String(Math.round(b.price)):''):String(Math.round(w.defaultClassPrice??0)))
  const [priceError,setPriceError]=useState('')
  const newest=w.recipes.filter(r=>!w.recipes.some(other=>r.id===other.id&&other.version>r.version))
  type Draft = Menu & { input?:string }
  const [menus,setMenus]=useState<Draft[]>(b?.menus??(newest[0]?[{recipeId:newest[0].id,version:newest[0].version,scale:1}]:[]))
  const dog=w.dogs.find(d=>d.id===dogId)
  const usedIngIds=menus.flatMap(m=>recipeFor(w,m).parts.map(p=>p.ingredientId))
  const conflicts=classifyDogConflicts(dog,usedIngIds,w.ingredients)
  const dogAllergies=w.ingredients.filter(i=>dog?.allergies?.includes(i.id))
  const dogAvoids=w.ingredients.filter(i=>dog?.avoid.includes(i.id)&&!dog?.allergies?.includes(i.id))
  const overlappingRuns=runsOnDay(w,date).filter(r=>r.status==='planned')
  const update=(index:number,patch:Partial<Draft>)=>setMenus(menus.map((m,n)=>index===n?{...m,...patch}:m))
  async function save(e:FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = Object.fromEntries(new FormData(e.currentTarget))
    let priceField: { price?: number | null } = {}
    if(manager) {
      const parsed=validateClassPrice(priceText,true)
      if(parsed.error) { setPriceError(parsed.error); return }
      setPriceError('')
      priceField={ price: parsed.value }
    }
    const booking={id:b?.id||'',status:'planned',dogId,menus:menus.map(({recipeId,version,scale})=>({recipeId,version,scale})),...fields,...priceField}
    if(await mutate('/api/bookings',{booking},b?'예약을 수정했어요.':'예약을 등록했어요.')) {
      close()
      if(fields.date!==from && (props.page==='home'||props.page==='calendar'||String(fields.date)<from||String(fields.date)>props.to)){
        if(props.page==='home') go('bookings')
        setRange(String(fields.date))
      }
    }
  }
  return <Modal title={b?'예약 수정':'예약 등록'} onClose={close}>
    {!w.dogs.length||!newest.length?<button className="btn block" onClick={()=>go(!w.dogs.length?'dogs':'recipes')}>{!w.dogs.length?'강아지':'레시피'} 먼저 등록하기</button>:
    <form className="stack" onSubmit={save}>
      <div className="form-pair">
        <label className="field">수업 날짜<input required type="date" name="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
        <label className="field">시간<input required type="time" name="time" defaultValue={b?.time??'11:00'}/></label>
      </div>
      {overlappingRuns.length>0&&(
        <p className="caution" role="status">
          생산 기간이에요 · {overlappingRuns.map(r=>`${r.name} (${formatRunPeriod(r)})`).join(', ')} 일정과 겹쳐요. 예약 등록은 그대로 진행할 수 있어요.
        </p>
      )}
      <label className="field">강아지 · 보호자<select value={dogId} onChange={e=>selectDog(e.target.value)}>{w.dogs.map(d=><option key={d.id} value={d.id}>{d.name} · {d.owner}님 ({d.weight}kg)</option>)}</select></label>
      {dogAllergies.length>0&&<p className="small muted">알레르기 · {dogAllergies.map(i=>i.name).join(', ')}</p>}
      {dogAvoids.length>0&&<p className="small muted">주의 재료 · {dogAvoids.map(i=>i.name).join(', ')}</p>}
      <div className="between"><h3>레시피와 배수</h3>
        <button className="text-btn" type="button" disabled={menus.length>=newest.length} onClick={()=>{
          const r=newest.find(r=>!menus.some(m=>r.id===m.recipeId))
          if(r)setMenus([...menus,{recipeId:r.id,version:r.version,scale:1}])
        }}><Plus/>레시피 추가</button>
      </div>
      {menus.map((m,index)=>{
        const current=recipeFor(w,m)
        const options=newest.includes(current)?newest:[current,...newest]
        return <div className="menu-edit" key={m.recipeId}>
          <div className="row">
            <select aria-label={`레시피 ${index+1}`} value={options.indexOf(current)} onChange={e=>{
              const recipe=options[Number(e.target.value)]
              update(index,{recipeId:recipe.id,version:recipe.version})
            }}>
              {options.map((r,i)=><option disabled={menus.some((x,k)=>index!==k&&x.recipeId===r.id)} key={i} value={i}>{r.name} · v{r.version}</option>)}
            </select>
            {menus.length>1&&<button type="button" aria-label="레시피 제거" className="icon-btn" onClick={()=>setMenus(menus.filter((_,k)=>k!==index))}><Trash2 size={18}/></button>}
          </div>
          <div className="scale-edit row">
            {[0.5,1,1.5,2,3].map(n=><button type="button" key={n} className={n===m.scale?'selected':''} onClick={()=>update(index,{scale:n,input:String(n)})}>{n}배</button>)}
            <label><input required type="number" aria-label={`직접 입력 배수 ${index+1}`} step="0.001" min="0.001" max="100000000" value={m.input??m.scale} inputMode="decimal" onChange={e=>update(index,{scale:Number(e.target.value),input:e.target.value})}/>배</label>
          </div>
        </div>
      })}
      {conflicts.allergyNames.length>0&&<p className="warning" role="alert">알레르기 주의 · {conflicts.allergyNames.join(', ')} 포함<br/>예약 전에 보호자와 반드시 확인하세요.</p>}
      {conflicts.avoidNames.length>0&&<p className="caution" role="alert">주의 재료 · {conflicts.avoidNames.join(', ')} 포함<br/>예약 전에 보호자와 재료를 확인하세요.</p>}
      {conflicts.hasMedical&&<p className="notice">질환 · 병력 메모 확인 필요 · {dog?.medicalNote}{'\n'}참고용 기록이며 질환 적합성은 자동 판정하지 않아요.</p>}
      {manager&&<label className="field">수업료 (원, 선택)
        <input type="number" min={0} max={MAX_CLASS_PRICE} step={1} inputMode="numeric" placeholder="비우면 미지정" value={priceText} onChange={e=>{setPriceText(e.target.value);setPriceError('')}}/>
      </label>}
      {manager&&priceError&&<p role="alert" className="warning">{priceError}</p>}
      <label className="field">담당자<input required name="staff" maxLength={100} defaultValue={b?.staff??session.name}/></label>
      <label className="field">특이사항<textarea name="note" maxLength={1000} defaultValue={b?.note} rows={2} placeholder="수업 전에 확인할 내용을 남겨주세요."/></label>
      <button className="btn primary" disabled={busy}>{b?'수정 저장':'예약 저장'}</button>
    </form>}
  </Modal>
}
