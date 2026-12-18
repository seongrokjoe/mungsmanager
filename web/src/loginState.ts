export type AppMode = 'trial' | 'production'

export interface HealthInfo {
  connected?: boolean
  provider?: string
  version?: string
  mode?: string
}

/**
 * GET /api/health 응답에서 실행 모드를 결정한다.
 * 엔드포인트가 없거나 실패하거나 mode가 'production'이 아니면 안전하게 'trial'로 폴백한다.
 */
export function resolveAppMode(health: HealthInfo | null | undefined): AppMode {
  return health?.mode === 'production' ? 'production' : 'trial'
}

export async function fetchAppMode(fetchImpl: typeof fetch = fetch): Promise<AppMode> {
  try {
    const response = await fetchImpl('/api/health', {
      method: 'GET',
      cache: 'no-store',
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
        ? AbortSignal.timeout(5000)
        : undefined,
    })
    if (!response.ok) return 'trial'
    const data = (await response.json().catch(() => null)) as HealthInfo | null
    return resolveAppMode(data)
  } catch {
    return 'trial'
  }
}

export function formatLoginError(status: number | null, serverMessage?: string | null): string {
  if (status === 401) return '계정과 PIN을 확인해 주세요.'
  if (status === 429) {
    return serverMessage?.trim() || '로그인 시도가 많습니다. 잠시 후 다시 시도해 주세요.'
  }
  if (status !== null) {
    return serverMessage?.trim() || '요청을 처리하지 못했어요. 입력이나 서버 상태를 확인해 주세요.'
  }
  return '서버에 연결할 수 없어요. 네트워크를 확인해 주세요.'
}

export function validatePinInput(pin: string): string | null {
  if (!pin.trim()) return 'PIN을 입력해 주세요.'
  return null
}
