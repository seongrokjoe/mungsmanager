import type { Recording, Session } from './types'

export const CHUNK_INTERVAL_MS = 10_000
export const MAX_RECORDING_BYTES = 500 * 1024 * 1024

export interface MicSupportResult {
  ok: boolean
  reason: string
}

export function checkMicrophoneSupport(): MicSupportResult {
  if (typeof window === 'undefined') {
    return { ok: false, reason: '브라우저 환경에서만 마이크 녹음을 사용할 수 있어요.' }
  }
  if (!window.isSecureContext) {
    return {
      ok: false,
      reason:
        '보안 연결(HTTPS 또는 localhost)에서만 마이크를 열 수 있어요. 아래 ‘녹음 파일 올리기’로 기기에서 녹음한 파일을 올려 주세요.',
    }
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    return {
      ok: false,
      reason:
        '이 브라우저에서는 마이크 녹음을 지원하지 않아요. 아래 ‘녹음 파일 올리기’를 이용해 주세요.',
    }
  }
  if (typeof MediaRecorder === 'undefined') {
    return {
      ok: false,
      reason:
        '이 브라우저에서는 오디오 녹음기(MediaRecorder)를 지원하지 않아요. 아래 ‘녹음 파일 올리기’를 이용해 주세요.',
    }
  }
  return { ok: true, reason: '' }
}

export function pickSupportedAudioMime(): { mimeType: string; contentType: string } {
  const candidates: Array<{ mimeType: string; contentType: string }> = [
    { mimeType: 'audio/webm;codecs=opus', contentType: 'audio/webm' },
    { mimeType: 'audio/webm', contentType: 'audio/webm' },
    { mimeType: 'audio/ogg;codecs=opus', contentType: 'audio/ogg' },
    { mimeType: 'audio/ogg', contentType: 'audio/ogg' },
    { mimeType: 'audio/mp4', contentType: 'audio/mp4' },
  ]
  if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
    for (const c of candidates) {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c
    }
  }
  return { mimeType: '', contentType: 'audio/webm' }
}

export function inferAudioContentType(file: File): string {
  const raw = (file.type || '').split(';')[0].trim().toLowerCase()
  if (
    raw === 'audio/webm' ||
    raw === 'audio/ogg' ||
    raw === 'audio/mp4' ||
    raw === 'audio/x-m4a' ||
    raw === 'audio/m4a' ||
    raw === 'audio/mpeg' ||
    raw === 'audio/mp3' ||
    raw === 'audio/wav' ||
    raw === 'audio/x-wav'
  ) {
    if (raw === 'audio/x-m4a' || raw === 'audio/m4a') return 'audio/mp4'
    if (raw === 'audio/mp3') return 'audio/mpeg'
    if (raw === 'audio/x-wav') return 'audio/wav'
    return raw
  }
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.webm')) return 'audio/webm'
  if (lower.endsWith('.ogg')) return 'audio/ogg'
  if (lower.endsWith('.m4a') || lower.endsWith('.mp4')) return 'audio/mp4'
  if (lower.endsWith('.mp3')) return 'audio/mpeg'
  if (lower.endsWith('.wav')) return 'audio/wav'
  return 'audio/webm'
}

export function describeMicError(err: unknown): string {
  const name = err instanceof DOMException || err instanceof Error ? err.name : ''
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return '마이크 권한이 거부되었어요. 브라우저 설정에서 마이크를 허용하거나 아래 ‘녹음 파일 올리기’를 이용해 주세요.'
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return '연결된 마이크를 찾지 못했어요. 기기 녹음 앱으로 녹음한 뒤 ‘녹음 파일 올리기’로 올려 주세요.'
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return '다른 앱이 마이크를 사용 중이에요. 잠시 후 다시 시도하거나 ‘녹음 파일 올리기’를 이용해 주세요.'
  }
  return '마이크를 시작하지 못했어요. 권한을 확인하거나 아래 ‘녹음 파일 올리기’를 이용해 주세요.'
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '00:00'
  }
  const total = Math.floor(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => null)
  return data?.message ?? fallback
}

export async function listRecordings(bookingId: string, signal?: AbortSignal): Promise<Recording[]> {
  const res = await fetch(`/api/recordings?bookingId=${encodeURIComponent(bookingId)}`, {
    cache: 'no-store',
    signal,
  })
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, '녹음 목록을 불러오지 못했어요.'))
  }
  const data = await res.json().catch(() => [])
  return Array.isArray(data) ? (data as Recording[]) : []
}

export async function createRecordingSession(
  bookingId: string,
  contentType: string,
  role: Session['role'],
): Promise<string> {
  const res = await fetch('/api/recordings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Mungs-Role': role,
    },
    body: JSON.stringify({ bookingId, contentType }),
    cache: 'no-store',
  })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data?.id) {
    throw new Error(data?.message ?? '녹음 세션을 시작하지 못했어요.')
  }
  return String(data.id)
}

