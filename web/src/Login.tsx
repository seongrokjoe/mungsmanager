import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowRight,
  ChefHat,
  ChevronRight,
  LoaderCircle,
  Lock,
  ShieldCheck,
  Smartphone,
  UsersRound,
} from 'lucide-react'
import type { Session } from './types'
import {
  fetchAppMode,
  formatLoginError,
  validatePinInput,
  type AppMode,
} from './loginState'
import './login.css'

const trialRoles = [
  ['owner', '대표', '수업과 재료비, 구매 계획을 한눈에', ChefHat, '1111'],
  ['staff', '직원', '수업 준비와 입출고 기록', UsersRound, '2222'],
  ['admin', '관리자', '공방 관리와 변경 이력 확인', ShieldCheck, '3333'],
] as const

const productionRoles = [
  ['owner', '대표', '수업 · 재고 · 매출 전체 관리', ChefHat],
  ['staff', '직원', '수업 준비와 입출고 기록', UsersRound],
  ['admin', '관리자', '공방 관리와 변경 이력 확인', ShieldCheck],
] as const

function BrandMark() {
  return (
    <div className="brand row">
      <img width="30" height="30" src="/icon.svg" alt="" />
      <strong>Mungs</strong>
      <span>Manager</span>
    </div>
  )
}

function PhoneConnectLink() {
  return ['localhost', '127.0.0.1'].includes(location.hostname) ? (
    <a className="text-btn phone" href="/phone">
      <Smartphone />
      휴대폰 연결
      <ChevronRight />
    </a>
  ) : null
}

async function postLogin(role: string, pin: string): Promise<Session> {
  let response: Response
  try {
    response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role, pin }),
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    })
  } catch {
    throw new Error(formatLoginError(null))
  }
  const data = (await response.json().catch(() => null)) as
    | (Session & { message?: string })
    | { message?: string }
    | null
  if (!response.ok || !data || !('role' in data)) {
    throw new Error(formatLoginError(response.status, data?.message))
  }
  return { role: data.role, name: data.name }
}

export default function Login({ signedIn }: { signedIn: (session: Session) => void }) {
  const [mode, setMode] = useState<AppMode | 'unreachable' | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [selectedRole, setSelectedRole] = useState<Session['role']>('owner')
  const [pin, setPin] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const pinInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let active = true
    setMode(null)
    fetchAppMode().then((detected) => {
      if (active) setMode(detected)
    })
    return () => {
      active = false
    }
  }, [attempt])

  async function submitLogin(role: Session['role'], secretPin: string) {
    setPending(true)
    setError('')
    try {
      const session = await postLogin(role, secretPin)
      signedIn(session)
    } catch (err) {
      setError(err instanceof Error ? err.message : formatLoginError(null))
      setPending(false)
    }
  }

  async function handleProductionSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const validation = validatePinInput(pin)
    if (validation) {
      setError(validation)
      pinInputRef.current?.focus()
      return
    }
    await submitLogin(selectedRole, pin.trim())
  }

  const activeRoleTitle =
    productionRoles.find(([role]) => role === selectedRole)?.[1] ?? '대표'

  return (
    <div className="welcome">
      <main className="signin">
        <section className="welcome-art">
          <div>
            <BrandMark />
            <div className="welcome-copy">
              <p className="welcome-eyebrow">Workshop Operations</p>
              <h1>
                오늘의 수업과 준비를
                <br />
                단정하게 정리해요
              </h1>
              <p className="welcome-sub">
                예약부터 계량표, 재고, 구매처별 장보기까지 한 화면에서 관리합니다.
              </p>
            </div>
          </div>
          <ul className="welcome-points">
            <li>수업·생산 통합 계량표 자동 계산</li>
            <li>보유량·안전재고·입고 예정 실시간 추적</li>
            <li>식이 주의 재료 사전 확인 및 알림</li>
          </ul>
        </section>

        <section className="account-list stack">
          {mode === null ? (
            <div className="login-checking stack" aria-live="polite">
              <LoaderCircle size={22} className="spin muted" aria-hidden="true" />
              <p className="small muted">로그인 환경을 확인하는 중…</p>
            </div>
          ) : mode === 'unreachable' ? (
            <div className="login-checking stack" role="alert">
              <p className="warning">공방 서버의 상태를 확인하지 못했어요. PC 서버 실행과 네트워크를 확인해 주세요.</p>
              <button type="button" className="btn" onClick={() => setAttempt((n) => n + 1)}>
                다시 확인
              </button>
            </div>
          ) : mode === 'production' ? (
            <>
              <span className="pill">운영 모드</span>
              <h2>공방 계정 로그인</h2>
              <p className="muted">역할을 선택한 뒤 발급된 PIN을 입력해 주세요.</p>

              <div className="login-role-list" role="group" aria-label="로그인 역할 선택">
                {productionRoles.map(([role, title, detail, Icon]) => {
                  const selected = selectedRole === role
                  return (
                    <button
                      key={role}
                      type="button"
                      className={'login-role-btn' + (selected ? ' selected' : '')}
                      aria-pressed={selected}
                      disabled={pending}
                      onClick={() => {
                        setSelectedRole(role)
                        setError('')
                        pinInputRef.current?.focus()
                      }}
                    >
                      <span className="role-icon">
                        <Icon size={19} />
                      </span>
                      <span className="login-role-copy">
                        <b>{title}</b>
                        <small>{detail}</small>
                      </span>
                    </button>
                  )
                })}
              </div>

              <form className="stack login-pin-form" onSubmit={handleProductionSubmit}>
                <label className="field">
                  {activeRoleTitle} PIN
                  <input
                    ref={pinInputRef}
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    spellCheck={false}
                    required
                    maxLength={64}
                    placeholder="발급된 PIN 입력"
                    value={pin}
                    disabled={pending}
                    onChange={(e) => {
                      setPin(e.target.value)
                      if (error) setError('')
                    }}
                  />
                </label>
                {error && (
                  <p role="alert" className="warning">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  className="btn primary block"
                  disabled={pending || !pin.trim()}
                >
                  <Lock size={17} />
                  {pending ? '로그인 확인 중…' : `${activeRoleTitle} 계정으로 로그인`}
                </button>
              </form>
              <PhoneConnectLink />
            </>
          ) : (
            <>
              <span className="pill demo">가상 데이터 체험</span>
              <h2>어떤 역할로 시작할까요?</h2>
              <p className="muted">계정을 선택하면 바로 로그인돼요.</p>
              {trialRoles.map(([role, title, detail, Icon, demoPin]) => (
                <button
                  key={role}
                  type="button"
                  className={'account row ' + role}
                  disabled={pending}
                  onClick={() => void submitLogin(role, demoPin)}
                >
                  <span className="role-icon">
                    <Icon size={20} />
                  </span>
                  <span>
                    <b>
                      {title}
                      {role === 'staff' ? '으로' : '로'} 시작
                    </b>
                    <small>{detail}</small>
                  </span>
                  <ArrowRight size={18} />
                </button>
              ))}
              {error && (
                <p role="alert" className="warning">
                  {error}
                </p>
              )}
              <p className="small muted demo-hint">
                체험용 공방입니다. 실제 고객 정보는 입력하지 마세요.
              </p>
              <PhoneConnectLink />
            </>
          )}
        </section>
      </main>
    </div>
  )
}
