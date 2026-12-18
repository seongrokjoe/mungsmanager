import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'
import {
  ArrowRight, BarChart3, BookOpen, CalendarDays, ShoppingBag, ChefHat, ChevronRight,
  CircleUserRound, ClipboardList, CookingPot, Dog, Ellipsis, History, House,
  LoaderCircle, LogOut, Package, Plus, RefreshCw, ShieldCheck, ShoppingBasket,
  Sparkles, UsersRound, Smartphone, NotebookPen, Layers, ClipboardCheck, Link2, Tag, Activity, type LucideIcon
} from 'lucide-react'
import type { Page, Props, Session, State } from './types'
import { Modal } from './ui'
import Management from './Management'
import { Dashboard, Schedule, BookingEditor } from './Bookings'
import { Planning } from './Planning'
import Consult from './Consult'
import Inventory from './Inventory'
import Tasks from './Tasks'
import { AlertsPanel } from './AlertsPanel'
import Reports from './Reports'
import Integrations from './Integrations'
import Install from './Install'
import Catalog from './Catalog'
import Nutrition from './Nutrition'
import 'pretendard/dist/web/variable/pretendardvariable.css'
import './styles.css'

const navigation: Record<Page,[string,LucideIcon]> = {
  home:['홈',House], calendar:['캘린더',CalendarDays], bookings:['예약 관리',ClipboardList], consult:['수업 진행',NotebookPen],
  prep:['수업 준비',CookingPot], shopping:['장보기',ShoppingBasket], stock:['재고 관리',Package], inventory:['LOT·소비기한',Layers], tasks:['업무',ClipboardCheck],
  recipes:['레시피 관리',BookOpen], dogs:['고객 · 강아지',Dog], production:['생산 관리',ChefHat],
  orders:['주문 관리',ShoppingBag], integrations:['스토어·캘린더 연동',Link2], reports:['월간 리포트',BarChart3], assistant:['업무 비서',Sparkles], audit:['변경 이력',History], install:['홈 화면에 추가하기',Smartphone], catalog:['구매처·가격',Tag], nutrition:['영양 분석',Activity], more:['더보기',Ellipsis]
}
const links = (Object.keys(navigation) as Page[]).filter(p=>p!=='more')
const bottom: Page[] = ['home','calendar','prep','shopping','more']
const roles = [
  ['owner','대표','수업과 재료비, 구매 계획을 한눈에',ChefHat,'1111'],
  ['staff','직원','수업 준비와 입출고 기록',UsersRound,'2222'],
  ['admin','관리자','공방 관리와 변경 이력 확인',ShieldCheck,'3333'],
] as const
function Brand() {
  return <div className="brand row"><img width="30" height="30" src="/icon.svg" alt=""/><strong>Mungs</strong><span>Manager</span></div>
}
function PhoneLink() {
  return ['localhost','127.0.0.1'].includes(location.hostname)?<a className="text-btn phone" href="/phone"><Smartphone/>휴대폰 연결<ChevronRight/></a>:null
}

class RequestError extends Error {
  status: number
  constructor(status:number, message:string) { super(message); this.status=status }
}
async function api<T>(path:string, body?:object,role?:Session['role']):Promise<T> {
  const response = await fetch(path, {
    method: body ? 'POST':'GET',
    headers: body ? {'Content-Type':'application/json',...(role?{'X-Mungs-Role':role}:{})}:{},
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  })
  const data = await response.json().catch(()=>null)
  if(!response.ok || !data) throw new RequestError(response.status,data?.message ?? '요청을 처리하지 못했어요. 입력이나 서버 상태를 확인해 주세요.')
  return data
}
const message = (err:unknown) => err instanceof RequestError ? err.message : '서버에 연결할 수 없어요. 네트워크를 확인해 주세요.'
const isExpired = (err:unknown) => err instanceof RequestError && err.status===401
const requestId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')

