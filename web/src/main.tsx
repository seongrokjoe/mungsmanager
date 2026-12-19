import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'
import {
  Bell, ChevronRight, LoaderCircle, LogOut, Plus, RefreshCw, Smartphone,
} from 'lucide-react'
import type { Page, Props, Session, State } from './types'
import { Modal, add as addDays, dayNames } from './ui'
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
import Login from './Login'
import Nutrition from './Nutrition'
import Production from './Production'
import Settlement from './Settlement'
import Notifications from './Notifications'
import { resolveNotificationTarget } from './notificationsMath'
import 'pretendard/dist/web/variable/pretendardvariable.css'
import './styles.css'
import './shell.css'

const navigation: Record<Page, string> = {
  home: '홈',
  calendar: '캘린더',
  bookings: '예약 관리',
  consult: '수업 진행',
  prep: '재료 준비',
  shopping: '장보기',
  stock: '재고 관리',
  inventory: 'LOT·소비기한',
  tasks: '업무 정리',
  recipes: '레시피 관리',
  dogs: '고객 · 강아지',
  production: '생산 관리',
  orders: '주문 관리',
  integrations: '스토어·캘린더 연동',
  reports: '월간 리포트',
  assistant: '업무 비서',
  audit: '변경 이력',
  install: '홈 화면에 추가하기',
  catalog: '구매처·가격',
  nutrition: '영양 분석',
  settlement: '정산',
  notifications: '알림',
  more: '메뉴',
}
const links = (Object.keys(navigation) as Page[]).filter((p) => p !== 'more')

function fullKoreanDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  const wd = dayNames[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
  return `${y}년 ${m}월 ${d}일 ${wd}요일`
}

function Brand({ asButton, onClick }: { asButton?: boolean; onClick?: () => void }) {
  const inner = (
    <>
      <strong>Mungs</strong>
      <span>Manager</span>
    </>
  )
  if (asButton) {
    return (
      <button type="button" className="ledger-wordmark" onClick={onClick}>
        {inner}
      </button>
    )
  }
  return <div className="ledger-wordmark">{inner}</div>
}

function PhoneLink() {
  return ['localhost', '127.0.0.1'].includes(location.hostname) ? (
    <a className="text-btn phone" href="/phone">
      <Smartphone size={16} />
      휴대폰 연결
      <ChevronRight size={16} />
    </a>
  ) : null
}

class RequestError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function api<T>(path: string, body?: object, role?: Session['role']): Promise<T> {
  const response = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json', ...(role ? { 'X-Mungs-Role': role } : {}) } : {},
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    throw new RequestError(response.status, data?.message ?? '요청을 처리하지 못했어요. 입력이나 서버 상태를 확인해 주세요.')
  }
  return data
}
const message = (err: unknown) => (err instanceof RequestError ? err.message : '서버에 연결할 수 없어요. 네트워크를 확인해 주세요.')
const isExpired = (err: unknown) => err instanceof RequestError && err.status === 401
const requestId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('')

function Loading({ error }: { error?: string }) {
  return (
    <div className="loading-screen stack">
      <Brand />
      {error ? (
        <>
          <p role="alert">{error}</p>
          <button className="btn" onClick={() => location.reload()}>
            다시 연결
          </button>
        </>
      ) : (
        <LoaderCircle className="spin" aria-label="불러오는 중" />
      )}
    </div>
  )
}

function Toast({ text }: { text: string }) {
  const [target, setTarget] = useState<HTMLElement>(document.body)
  // A save can close a native dialog and show feedback in the same render.
  useLayoutEffect(() => {
    setTarget(document.querySelector<HTMLDialogElement>('dialog[open]') ?? document.body)
  })
  return createPortal(
    <div className="toast" role="status">
      {text}
    </div>,
    target,
  )
}