export async function uploadRecordingChunk(
  recordingId: string,
  seq: number,
  blob: Blob,
  contentType: string,
  role: Session['role'],
): Promise<void> {
  const res = await fetch(
    `/api/recordings/${encodeURIComponent(recordingId)}/chunk?seq=${seq}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': contentType,
        'X-Mungs-Role': role,
      },
      body: blob,
      cache: 'no-store',
    },
  )
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, `녹음 조각(#${seq}) 전송에 실패했어요.`))
  }
}

export async function finishRecordingSession(
  recordingId: string,
  durationSeconds: number,
  role: Session['role'],
): Promise<void> {
  const res = await fetch(`/api/recordings/${encodeURIComponent(recordingId)}/finish`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Mungs-Role': role,
    },
    body: JSON.stringify({ durationSeconds: Math.max(0, Math.round(durationSeconds)) }),
    cache: 'no-store',
  })
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, '녹음 종료 저장에 실패했어요.'))
  }
}

export async function uploadRecordingFile(
  bookingId: string,
  file: File,
  role: Session['role'],
): Promise<Recording> {
  if (file.size > MAX_RECORDING_BYTES) {
    throw new Error('녹음 파일은 최대 500MB까지 올릴 수 있어요.')
  }
  const contentType = inferAudioContentType(file)
  const res = await fetch(`/api/recordings/upload?bookingId=${encodeURIComponent(bookingId)}`, {
    method: 'POST',
    headers: {
      'Content-Type': contentType,
      'X-Mungs-Role': role,
    },
    body: file,
    cache: 'no-store',
  })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) {
    throw new Error(data?.message ?? '녹음 파일을 올리지 못했어요.')
  }
  return data as Recording
}

export async function deleteRecordingFile(
  recordingId: string,
  revision: number,
  role: Session['role'],
): Promise<void> {
  const requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
  const res = await fetch(`/api/recordings/${encodeURIComponent(recordingId)}/delete`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Mungs-Role': role,
    },
    body: JSON.stringify({ revision, requestId }),
    cache: 'no-store',
  })
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, '녹음 파일을 삭제하지 못했어요.'))
  }
}

export interface ChunkQueueStatus {
  pending: number
  uploaded: number
  lastError: string
}

/**
 * 10초 단위 녹음 조각을 seq 순서대로 전송하며, 실패 시 큐를 유지하고 재시도한다.
 */
export class SequentialChunkUploader {
  private readonly recordingId: string
  private readonly contentType: string
  private readonly role: Session['role']
  private readonly onStatus: (status: ChunkQueueStatus) => void
  private readonly queue: Array<{ seq: number; blob: Blob }> = []
  private nextSeq = 0
  private uploaded = 0
  private lastError = ''
  private draining = false
  private drainPromise: Promise<void> | null = null

  constructor(
    recordingId: string,
    contentType: string,
    role: Session['role'],
    onStatus: (status: ChunkQueueStatus) => void,
  ) {
    this.recordingId = recordingId
    this.contentType = contentType
    this.role = role
    this.onStatus = onStatus
  }

  enqueue(blob: Blob) {
    if (!blob || blob.size === 0) return
    this.queue.push({ seq: this.nextSeq++, blob })
    this.emit()
    void this.drain()
  }

  private emit() {
    this.onStatus({
      pending: this.queue.length,
      uploaded: this.uploaded,
      lastError: this.lastError,
    })
  }

  async drain(maxRetriesPerChunk = 3): Promise<boolean> {
    if (this.draining && this.drainPromise) {
      await this.drainPromise
      return this.queue.length === 0
    }
    this.draining = true
    const run = async () => {
      while (this.queue.length > 0) {
        const head = this.queue[0]
        let ok = false
        for (let attempt = 1; attempt <= maxRetriesPerChunk; attempt++) {
          try {
            await uploadRecordingChunk(
              this.recordingId,
              head.seq,
              head.blob,
              this.contentType,
              this.role,
            )
            ok = true
            break
          } catch (err) {
            this.lastError =
              err instanceof Error ? err.message : '녹음 조각 전송에 실패했어요.'
            this.emit()
            if (attempt < maxRetriesPerChunk) {
              await new Promise((r) => setTimeout(r, 800 * attempt))
            }
          }
        }
        if (ok) {
          this.queue.shift()
          this.uploaded++
          this.lastError = ''
          this.emit()
        } else {
          // 실패한 조각을 큐 맨 앞에 유지해 다음 재시도에서 순서가 깨지지 않게 한다.
          break
        }
      }
    }
    this.drainPromise = run().finally(() => {
      this.draining = false
      this.drainPromise = null
    })
    await this.drainPromise
    return this.queue.length === 0
  }

  get pendingCount(): number {
    return this.queue.length
  }
}