function SignIn({signedIn}: {signedIn:(session:Session)=>void}) {
  const [pending,setPending]=useState(false)
  const [error,setError]=useState('')
  async function login(role:string,pin:string) {
    setPending(true)
    try {signedIn(await api<Session>('/api/login',{role,pin}))}
    catch(err){setError(message(err));setPending(false)}
  }
  return <div className="welcome">
    <main className="signin">
      <section className="welcome-art">
        <div>
          <Brand/>
          <div className="welcome-copy">
            <p className="welcome-eyebrow">Workshop Operations</p>
            <h1>오늘의 수업과 준비를<br/>단정하게 정리해요</h1>
            <p className="welcome-sub">예약부터 계량표, 재고, 구매처별 장보기까지 한 화면에서 관리합니다.</p>
          </div>
        </div>
        <ul className="welcome-points">
          <li>수업·생산 통합 계량표 자동 계산</li>
          <li>보유량·안전재고·입고 예정 실시간 추적</li>
          <li>식이 주의 재료 사전 확인 및 알림</li>
        </ul>
      </section>
      <section className="account-list stack">
        <span className="pill demo">가상 데이터 체험</span>
        <h2>어떤 역할로 시작할까요?</h2>
        <p className="muted">계정을 선택하면 바로 로그인돼요.</p>
        {roles.map(([role,title,detail,Icon,pin])=>
          <button key={role} className={'account row '+role} disabled={pending} onClick={()=>login(role,pin)}>
            <span className="role-icon"><Icon size={20}/></span>
            <span><b>{title}{role==='staff'?'으로':'로'} 시작</b><small>{detail}</small></span>
            <ArrowRight size={18}/>
          </button>
        )}
        {error&&<p role="alert" className="warning">{error}</p>}
        <p className="small muted demo-hint">체험용 공방입니다. 실제 고객 정보는 입력하지 마세요.</p>
        <PhoneLink/>
      </section>
    </main>
  </div>
}
function Loading({error}: {error?:string}) {
  return <div className="loading-screen stack"><Brand/>{error?<><p role="alert">{error}</p><button className="btn" onClick={()=>location.reload()}>다시 연결</button></>:<LoaderCircle className="spin" aria-label="불러오는 중"/>}</div>
}
function Toast({text}:{text:string}) {
  const [target,setTarget]=useState<HTMLElement>(document.body)
  // A save can close a native dialog and show feedback in the same render.
  useLayoutEffect(()=>{setTarget(document.querySelector<HTMLDialogElement>('dialog[open]')??document.body)})
  return createPortal(<div className="toast" role="status">{text}</div>,target)
}