function Workspace({ session, exit }: { session: Session; exit: () => void }) {
  const [state, setState] = useState<State>()
  const [range, changeRange] = useState<string[]>([])
  const [page, current] = useState<Page>('home')
  const [consultId, setConsultId] = useState<string>()
  const [busy, working] = useState(false)
  const [error, fail] = useState('')
  const [adding, newBooking] = useState(false)
  const [profile, showProfile] = useState(false)
  const [alert, announce] = useState('')
  const [stale, markStale] = useState(false)
  const [unreadNotifs, setUnreadNotifs] = useState(0)
  const lock = useRef(false)
  const mutating = useRef(false)
  const customRangeAt = useRef(0)
  const handledUrl = useRef(false)
  const hide = useRef<number | undefined>(undefined)

  function toast(text: string) {
    clearTimeout(hide.current)
    announce(text)
    hide.current = window.setTimeout(() => announce(''), 4200)
  }

  async function load(from?: string, to = from) {
    const query = from ? '?from=' + from + '&to=' + to : ''
    const data = await api<State>('/api/state' + query)
    if (data.role !== session.role) {
      location.reload()
      return
    }
    markStale(false)
    setState(data)
    changeRange([from || data.today, to || data.today])
  }

  async function refreshNotifications() {
    try {
      const data = await api<{ unread?: number }>('/api/notifications?limit=50')
      if (typeof data.unread === 'number') setUnreadNotifs(data.unread)
    } catch {
      // 알림 API가 아직 없거나 일시 오류일 때 앱을 깨뜨리지 않는다.
    }
  }

  useEffect(() => {
    load().catch((err) => (isExpired(err) ? exit() : fail(message(err))))
    void refreshNotifications()
  }, [])

  useEffect(() => {
    if (!state || handledUrl.current) return
    handledUrl.current = true
    const params = new URLSearchParams(location.search)
    const screen = params.get('screen')
    const id = params.get('id')
    if (screen) {
      const target = resolveNotificationTarget({ screen, relatedId: id }, state.workshop.bookings, session.role)
      if (target) {
        if (target.page === 'consult' && target.consultBookingId) openConsult(target.consultBookingId)
        else go(target.page)
      }
      history.replaceState(null, '', location.pathname)
    }
  }, [state])

  useEffect(() => {
    if (!state || !('serviceWorker' in navigator)) return
    const onSwMessage = (ev: MessageEvent) => {
      const msg = ev.data
      if (!msg || msg.type !== 'mungs:navigate') return
      const target = resolveNotificationTarget(
        { screen: String(msg.screen || ''), relatedId: msg.id ? String(msg.id) : null },
        state.workshop.bookings,
        session.role,
      )
      if (!target) return
      if (target.page === 'consult' && target.consultBookingId) openConsult(target.consultBookingId)
      else go(target.page)
    }
    navigator.serviceWorker.addEventListener('message', onSwMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage)
  }, [state, session.role])

  useEffect(() => {
    if (!state) return
    let active = true
    const refresh = async () => {
      if (document.hidden || lock.current || document.querySelector('dialog[open]')) return
      const query = page === 'home' ? '' : '?from=' + range[0] + '&to=' + range[1]
      void refreshNotifications()
      try {
        const data = await api<State>('/api/state' + query)
        if (!active || lock.current || document.querySelector('dialog[open]')) return
        if (data.role !== session.role) {
          location.reload()
          return
        }
        markStale(false)
        if (data.revision !== state.revision || data.today !== state.today) {
          setState(data)
          if (page === 'home') changeRange([data.today, data.today])
        }
      } catch (err) {
        if (!active || lock.current) return
        if (isExpired(err)) exit()
        else markStale(true)
      }
    }
    if (page !== 'home') void refresh()
    const interval = window.setInterval(refresh, 30000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('pageshow', refresh)
    return () => {
      active = false
      clearInterval(interval)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('pageshow', refresh)
    }
  }, [state?.revision, state?.today, page, range[0], range[1]])

  function setRange(from: string, to = from) {
    if (mutating.current || !from || !to) return
    if (from > to) {
      toast('종료일은 시작일 이후로 선택해 주세요.')
      return
    }
    customRangeAt.current = performance.now()
    lock.current = true
    working(true)
    load(from, to)
      .catch((err) => (isExpired(err) ? exit() : toast(message(err))))
      .finally(() => {
        lock.current = false
        working(false)
      })
  }

  function go(next: Page) {
    if (mutating.current) return
    const hasCustomRange = performance.now() - customRangeAt.current < 150
    if (next === 'home' && state) {
      lock.current = true
      working(true)
      load()
        .catch((err) => (isExpired(err) ? exit() : fail(message(err))))
        .finally(() => {
          lock.current = false
          working(false)
        })
    } else if (next === 'shopping' && state && !hasCustomRange) {
      lock.current = true
      working(true)
      load(state.today, addDays(state.today, 2))
        .catch((err) => (isExpired(err) ? exit() : toast(message(err))))
        .finally(() => {
          lock.current = false
          working(false)
        })
    } else if (next === 'stock' && state && !hasCustomRange) {
      lock.current = true
      working(true)
      load(state.today, addDays(state.today, 5))
        .catch((err) => (isExpired(err) ? exit() : toast(message(err))))
        .finally(() => {
          lock.current = false
          working(false)
        })
    }
    setConsultId(undefined)
    current(next)
    newBooking(false)
    showProfile(false)
    window.scrollTo(0, 0)
  }

  function openConsult(bookingId: string) {
    if (mutating.current) return
    setConsultId(bookingId)
    current('consult')
    newBooking(false)
    showProfile(false)
    window.scrollTo(0, 0)
  }

  const [from, to] = range
  const mutate: Props['mutate'] = async (path, body, success = '저장했어요.') => {
    if (mutating.current || lock.current || !state) return false
    mutating.current = true
    lock.current = true
    working(true)
    let saved = false
    try {
      await api(path, { ...body, requestId: requestId(), revision: state.revision }, session.role)
      saved = true
      if (page === 'home') await load()
      else await load(from, to)
      toast(success)
      return true
    } catch (err) {
      if (isExpired(err)) exit()
      else if (err instanceof RequestError && err.status === 409) {
        fail(err.message + ' 최신 정보로 다시 연결한 후 내용을 확인해 주세요.')
      } else if (saved || !(err instanceof RequestError)) {
        fail('저장 결과를 확인하지 못했어요. 재입력 전에 다시 연결해 주세요.')
      } else {
        toast(message(err))
      }
      return false
    } finally {
      mutating.current = false
      lock.current = false
      working(false)
    }
  }

  async function logout() {
    try {
      await api('/api/logout', {})
      exit()
    } catch (err) {
      if (isExpired(err)) exit()
      else toast(message(err))
    }
  }

  if (!state || error) return <Loading error={error} />

  const props: Props = { state, session, page, from, to, setRange, go, openConsult, mutate, busy, toast }
  const items = links.filter(
    (p) =>
      p !== 'inventory' &&
      p !== 'integrations' &&
      ((p !== 'audit' && p !== 'reports' && p !== 'catalog' && p !== 'settlement') || session.role !== 'staff'),
  )
  const sidebarItems = items.filter((p) => p !== 'consult')
  const home = page === 'home'
  const add = () => newBooking(true)
  const pageTitle = home ? '오늘의 공방' : page === 'more' ? '전체 메뉴' : navigation[page]
  const roleLabel = session.role === 'owner' ? '대표' : session.role === 'admin' ? '관리자' : '직원'

  return (
    <div className="workspace ledger-workspace">
      {/* PC 마스트헤드 */}
      <header className="ledger-masthead">
        <div className="ledger-masthead-inner">
          <div className="ledger-masthead-left">
            <Brand asButton onClick={() => go('home')} />
          </div>
          <div className="ledger-masthead-edition tabular">
            <span>{fullKoreanDate(state.today)}</span>
            <span className="ledger-ed-dot" aria-hidden="true">·</span>
            <span>{session.name}님</span>
            <span className="ledger-ed-dot" aria-hidden="true">·</span>
            <span>체험용</span>
          </div>
          <div className="ledger-masthead-right">
            <button
              type="button"
              aria-label={unreadNotifs > 0 ? `알림 (안 읽음 ${unreadNotifs}건)` : '알림'}
              className={'icon-btn head-bell' + (page === 'notifications' ? ' active' : '')}
              onClick={() => go('notifications')}
            >
              <Bell size={17} />
              {unreadNotifs > 0 && (
                <span className="head-bell-badge" aria-hidden="true">
                  {unreadNotifs > 99 ? '99+' : unreadNotifs}
                </span>
              )}
            </button>
            <button
              type="button"
              aria-label="새로고침"
              className="icon-btn"
              disabled={busy}
              onClick={() => {
                setRange(from, to)
                void refreshNotifications()
              }}
            >
              <RefreshCw size={17} className={busy ? 'spin' : ''} />
            </button>
            <button
              type="button"
              className="ledger-account-link"
              onClick={() => showProfile(true)}
            >
              {session.name}님
            </button>
            <button
              type="button"
              className={'ledger-consult-link' + (page === 'consult' ? ' active' : '')}
              aria-current={page === 'consult' ? 'page' : undefined}
              onClick={() => go('consult')}
            >
              수업 진행
            </button>
          </div>
        </div>
      </header>

      {/* 휴대폰 상단 한 줄 머리 */}
      <header className="ledger-mobile-head">
        <div className="ledger-mobile-title-wrap">
          {home ? <Brand asButton onClick={() => go('home')} /> : <span className="ledger-mobile-title">{pageTitle}</span>}
        </div>
        <div className="ledger-mobile-actions">
          <button
            type="button"
            aria-label={unreadNotifs > 0 ? `알림 (안 읽음 ${unreadNotifs}건)` : '알림'}
            className={'icon-btn head-bell' + (page === 'notifications' ? ' active' : '')}
            onClick={() => go('notifications')}
          >
            <Bell size={18} />
            {unreadNotifs > 0 && (
              <span className="head-bell-badge" aria-hidden="true">
                {unreadNotifs > 99 ? '99+' : unreadNotifs}
              </span>
            )}
          </button>
          <button
            type="button"
            className={'ledger-consult-link' + (page === 'consult' ? ' active' : '')}
            aria-current={page === 'consult' ? 'page' : undefined}
            onClick={() => go('consult')}
          >
            수업 진행
          </button>
        </div>
      </header>

      <div className="ledger-shell">
        {/* PC 좌측 186px 장부 색인 메뉴 (아이콘 없음, 1단계) */}
        <aside className="ledger-index" aria-label="주 메뉴">
          <div className="ledger-index-kicker">목차</div>
          <nav className="ledger-index-list">
            {sidebarItems.map((p) => {
              const active = p === page
              return (
                <button
                  key={p}
                  type="button"
                  className={'ledger-index-link' + (active ? ' active' : '')}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => go(p)}
                >
                  <span>{navigation[p]}</span>
                  {p === 'notifications' && unreadNotifs > 0 && (
                    <span className="ledger-index-badge">{unreadNotifs > 99 ? '99+' : unreadNotifs}</span>
                  )}
                </button>
              )
            })}
          </nav>
        </aside>

        {/* 본문 */}
        <main className="main ledger-main">
          <header className="ledger-headline">
            <div className="ledger-headline-left">
              <h1 className="page-title">{pageTitle}</h1>
              {home && <p className="ledger-headline-sub tabular">{fullKoreanDate(state.today)}</p>}
            </div>
            <div className="ledger-headline-actions">
              {['home', 'bookings', 'calendar'].includes(page) && (
                <button type="button" className="btn primary add-booking" onClick={add}>
                  <Plus size={17} />
                  예약 등록
                </button>
              )}
            </div>
          </header>

          {stale && (
            <p role="alert" className="warning">
              새 데이터를 불러오지 못했어요. 작업 전 새로고침해 주세요.
            </p>
          )}

          {home && busy && (from !== state.today || to !== state.today) ? (
            <p className="muted">오늘의 일정을 불러오는 중…</p>
          ) : home ? (
            <Dashboard {...props} addBooking={add} />
          ) : page === 'calendar' || page === 'bookings' ? (
            <Schedule {...props} addBooking={add} />
          ) : page === 'consult' ? (
            <Consult {...props} bookingId={consultId} />
          ) : page === 'inventory' ? (
            <Inventory {...props} />
          ) : page === 'tasks' ? (
            <Tasks {...props} />
          ) : page === 'prep' || page === 'shopping' ? (
            <Planning {...props} />
          ) : page === 'production' ? (
            <Production {...props} />
          ) : page === 'reports' ? (
            <Reports {...props} />
          ) : page === 'integrations' ? (
            <Integrations {...props} />
          ) : page === 'install' ? (
            <Install {...props} />
          ) : page === 'catalog' ? (
            <Catalog {...props} />
          ) : page === 'nutrition' ? (
            <Nutrition {...props} />
          ) : page === 'settlement' ? (
            <Settlement {...props} />
          ) : page === 'notifications' ? (
            <Notifications {...props} onUnreadChange={setUnreadNotifs} />
          ) : page === 'more' ? (
            <div className="ledger-more stack">
              <section className="ledger-more-section" aria-label="전체 메뉴 색인">
                <button
                  type="button"
                  className="ledger-more-link is-primary"
                  onClick={() => go('consult')}
                >
                  <span>수업 진행</span>
                  <span className="ledger-more-meta">상담 · 녹음</span>
                </button>
                <div className="ledger-more-grid">
                  {sidebarItems.map((p) => (
                    <button
                      key={p}
                      type="button"
                      className="ledger-more-link"
                      onClick={() => go(p)}
                    >
                      <span>{navigation[p]}</span>
                      {p === 'notifications' && unreadNotifs > 0 ? (
                        <span className="ledger-index-badge">{unreadNotifs > 99 ? '99+' : unreadNotifs}건</span>
                      ) : (
                        <ChevronRight size={15} className="muted" />
                      )}
                    </button>
                  ))}
                </div>
              </section>

              <section className="ledger-more-account" aria-label="계정 정보">
                <div className="between wrap">
                  <div>
                    <strong className="ledger-account-name">{session.name}님</strong>
                    <span className="small muted"> · 체험 계정</span>
                  </div>
                  <button type="button" className="btn small" onClick={logout}>
                    <LogOut size={15} />
                    로그아웃
                  </button>
                </div>
                <PhoneLink />
              </section>

              <AlertsPanel state={state} go={go} openConsult={openConsult} compact />
            </div>
          ) : (
            <Management key={page} {...props} />
          )}
        </main>
      </div>

      {/* 휴대폰 하단 고정 2칸 막대: 홈 | 메뉴 */}
      <nav className="ledger-bottom" aria-label="하단 이동">
        <button
          type="button"
          className={'ledger-bottom-btn' + (page === 'home' ? ' active' : '')}
          aria-current={page === 'home' ? 'page' : undefined}
          onClick={() => go('home')}
        >
          홈
        </button>
        <button
          type="button"
          className={'ledger-bottom-btn' + (page !== 'home' ? ' active' : '')}
          aria-current={page === 'more' ? 'page' : undefined}
          onClick={() => go('more')}
        >
          메뉴
        </button>
      </nav>

      {adding && <BookingEditor {...props} close={() => newBooking(false)} />}
      {profile && (
        <Modal title="내 계정" onClose={() => showProfile(false)}>
          <div className="stack">
            <h3>
              {session.name}님 · {roleLabel} · 체험 계정
            </h3>
            <p className="notice">Mungs 체험용 공방입니다. 실제 고객 정보는 입력하지 마세요.</p>
            <PhoneLink />
            <button type="button" className="btn" onClick={logout}>
              <LogOut size={17} />
              로그아웃
            </button>
          </div>
        </Modal>
      )}
      {alert && <Toast text={alert} />}
    </div>
  )
}

function App() {
  const [session, setSession] = useState<Session | null>()
  const [error, setError] = useState('')
  useEffect(() => {
    api<Session>('/api/session')
      .then(setSession)
      .catch((err) => (isExpired(err) ? setSession(null) : setError(message(err))))
  }, [])
  if (session === undefined) return <Loading error={error} />
  return session ? <Workspace session={session} exit={() => setSession(null)} /> : <Login signedIn={setSession} />
}

createRoot(document.getElementById('root')!).render(<App />)
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})
