import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  ChevronRight,
  Info,
  Save,
  Send,
  Settings,
  Smartphone,
} from 'lucide-react'
import type { AppNotification, NotificationSettings, Props, Session } from './types'
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  detectPushSupport,
  formatNotificationTime,
  notificationKindLabel,
  resolveNotificationTarget,
  suggestDeviceName,
  urlBase64ToUint8Array,
  validateNotificationSettings,
} from './notificationsMath'
import './notifications.css'

type NotifTab = 'inbox' | 'settings'
type InboxFilter = 'all' | 'unread'

const ROLE_OPTIONS: readonly { role: Session['role']; label: string }[] = [
  { role: 'owner', label: '대표' },
  { role: 'staff', label: '직원' },
  { role: 'admin', label: '관리자' },
] as const

async function ensureServiceWorkerRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/sw.js')
  if (existing) {
    await navigator.serviceWorker.ready
    return existing
  }
  const reg = await navigator.serviceWorker.register('/sw.js')
  await navigator.serviceWorker.ready
  return reg
}

async function postJson<T>(
  path: string,
  body: object,
  role: Session['role'],
): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Mungs-Role': role,
    },
    body: JSON.stringify(body),
    cache: 'no-store',
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    throw new Error(data?.message ?? '요청을 처리하지 못했어요.')
  }
  return data as T
}