function Workspace({session,exit}: {session:Session;exit:()=>void}) {
  const [state,setState] = useState<State>()
  const [range,changeRange] = useState<string[]>([])
  const [page,current] = useState<Page>('home')
  const [consultId,setConsultId] = useState<string>()
  const [busy,working] = useState(false)
  const [error,fail] = useState('')
  const [adding,newBooking] = useState(false)
  const [profile,showProfile] = useState(false)
  const [alert,announce] = useState('')
  const [stale,markStale] = useState(false)
  const lock = useRef(false)
  const hide = useRef<number|undefined>(undefined)
  function toast(text:string) {
    clearTimeout(hide.current)
    announce(text)
    hide.current=window.setTimeout(()=>announce(''),4200)
  }
  async function load(from?:string,to=from) {
    const query=from ? '?from='+from+'&to='+to : ''
    const data=await api<State>('/api/state'+query)
    if(data.role!==session.role) { location.reload(); return }
    markStale(false)
    setState(data)
    changeRange([from||data.today,to||data.today])
  }
  useEffect(()=>{load().catch(err=>isExpired(err)?exit():fail(message(err)))},[])
  useEffect(()=>{
    if(!state) return
    let active=true
    const refresh=async()=>{
      if(document.hidden || lock.current || document.querySelector('dialog[open]')) return
      const query=page==='home'?'':'?from='+range[0]+'&to='+range[1]
      try {
        const data=await api<State>('/api/state'+query)
        if(!active || lock.current || document.querySelector('dialog[open]')) return
        if(data.role!==session.role) { location.reload(); return }
        markStale(false)
        if(data.revision!==state.revision || data.today!==state.today) {
          setState(data)
          if(page==='home') changeRange([data.today,data.today])
        }
      } catch(err) {
        if(!active || lock.current) return
        if(isExpired(err)) exit()
        else markStale(true)
      }
    }
    if(page!=='home') void refresh()
    const interval=window.setInterval(refresh,30000)
    document.addEventListener('visibilitychange',refresh)
    window.addEventListener('pageshow',refresh)
    return ()=>{
      active=false
      clearInterval(interval)
      document.removeEventListener('visibilitychange',refresh)
      window.removeEventListener('pageshow',refresh)
    }
  },[state?.revision,state?.today,page,range[0],range[1]])
  function setRange(from:string,to=from) {
    if(lock.current || !from || !to) return
    if(from>to){toast('종료일은 시작일 이후로 선택해 주세요.');return}
    lock.current=true
    working(true)
    load(from,to).catch(err=>isExpired(err)?exit():toast(message(err))).finally(()=>{lock.current=false;working(false)})
  }
  function go(next:Page) {
    if(lock.current) return
    if(next==='home' && state) {
      lock.current=true
      working(true)
      load().catch(err=>isExpired(err)?exit():fail(message(err))).finally(()=>{lock.current=false;working(false)})
    }
    setConsultId(undefined)
    current(next);newBooking(false);showProfile(false)
    window.scrollTo(0,0)
  }
  function openConsult(bookingId:string) {
    if(lock.current) return
    setConsultId(bookingId)
    current('consult');newBooking(false);showProfile(false)
    window.scrollTo(0,0)
  }
  const [from,to]=range
  const mutate: Props['mutate'] = async (path,body,success='저장했어요.') => {
    if(lock.current || !state) return false
    lock.current=true
    working(true)
    let saved=false
    try {
      await api(path,{...body,requestId:requestId(),revision:state.revision},session.role)
      saved=true
      if(page==='home') await load()
      else await load(from,to)
      toast(success)
      return true
    } catch(err) {
      if(isExpired(err)) exit()
      else if(err instanceof RequestError && err.status===409) fail(err.message+' 최신 정보로 다시 연결한 후 내용을 확인해 주세요.')
      else if(saved || !(err instanceof RequestError)) fail('저장 결과를 확인하지 못했어요. 재입력 전에 다시 연결해 주세요.')
      else toast(message(err))
      return false
    } finally {lock.current=false;working(false)}
  }
  async function logout() {
    try {await api('/api/logout',{});exit()}
    catch(err){if(isExpired(err)) exit();else toast(message(err))}
  }
  if(!state || error) return <Loading error={error}/>
  const props:Props = {state,session,page,from,to,setRange,go,openConsult,mutate,busy,toast}
  const items=links.filter(p=>(p!=='audit'&&p!=='reports'&&p!=='integrations'&&p!=='catalog')||session.role!=='staff')
  function link(p:Page,mobile=false) {
    const [title,Icon] = navigation[p]
    const active = p===page || (mobile&&p==='more'&&!bottom.includes(page))
    return <button key={p} className={'nav-item '+(active?'active':'')} aria-current={active?'page':undefined} onClick={()=>go(p)}><Icon size={21}/>{title}</button>
  }
  const home=page==='home'
  const add=()=>newBooking(true)
  return <div className="workspace">
    <aside>
      <Brand/>
      <nav className="sidenav">{items.map(p=>link(p))}</nav>
      <button className="profile row" onClick={()=>showProfile(true)}><CircleUserRound/><strong>{session.name}님</strong><span className="pill demo">체험 계정</span></button>
    </aside>
    <main className="main">
      <header className="between app-head">
        <div className="row">
          <div className="mobile-brand">{home?<Brand/>:<h1>{navigation[page][0]}</h1>}</div>
          <h1 className="page-title">{home?'오늘의 공방':navigation[page][0]}</h1>
          <span className="pill demo">체험용</span>
        </div>
        <div className="row head-actions">
          <button aria-label="새로고침" className="icon-btn" disabled={busy} onClick={()=>setRange(from,to)}><RefreshCw size={18} className={busy?'spin':''}/></button>
          <button className="icon-btn mobile-profile" aria-label="내 계정" onClick={()=>showProfile(true)}><CircleUserRound/></button>
          {['home','bookings','calendar'].includes(page)&&<button className="btn primary add-booking" onClick={add}><Plus size={19}/>예약 등록</button>}
        </div>
      </header>
      {stale&&<p role="alert" className="warning">새 데이터를 불러오지 못했어요. 작업 전 새로고침해 주세요.</p>}
      {home && busy && (from!==state.today || to!==state.today)?<p>오늘의 일정을 불러오는 중…</p>:home ? <Dashboard {...props} addBooking={add}/>
        :page==='calendar'||page==='bookings'?<Schedule {...props} addBooking={add}/>
        :page==='consult'?<Consult {...props} bookingId={consultId}/>
        :page==='inventory'?<Inventory {...props}/>
        :page==='tasks'?<Tasks {...props}/>
        :page==='prep'||page==='shopping'?<Planning {...props}/>
        :page==='reports'?<Reports {...props}/>
        :page==='integrations'?<Integrations {...props}/>
        :page==='install'?<Install {...props}/>
        :page==='catalog'?<Catalog {...props}/>
        :page==='nutrition'?<Nutrition {...props}/>
        :page==='more'? <div className="stack">
          <AlertsPanel state={state} go={go} openConsult={openConsult} compact/>
          <div className="card stack">
          <div className="between"><h2>{session.name}님</h2><button className="btn small" onClick={logout}><LogOut size={16}/>로그아웃</button></div>
          <div className="more-list">{items.map(p=>{const [name,Icon]=navigation[p];return <button className="row" key={p} onClick={()=>go(p)}><Icon size={20}/>{name}<ChevronRight size={17}/></button>})}</div>
        </div></div>
        :<Management key={page} {...props}/>}
    </main>
    <nav className="bottom">{bottom.map(p=>link(p,true))}</nav>
    {adding&&<BookingEditor {...props} close={()=>newBooking(false)}/>}
    {profile&&<Modal title="내 계정" onClose={()=>showProfile(false)}><div className="stack">
      <h3>{session.name}님 · 체험 계정</h3>
      <p className="notice">Mungs 체험용 공방입니다. 실제 고객 정보는 입력하지 마세요.</p>
      <PhoneLink/>
      <button className="btn" onClick={logout}><LogOut size={18}/>로그아웃</button>
    </div></Modal>}
    {alert&&<Toast text={alert}/>}
  </div>
}

function App() {
  const [session,setSession]=useState<Session|null>()
  const [error,setError]=useState('')
  useEffect(()=>{
    api<Session>('/api/session').then(setSession).catch(err=>isExpired(err)?setSession(null):setError(message(err)))
  },[])
  if(session===undefined) return <Loading error={error}/>
  return session?<Workspace session={session} exit={()=>setSession(null)}/>:<SignIn signedIn={setSession}/>
}
createRoot(document.getElementById('root')!).render(<App/>)
if(import.meta.env.PROD&&'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>{})
