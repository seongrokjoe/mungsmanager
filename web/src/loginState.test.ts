import { describe, expect, it } from 'vitest'
import {
  fetchAppMode,
  formatLoginError,
  resolveAppMode,
  validatePinInput,
} from './loginState'

describe('resolveAppMode', () => {
  it('returns production only when mode is explicitly production', () => {
    expect(resolveAppMode({ connected: true, provider: 'postgresql', version: '1.0', mode: 'production' })).toBe('production')
    expect(resolveAppMode({ connected: true, provider: 'sqlite', version: '1.0', mode: 'trial' })).toBe('trial')
    expect(resolveAppMode({ connected: true })).toBe('trial')
    expect(resolveAppMode(null)).toBe('trial')
    expect(resolveAppMode(undefined)).toBe('trial')
  })
})

describe('fetchAppMode', () => {
  it('returns production when /api/health returns 200 with mode=production', async () => {
    const mockFetch = (async () =>
      new Response(JSON.stringify({ connected: true, provider: 'postgresql', version: '1.0', mode: 'production' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch
    await expect(fetchAppMode(mockFetch)).resolves.toBe('production')
  })

  it('reads mode from a 503 body so a degraded production server is not mistaken for trial', async () => {
    const degraded = (async () =>
      new Response(JSON.stringify({ connected: false, provider: 'postgresql', version: '1.0', mode: 'production' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch
    await expect(fetchAppMode(degraded)).resolves.toBe('production')
  })

  it('treats only 404 (server without health) as trial', async () => {
    const notFound = (async () => new Response('Not Found', { status: 404 })) as typeof fetch
    await expect(fetchAppMode(notFound)).resolves.toBe('trial')
  })

  it('returns unreachable on 500 without mode, invalid JSON, or network failure', async () => {
    const serverErr = (async () => new Response('Error', { status: 500 })) as typeof fetch
    const badJson = (async () => new Response('not-json', { status: 200 })) as typeof fetch
    const networkErr = (async () => {
      throw new TypeError('Failed to fetch')
    }) as typeof fetch

    await expect(fetchAppMode(serverErr)).resolves.toBe('unreachable')
    await expect(fetchAppMode(badJson)).resolves.toBe('unreachable')
    await expect(fetchAppMode(networkErr)).resolves.toBe('unreachable')
  })
})

describe('formatLoginError', () => {
  it('maps 401, 429, other HTTP statuses, and network errors', () => {
    expect(formatLoginError(401, 'unauthorized')).toBe('계정과 PIN을 확인해 주세요.')
    expect(formatLoginError(429, '로그인 시도가 많습니다. 1분 후 다시 시도해 주세요.')).toBe(
      '로그인 시도가 많습니다. 1분 후 다시 시도해 주세요.',
    )
    expect(formatLoginError(429, '')).toBe('로그인 시도가 많습니다. 잠시 후 다시 시도해 주세요.')
    expect(formatLoginError(500, '서버 점검 중')).toBe('서버 점검 중')
    expect(formatLoginError(null)).toBe('서버에 연결할 수 없어요. 네트워크를 확인해 주세요.')
  })
})

describe('validatePinInput', () => {
  it('rejects empty or whitespace-only PIN and accepts non-empty PIN', () => {
    expect(validatePinInput('')).toBe('PIN을 입력해 주세요.')
    expect(validatePinInput('   ')).toBe('PIN을 입력해 주세요.')
    expect(validatePinInput('987654')).toBeNull()
  })
})
