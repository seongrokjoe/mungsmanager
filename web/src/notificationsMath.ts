import type {
  AppNotification,
  Booking,
  NotificationKind,
  NotificationSettings,
  Page,
  Session,
} from './types'

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/
const VALID_ROLES = new Set<Session['role']>(['owner', 'staff', 'admin'])
const VALID_PAGES = new Set<Page>([
  'home',
  'calendar',
  'bookings',
  'consult',
  'prep',
  'shopping',
  'stock',
  'tasks',
  'recipes',
  'dogs',
  'production',
  'orders',
  'reports',
  'audit',
  'assistant',
  'install',
  'catalog',
  'nutrition',
  'settlement',
  'notifications',
  'more',
])
const MANAGER_ONLY_PAGES = new Set<Page>(['audit', 'reports', 'catalog', 'settlement'])

export interface PushEnvCheck {
  isSecureContext: boolean
  hasServiceWorker: boolean
  hasPushManager: boolean
  hasNotification: boolean
  userAgent: string
  isStandalone: boolean
}

export interface PushSupportInfo {
  supported: boolean
  isIos: boolean
  reason: string
  iosGuide: string
}

export const IOS_PUSH_GUIDE =
  '아이폰은 iOS 16.4 이상에서 Safari로 HTTPS 주소를 연 뒤 ‘홈 화면에 추가’한 앱에서만 웹 푸시를 받을 수 있어요. HTTP 주소에서는 알림 구독이 지원되지 않아요.'

export function isIosUserAgent(userAgent: string): boolean {
  return /iPhone|iPad|iPod/i.test(userAgent)
}

export function suggestDeviceName(userAgent: string): string {
  if (/iPhone/i.test(userAgent)) return 'iPhone'
  if (/iPad/i.test(userAgent)) return 'iPad'
  if (/Android/i.test(userAgent)) return 'Android'
  return 'PC'
}

export function detectPushSupport(env: PushEnvCheck): PushSupportInfo {
  const isIos = isIosUserAgent(env.userAgent)
  if (!env.isSecureContext) {
    return {
      supported: false,
      isIos,
      reason:
        '현재 HTTP 주소로 접속 중이어서 웹 푸시를 켤 수 없어요. HTTPS(예: Tailscale HTTPS) 또는 PC의 localhost 주소로 접속해 주세요.',
      iosGuide: IOS_PUSH_GUIDE,
    }
  }
  if (isIos && !env.isStandalone) {
    return {
      supported: false,
      isIos,
      reason:
        '아이폰 브라우저 탭에서는 푸시를 구독할 수 없어요. Safari에서 ‘홈 화면에 추가’로 앱을 설치한 뒤 그 아이콘으로 열어 주세요.',
      iosGuide: IOS_PUSH_GUIDE,
    }
  }
  if (!env.hasServiceWorker || !env.hasPushManager || !env.hasNotification) {
    return {
      supported: false,
      isIos,
      reason:
        '이 브라우저에서는 웹 푸시(Service Worker / PushManager / Notification)를 지원하지 않아요. 최신 Chrome·Edge 또는 iOS 16.4 이상 Safari(홈 화면 추가 앱)를 이용해 주세요.',
      iosGuide: IOS_PUSH_GUIDE,
    }
  }
  return {
    supported: true,
    isIos,
    reason: '',
    iosGuide: IOS_PUSH_GUIDE,
  }
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const trimmed = base64String.trim()
  const padding = '='.repeat((4 - (trimmed.length % 4)) % 4)
  const base64 = (trimmed + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const buffer = new ArrayBuffer(raw.length)
  const output = new Uint8Array(buffer)
  for (let i = 0; i < raw.length; i++) {
    output[i] = raw.charCodeAt(i)
  }
  return output
}

export function validateNotificationSettings(settings: NotificationSettings): string | null {
  const rules: Array<{ label: string; time: string; roles: Session['role'][] }> = [
    { label: '수업 완료 확인', time: settings.classCheck.time, roles: settings.classCheck.roles },
    { label: '재고 부족 예상', time: settings.stockForecast.time, roles: settings.stockForecast.roles },
    { label: '생산 준비 확인', time: settings.productionPrep.time, roles: settings.productionPrep.roles },
  ]
  for (const r of rules) {
    if (!TIME_RE.test(r.time)) {
      return `${r.label} 알림 시각은 HH:mm(00:00~23:59) 형식으로 입력해 주세요.`
    }
    if (!r.roles.length || !r.roles.every((role) => VALID_ROLES.has(role))) {
      return `${r.label} 알림을 받을 역할을 1개 이상 선택해 주세요.`
    }
  }
  if (
    !Number.isInteger(settings.stockForecast.days) ||
    settings.stockForecast.days < 1 ||
    settings.stockForecast.days > 14
  ) {
    return '재고 부족 예상 기간은 1~14일 정수로 입력해 주세요.'
  }
  if (
    !Number.isInteger(settings.productionPrep.daysBefore) ||
    settings.productionPrep.daysBefore < 1 ||
    settings.productionPrep.daysBefore > 14
  ) {
    return '생산 준비 확인 사전 일수는 1~14일 정수로 입력해 주세요.'
  }
  return null
}

export function resolveScreenForRole(
  screen: string | null | undefined,
  role: Session['role'],
): Page | null {
  if (!screen) return null
  const candidate = screen as Page
  if (!VALID_PAGES.has(candidate)) return null
  if (role === 'staff' && MANAGER_ONLY_PAGES.has(candidate)) return null
  return candidate
}

export function resolveNotificationTarget(
  item: Pick<AppNotification, 'screen' | 'relatedId'>,
  bookings: Pick<Booking, 'id'>[],
  role: Session['role'],
): { page: Page; consultBookingId?: string } | null {
  const related = item.relatedId?.trim() || ''
  if (item.screen === 'consult' && related) {
    return { page: 'consult', consultBookingId: related }
  }
  if (item.screen === 'bookings' && related && bookings.some((b) => b.id === related)) {
    return { page: 'consult', consultBookingId: related }
  }
  const page = resolveScreenForRole(item.screen, role)
  if (!page) return null
  return { page }
}

export function notificationKindLabel(kind: NotificationKind | string): string {
  if (kind === 'classCheck') return '수업 확인'
  if (kind === 'stockForecast') return '재고 예측'
  if (kind === 'productionPrep') return '생산 준비'
  if (kind === 'test') return '시험 알림'
  return '알림'
}

export function formatNotificationTime(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (!m) return iso
  return `${m[2]}.${m[3]} ${m[4]}:${m[5]}`
}

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  classCheck: { enabled: true, time: '22:00', roles: ['owner'] },
  stockForecast: { enabled: true, time: '08:00', days: 5, roles: ['owner', 'staff'] },
  productionPrep: { enabled: true, time: '08:00', daysBefore: 3, roles: ['owner'] },
}
