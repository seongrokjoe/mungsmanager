import { describe, expect, it } from 'vitest'
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  detectPushSupport,
  formatNotificationTime,
  notificationKindLabel,
  resolveNotificationTarget,
  resolveScreenForRole,
  suggestDeviceName,
  urlBase64ToUint8Array,
  validateNotificationSettings,
} from './notificationsMath'

describe('notificationsMath', () => {
  it('기기 이름을 User-Agent로 자동 제안한다', () => {
    expect(suggestDeviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe('iPhone')
    expect(suggestDeviceName('Mozilla/5.0 (Linux; Android 14; Pixel 8)')).toBe('Android')
    expect(suggestDeviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120')).toBe('PC')
  })

  it('HTTP 비보안 컨텍스트와 아이폰 브라우저 탭을 구분해 안내한다', () => {
    const httpRes = detectPushSupport({
      isSecureContext: false,
      hasServiceWorker: true,
      hasPushManager: true,
      hasNotification: true,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0)',
      isStandalone: false,
    })
    expect(httpRes.supported).toBe(false)
    expect(httpRes.reason).toContain('HTTP')

    const iosTab = detectPushSupport({
      isSecureContext: true,
      hasServiceWorker: true,
      hasPushManager: true,
      hasNotification: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
      isStandalone: false,
    })
    expect(iosTab.supported).toBe(false)
    expect(iosTab.isIos).toBe(true)
    expect(iosTab.reason).toContain('홈 화면에 추가')

    const iosPwa = detectPushSupport({
      isSecureContext: true,
      hasServiceWorker: true,
      hasPushManager: true,
      hasNotification: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
      isStandalone: true,
    })
    expect(iosPwa.supported).toBe(true)
  })

  it('VAPID base64url 공개키를 Uint8Array로 정확히 변환한다', () => {
    // "Hello!" in base64url is "SGVsbG8h"
    const bytes = urlBase64ToUint8Array('SGVsbG8h')
    expect(Array.from(bytes)).toEqual([72, 101, 108, 108, 111, 33])
  })

  it('알림 설정 시각·기간(1~14)·수신 역할(1개 이상)을 검증한다', () => {
    expect(validateNotificationSettings(DEFAULT_NOTIFICATION_SETTINGS)).toBeNull()
    expect(
      validateNotificationSettings({
        ...DEFAULT_NOTIFICATION_SETTINGS,
        classCheck: { ...DEFAULT_NOTIFICATION_SETTINGS.classCheck, time: '25:00' },
      }),
    ).not.toBeNull()
    expect(
      validateNotificationSettings({
        ...DEFAULT_NOTIFICATION_SETTINGS,
        stockForecast: { ...DEFAULT_NOTIFICATION_SETTINGS.stockForecast, days: 15 },
      }),
    ).not.toBeNull()
    expect(
      validateNotificationSettings({
        ...DEFAULT_NOTIFICATION_SETTINGS,
        productionPrep: { ...DEFAULT_NOTIFICATION_SETTINGS.productionPrep, daysBefore: 0 },
      }),
    ).not.toBeNull()
    expect(
      validateNotificationSettings({
        ...DEFAULT_NOTIFICATION_SETTINGS,
        classCheck: { ...DEFAULT_NOTIFICATION_SETTINGS.classCheck, roles: [] },
      }),
    ).not.toBeNull()
  })

  it('알림 항목 클릭 시 예약 ID는 수업 진행으로, 화면 키는 권한에 맞게 이동 대상을 결정한다', () => {
    const bookings = [{ id: 'class-1' }]
    expect(
      resolveNotificationTarget({ screen: 'bookings', relatedId: 'class-1' }, bookings, 'owner'),
    ).toEqual({ page: 'consult', consultBookingId: 'class-1' })
    expect(
      resolveNotificationTarget({ screen: 'bookings', relatedId: null }, bookings, 'owner'),
    ).toEqual({ page: 'bookings' })
    expect(
      resolveNotificationTarget({ screen: 'stock', relatedId: null }, bookings, 'staff'),
    ).toEqual({ page: 'stock' })
    expect(resolveScreenForRole('settlement', 'staff')).toBeNull()
    expect(resolveScreenForRole('settlement', 'owner')).toBe('settlement')
    expect(notificationKindLabel('productionPrep')).toBe('생산 준비')
    expect(formatNotificationTime('2026-12-19T08:00:00+09:00')).toBe('12.19 08:00')
  })
})