export default function Notifications(
  props: Props & { onUnreadChange?: (unread: number) => void },
) {
  const { state, session, go, openConsult, toast, onUnreadChange } = props
  const canManage = session.role !== 'staff'

  const [tab, setTab] = useState<NotifTab>('inbox')
  const [filter, setFilter] = useState<InboxFilter>('all')

  // 알림함 목록
  const [items, setItems] = useState<AppNotification[]>([])
  const [unread, setUnread] = useState(0)
  const [inboxLoading, setInboxLoading] = useState(false)
  const [inboxError, setInboxError] = useState('')
  const [markingRead, setMarkingRead] = useState(false)

  // 알림 설정 (대표·관리자 전용)
  const [settings, setSettings] = useState<NotificationSettings>(DEFAULT_NOTIFICATION_SETTINGS)
  const [settingsLoading, setSettingsLoading] = useState(false)
  const [settingsSaving, setSettingsSaving] = useState(false)
  const [settingsError, setSettingsError] = useState('')

  // 이 기기 웹 푸시 상태
  const [deviceName, setDeviceName] = useState(() =>
    typeof navigator !== 'undefined' ? suggestDeviceName(navigator.userAgent) : 'PC',
  )
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'default',
  )
  const [subscribedEndpoint, setSubscribedEndpoint] = useState<string | null>(null)
  const [pushBusy, setPushBusy] = useState(false)
  const [pushError, setPushError] = useState('')
  const [pushMessage, setPushMessage] = useState('')

  const pushSupport = useMemo(() => {
    if (typeof window === 'undefined') {
      return detectPushSupport({
        isSecureContext: false,
        hasServiceWorker: false,
        hasPushManager: false,
        hasNotification: false,
        userAgent: '',
        isStandalone: false,
      })
    }
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches === true ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true
    return detectPushSupport({
      isSecureContext: window.isSecureContext,
      hasServiceWorker: 'serviceWorker' in navigator,
      hasPushManager: 'PushManager' in window,
      hasNotification: 'Notification' in window,
      userAgent: navigator.userAgent,
      isStandalone: standalone,
    })
  }, [])

  const loadInbox = useCallback(
    async (signal?: AbortSignal) => {
      setInboxLoading(true)
      setInboxError('')
      try {
        const res = await fetch('/api/notifications?limit=50', {
          cache: 'no-store',
          signal,
        })
        const data = await res.json().catch(() => null)
        if (!res.ok || !data) {
          throw new Error(data?.message ?? '알림 목록을 불러오지 못했어요.')
        }
        const nextItems = Array.isArray(data.items) ? (data.items as AppNotification[]) : []
        const nextUnread =
          typeof data.unread === 'number'
            ? data.unread
            : nextItems.filter((n) => !n.read).length
        setItems(nextItems)
        setUnread(nextUnread)
        onUnreadChange?.(nextUnread)
      } catch (err) {
        if (signal?.aborted) return
        setItems([])
        setInboxError(
          err instanceof Error
            ? err.message
            : '알림 목록을 불러오지 못했어요. 서버 업데이트 후 다시 확인해 주세요.',
        )
      } finally {
        if (!signal?.aborted) setInboxLoading(false)
      }
    },
    [onUnreadChange],
  )

  useEffect(() => {
    const controller = new AbortController()
    void loadInbox(controller.signal)
    return () => controller.abort()
  }, [loadInbox, state.revision])

  useEffect(() => {
    if (!canManage && tab === 'settings') setTab('inbox')
  }, [canManage, tab])

  useEffect(() => {
    if (!canManage || tab !== 'settings') return
    const controller = new AbortController()
    setSettingsLoading(true)
    setSettingsError('')
    fetch('/api/notifications/settings', { cache: 'no-store', signal: controller.signal })
      .then(async (res) => {
        const data = await res.json().catch(() => null)
        if (!res.ok || !data) {
          throw new Error(data?.message ?? '알림 설정을 불러오지 못했어요.')
        }
        setSettings(data as NotificationSettings)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setSettingsError(
          err instanceof Error ? err.message : '알림 설정을 불러오지 못했어요.',
        )
      })
      .finally(() => {
        if (!controller.signal.aborted) setSettingsLoading(false)
      })
    return () => controller.abort()
  }, [canManage, tab])

  useEffect(() => {
    if (!pushSupport.supported) return
    let active = true
    navigator.serviceWorker
      .getRegistration('/sw.js')
      .then((reg) => reg?.pushManager.getSubscription())
      .then((sub) => {
        if (!active) return
        setSubscribedEndpoint(sub?.endpoint ?? null)
        if (typeof Notification !== 'undefined') setPermission(Notification.permission)
      })
      .catch(() => {
        // 기존 구독 조회 실패는 무시하고 미구독으로 표시
      })
    return () => {
      active = false
    }
  }, [pushSupport.supported])

  const visibleItems = useMemo(
    () => (filter === 'unread' ? items.filter((i) => !i.read) : items),
    [items, filter],
  )

  async function markAllRead() {
    if (markingRead || unread === 0) return
    setMarkingRead(true)
    setInboxError('')
    try {
      await postJson('/api/notifications/read', { all: true }, session.role)
      setItems((prev) => prev.map((i) => ({ ...i, read: true })))
      setUnread(0)
      onUnreadChange?.(0)
      toast('모든 알림을 읽음으로 표시했어요.')
    } catch (err) {
      setInboxError(err instanceof Error ? err.message : '읽음 처리에 실패했어요.')
    } finally {
      setMarkingRead(false)
    }
  }

  async function handleNotificationClick(item: AppNotification) {
    if (!item.read) {
      try {
        await postJson('/api/notifications/read', { ids: [item.id] }, session.role)
        setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, read: true } : x)))
        setUnread((prev) => {
          const next = Math.max(0, prev - 1)
          onUnreadChange?.(next)
          return next
        })
      } catch {
        // 읽음 처리 실패해도 화면 이동은 계속 진행
      }
    }
    const target = resolveNotificationTarget(item, state.workshop.bookings, session.role)
    if (!target) return
    if (target.page === 'consult' && target.consultBookingId && openConsult) {
      openConsult(target.consultBookingId)
      return
    }
    if (target.page !== 'notifications') {
      go(target.page)
    }
  }

  async function subscribeDevice() {
    if (pushBusy) return
    setPushError('')
    setPushMessage('')
    if (!pushSupport.supported) {
      setPushError(pushSupport.reason)
      return
    }
    const trimmedDevice = deviceName.trim()
    if (!trimmedDevice || trimmedDevice.length > 40) {
      setPushError('기기 이름은 1~40자로 입력해 주세요.')
      return
    }

    setPushBusy(true)
    try {
      const perm = await Notification.requestPermission()
      setPermission(perm)
      if (perm !== 'granted') {
        setPushError(
          '알림 권한이 허용되지 않았어요. 브라우저 주소창 옆 사이트 설정에서 알림을 허용한 뒤 다시 시도해 주세요.',
        )
        return
      }

      const keyRes = await fetch('/api/push/key', { cache: 'no-store' })
      const keyData = await keyRes.json().catch(() => null)
      if (!keyRes.ok || !keyData?.publicKey) {
        throw new Error(keyData?.message ?? '푸시 공개 키를 불러오지 못했어요.')
      }

      const reg = await ensureServiceWorkerRegistration()
      const expectedKey = urlBase64ToUint8Array(String(keyData.publicKey))
      let sub = await reg.pushManager.getSubscription()
      if (sub?.options?.applicationServerKey) {
        const existingKey = new Uint8Array(sub.options.applicationServerKey)
        const sameKey =
          existingKey.length === expectedKey.length &&
          existingKey.every((b, idx) => b === expectedKey[idx])
        if (!sameKey) {
          await sub.unsubscribe()
          sub = null
        }
      }
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: expectedKey,
        })
      }

      const json = sub.toJSON()
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error('브라우저 푸시 구독 정보를 읽지 못했어요.')
      }

      await postJson(
        '/api/push/subscribe',
        {
          subscription: {
            endpoint: json.endpoint,
            keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
          },
          device: trimmedDevice,
        },
        session.role,
      )
      setSubscribedEndpoint(json.endpoint)
      setPushMessage(`‘${trimmedDevice}’ 기기를 웹 푸시 수신 기기로 등록했어요.`)
      toast('이 기기에서 알림을 받도록 설정했어요.')
    } catch (err) {
      setPushError(
        err instanceof Error ? err.message : '이 기기의 웹 푸시 구독에 실패했어요.',
      )
    } finally {
      setPushBusy(false)
    }
  }

  async function unsubscribeDevice() {
    if (pushBusy) return
    setPushBusy(true)
    setPushError('')
    setPushMessage('')
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js')
      const sub = await reg?.pushManager.getSubscription()
      const endpoint = sub?.endpoint ?? subscribedEndpoint
      if (endpoint) {
        await postJson('/api/push/unsubscribe', { endpoint }, session.role)
      }
      if (sub) {
        await sub.unsubscribe()
      }
      setSubscribedEndpoint(null)
      setPushMessage('이 기기의 웹 푸시 구독을 해제했어요.')
      toast('이 기기 알림을 해제했어요.')
    } catch (err) {
      setPushError(err instanceof Error ? err.message : '알림 해제에 실패했어요.')
    } finally {
      setPushBusy(false)
    }
  }

  async function sendTestPush() {
    if (pushBusy) return
    setPushBusy(true)
    setPushError('')
    setPushMessage('')
    try {
      const res = await postJson<{ sent: number; failed: number }>(
        '/api/push/test',
        {},
        session.role,
      )
      const msg = `시험 알림을 보냈어요 (전송 ${res?.sent ?? 0}건, 실패 ${res?.failed ?? 0}건).`
      setPushMessage(msg)
      toast(msg)
      await loadInbox()
    } catch (err) {
      setPushError(err instanceof Error ? err.message : '시험 알림 발송에 실패했어요.')
    } finally {
      setPushBusy(false)
    }
  }

  function toggleRuleRole(
    ruleKey: keyof NotificationSettings,
    role: Session['role'],
  ) {
    setSettings((prev) => {
      const cur = prev[ruleKey].roles
      const exists = cur.includes(role)
      const next = exists ? cur.filter((r) => r !== role) : [...cur, role]
      return {
        ...prev,
        [ruleKey]: { ...prev[ruleKey], roles: next },
      }
    })
    setSettingsError('')
  }

  async function saveSettings(e: FormEvent) {
    e.preventDefault()
    const err = validateNotificationSettings(settings)
    if (err) {
      setSettingsError(err)
      return
    }
    setSettingsSaving(true)
    setSettingsError('')
    try {
      await postJson('/api/notifications/settings', settings, session.role)
      toast('알림 규칙 설정을 저장했어요.')
    } catch (saveErr) {
      setSettingsError(
        saveErr instanceof Error ? saveErr.message : '알림 설정을 저장하지 못했어요.',
      )
    } finally {
      setSettingsSaving(false)
    }
  }

  return (
    <div className="ntf">
      {/* 이 기기에서 알림 받기 (모든 역할) */}
      <section className="ntf-card" aria-label="이 기기에서 알림 받기">
        <div className="ntf-head">
          <div>
            <h2 className="ntf-title">
              <Smartphone size={18} />
              이 기기에서 알림 받기
            </h2>
            <p className="ntf-sub">
              수업 확인·재고 부족 예상·생산 준비 알림을 브라우저 웹 푸시로 받아볼 수 있어요.
            </p>
          </div>
          <span className={`ntf-badge ${subscribedEndpoint ? 'ok' : ''}`}>
            {subscribedEndpoint ? '구독 중' : permission === 'denied' ? '권한 거부됨' : '미구독'}
          </span>
        </div>

        {!pushSupport.supported ? (
          <div className="ntf-warn" role="status">
            <AlertTriangle size={17} />
            <span>{pushSupport.reason}</span>
          </div>
        ) : (
          <div className="stack">
            <div className="ntf-push-form">
              <label className="field">
                기기 이름 (1~40자)
                <input
                  type="text"
                  maxLength={40}
                  value={deviceName}
                  disabled={Boolean(subscribedEndpoint) || pushBusy}
                  onChange={(e) => setDeviceName(e.target.value)}
                />
              </label>
              <div className="ntf-push-actions">
                {!subscribedEndpoint ? (
                  <button
                    type="button"
                    className="btn primary"
                    disabled={pushBusy}
                    onClick={() => void subscribeDevice()}
                  >
                    <BellRing size={16} />
                    {pushBusy ? '연결 중…' : '이 기기에서 알림 받기'}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn primary"
                      disabled={pushBusy}
                      onClick={() => void sendTestPush()}
                    >
                      <Send size={15} />
                      시험 알림 보내기
                    </button>
                    <button
                      type="button"
                      className="btn danger"
                      disabled={pushBusy}
                      onClick={() => void unsubscribeDevice()}
                    >
                      <BellOff size={15} />
                      알림 해제
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {pushMessage && (
          <p role="status" className="small" style={{ color: 'var(--pine)', fontWeight: 600 }}>
            {pushMessage}
          </p>
        )}
        {pushError && (
          <p role="alert" className="ntf-error">
            {pushError}
          </p>
        )}

        <div className="ntf-guide">
          <Info size={16} />
          <span>{pushSupport.iosGuide}</span>
        </div>
      </section>

      {/* 탭 전환 (대표·관리자만 '알림 설정' 노출) */}
      {canManage && (
        <div className="ntf-tabs" role="tablist" aria-label="알림 화면 탭">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'inbox'}
            className={`ntf-tab${tab === 'inbox' ? ' active' : ''}`}
            onClick={() => setTab('inbox')}
          >
            <Bell size={16} />
            알림함 {unread > 0 ? `(${unread})` : ''}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'settings'}
            className={`ntf-tab${tab === 'settings' ? ' active' : ''}`}
            onClick={() => setTab('settings')}
          >
            <Settings size={16} />
            알림 설정
          </button>
        </div>
      )}

      {/* 탭 1: 알림함 */}
      {tab === 'inbox' && (
        <section className="ntf-card" aria-label="알림함">
          <div className="ntf-head">
            <div>
              <h2 className="ntf-title">
                <Bell size={18} />
                알림함
              </h2>
              <p className="ntf-sub">
                알림 항목을 누르면 읽음으로 표시되고 관련 화면으로 이동해요.
              </p>
            </div>
            <span className={`ntf-badge num ${unread > 0 ? 'warn' : 'ok'}`}>
              안 읽음 {unread}건
            </span>
          </div>

          <div className="ntf-toolbar">
            <div className="ntf-chips" role="group" aria-label="알림 필터">
              <button
                type="button"
                className={`ntf-chip${filter === 'all' ? ' active' : ''}`}
                aria-pressed={filter === 'all'}
                onClick={() => setFilter('all')}
              >
                전체 <span className="num">{items.length}</span>
              </button>
              <button
                type="button"
                className={`ntf-chip${filter === 'unread' ? ' active' : ''}`}
                aria-pressed={filter === 'unread'}
                onClick={() => setFilter('unread')}
              >
                안 읽음 <span className="num">{unread}</span>
              </button>
            </div>

            <button
              type="button"
              className="btn small"
              disabled={markingRead || unread === 0}
              onClick={() => void markAllRead()}
            >
              <CheckCheck size={16} />
              모두 읽음
            </button>
          </div>

          {inboxError && (
            <p role="alert" className="ntf-error">
              {inboxError}
            </p>
          )}

          {inboxLoading ? (
            <p className="muted">알림을 불러오는 중…</p>
          ) : visibleItems.length === 0 ? (
            <div className="ntf-empty">
              {filter === 'unread'
                ? '읽지 않은 알림이 없어요.'
                : '아직 받은 알림이 없어요.'}
            </div>
          ) : (
            <div className="ntf-list" role="list">
              {visibleItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="listitem"
                  className={`ntf-item${item.read ? '' : ' unread'}`}
                  onClick={() => void handleNotificationClick(item)}
                >
                  <div className="ntf-item-main">
                    <div className="ntf-item-top">
                      {!item.read && <span className="ntf-unread-dot" aria-label="안 읽음" />}
                      <span className={`ntf-badge ${item.read ? '' : 'ok'}`}>
                        {notificationKindLabel(item.kind)}
                      </span>
                      <span className="ntf-item-title">{item.title}</span>
                    </div>
                    {item.body && <span className="ntf-item-body">{item.body}</span>}
                    <span className="ntf-item-meta num">
                      {formatNotificationTime(item.createdAt)} · {item.read ? '읽음' : '안 읽음'}
                    </span>
                  </div>
                  <ChevronRight size={17} className="ntf-item-arrow" />
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 탭 2: 알림 설정 (대표·관리자 전용) */}
      {canManage && tab === 'settings' && (
        <section className="ntf-card" aria-label="알림 규칙 설정">
          <div className="ntf-head">
            <div>
              <h2 className="ntf-title">
                <Settings size={18} />
                알림 규칙 설정
              </h2>
              <p className="ntf-sub">
                한국 시각 기준으로 자동 생성·발송되는 3가지 알림 규칙의 시각, 기간과 수신 역할을 설정해요.
              </p>
            </div>
            <span className="ntf-badge">대표·관리자 전용</span>
          </div>

          {settingsLoading ? (
            <p className="muted">알림 설정을 불러오는 중…</p>
          ) : (
            <form className="ntf-rules" onSubmit={saveSettings}>
              {/* 1. 오늘 수업 완료 확인 */}
              <div className="ntf-rule">
                <div className="ntf-rule-head">
                  <label className="ntf-toggle">
                    <input
                      type="checkbox"
                      checked={settings.classCheck.enabled}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          classCheck: { ...settings.classCheck, enabled: e.target.checked },
                        })
                      }
                    />
                    오늘 수업 완료 확인
                  </label>
                  <span className="small muted">오늘 미완료 예약이 남아 있을 때 알림</span>
                </div>
                <div className="ntf-rule-grid cols-2">
                  <label className="field">
                    알림 시각 (HH:mm)
                    <input
                      type="time"
                      required
                      value={settings.classCheck.time}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          classCheck: { ...settings.classCheck, time: e.target.value },
                        })
                      }
                    />
                  </label>
                  <div className="field">
                    <span>받을 역할 (1개 이상)</span>
                    <div className="ntf-roles">
                      {ROLE_OPTIONS.map((opt) => {
                        const active = settings.classCheck.roles.includes(opt.role)
                        return (
                          <button
                            key={opt.role}
                            type="button"
                            className={`ntf-role-btn${active ? ' active' : ''}`}
                            aria-pressed={active}
                            onClick={() => toggleRuleRole('classCheck', opt.role)}
                          >
                            {opt.label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. 재고 부족 예상 */}
              <div className="ntf-rule">
                <div className="ntf-rule-head">
                  <label className="ntf-toggle">
                    <input
                      type="checkbox"
                      checked={settings.stockForecast.enabled}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          stockForecast: { ...settings.stockForecast, enabled: e.target.checked },
                        })
                      }
                    />
                    재고 부족 예상 알림
                  </label>
                  <span className="small muted">오늘부터 설정한 일수 내 부족·부족 예상 재료 안내</span>
                </div>
                <div className="ntf-rule-grid cols-2">
                  <label className="field">
                    알림 시각 (HH:mm)
                    <input
                      type="time"
                      required
                      value={settings.stockForecast.time}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          stockForecast: { ...settings.stockForecast, time: e.target.value },
                        })
                      }
                    />
                  </label>
                  <label className="field">
                    예측 기간 일수 (1~14일)
                    <input
                      type="number"
                      min={1}
                      max={14}
                      step={1}
                      required
                      value={settings.stockForecast.days}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          stockForecast: {
                            ...settings.stockForecast,
                            days: Number(e.target.value) || 1,
                          },
                        })
                      }
                    />
                  </label>
                </div>
                <div className="field">
                  <span>받을 역할 (1개 이상)</span>
                  <div className="ntf-roles">
                    {ROLE_OPTIONS.map((opt) => {
                      const active = settings.stockForecast.roles.includes(opt.role)
                      return (
                        <button
                          key={opt.role}
                          type="button"
                          className={`ntf-role-btn${active ? ' active' : ''}`}
                          aria-pressed={active}
                          onClick={() => toggleRuleRole('stockForecast', opt.role)}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>

              {/* 3. 생산 준비 확인 */}
              <div className="ntf-rule">
                <div className="ntf-rule-head">
                  <label className="ntf-toggle">
                    <input
                      type="checkbox"
                      checked={settings.productionPrep.enabled}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          productionPrep: {
                            ...settings.productionPrep,
                            enabled: e.target.checked,
                          },
                        })
                      }
                    />
                    생산 준비 확인 알림
                  </label>
                  <span className="small muted">예정 생산 기간 시작 전 재료 준비 상태 안내</span>
                </div>
                <div className="ntf-rule-grid cols-2">
                  <label className="field">
                    알림 시각 (HH:mm)
                    <input
                      type="time"
                      required
                      value={settings.productionPrep.time}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          productionPrep: { ...settings.productionPrep, time: e.target.value },
                        })
                      }
                    />
                  </label>
                  <label className="field">
                    사전 알림 일수 (1~14일 전)
                    <input
                      type="number"
                      min={1}
                      max={14}
                      step={1}
                      required
                      value={settings.productionPrep.daysBefore}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          productionPrep: {
                            ...settings.productionPrep,
                            daysBefore: Number(e.target.value) || 1,
                          },
                        })
                      }
                    />
                  </label>
                </div>
                <div className="field">
                  <span>받을 역할 (1개 이상)</span>
                  <div className="ntf-roles">
                    {ROLE_OPTIONS.map((opt) => {
                      const active = settings.productionPrep.roles.includes(opt.role)
                      return (
                        <button
                          key={opt.role}
                          type="button"
                          className={`ntf-role-btn${active ? ' active' : ''}`}
                          aria-pressed={active}
                          onClick={() => toggleRuleRole('productionPrep', opt.role)}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>

              {settingsError && (
                <p role="alert" className="ntf-error">
                  {settingsError}
                </p>
              )}

              <div>
                <button type="submit" className="btn primary" disabled={settingsSaving}>
                  <Save size={16} />
                  {settingsSaving ? '저장 중…' : '알림 설정 저장'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}
    </div>
  )
}
