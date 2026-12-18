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

/**
 * 'unreachable'은 서버 응답이 없거나 모드를 알 수 없는 상태다. 운영 서버를 체험으로 오인해
 * 체험 PIN으로 로그인 실패(잠금)를 일으키지 않도록 화면은 재시도를 안내한다.
 * 서버는 DB 장애(503)에도 본문에 mode를 담으므로 상태 코드와 관계없이 mode를 먼저 읽는다.
 * health가 없는 구버전 서버(404)만 체험으로 본다.
 */
export async function fetchAppMode(fetchImpl: typeof fetch = fetch): Promise<AppMode | 'unreachable'> {
  try {
    const response = await fetchImpl('/api/health', {
      method: 'GET',
      cache: 'no-store',
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
        ? AbortSignal.timeout(5000)
        : undefined,
    })
    const data = (await response.json().catch(() => null)) as HealthInfo | null
    if (data?.mode === 'production' || data?.mode === 'trial') return data.mode
    if (response.status === 404) return 'trial'
    return 'unreachable'
  } catch {
    return 'unreachable'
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
