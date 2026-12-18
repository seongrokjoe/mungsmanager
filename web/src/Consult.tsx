import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  Check,
  ClipboardList,
  Dog as DogIcon,
  History,
  Maximize2,
  Mic,
  Minimize2,
  Minus,
  NotebookPen,
  Plus,
  RotateCcw,
  Save,
  Scale,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Utensils,
} from 'lucide-react'
import { grams, shortDate, won } from './ui'
import type { Recording } from './types'
import {
  CHUNK_INTERVAL_MS,
  SequentialChunkUploader,
  checkMicrophoneSupport,
  createRecordingSession,
  deleteRecordingFile,
  describeMicError,
  finishRecordingSession,
  formatBytes,
  formatDuration,
  listRecordings,
  pickSupportedAudioMime,
  uploadRecordingFile,
  type ChunkQueueStatus,
} from './recording'
import {
  MAX_NOTE_LENGTH,
  QUICK_SCALES,
  SCALE_MAX,
  SCALE_MIN,
  SCALE_STEP,
  WEIGHT_MAX,
  WEIGHT_MIN,
  WEIGHT_STEP,
  calcMenuIngredients,
  calcTotalIngredients,
  calcWeightDelta,
  findFixedRecipe,
  formatSignedGrams,
  formatSignedWon,
  getKstTimeHHmm,
  isValidScale,
  isValidWeight,
  pickDefaultBookingId,
  roundWeight,
  suggestScale,
} from './consultMath'
import type { ConsultProps, ConsultWorkshop } from './consultTypes'
import { getNonAllergyAvoids } from './dogProfileMath'
import { NutritionSummary } from './Nutrition'
import './consult.css'

const numFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 4 })
const statusLabel: Record<string, string> = {
  planned: '예정',
  completed: '완료',
  cancelled: '취소',
}
const weightSourceLabel: Record<string, string> = {
  consultation: '상담',
  profile: '프로필',
}

const draftKey = (bookingId: string) => `mungs:consult-note:${bookingId}`

function readDraft(bookingId: string): string | null {
  try {
    return window.localStorage.getItem(draftKey(bookingId))
  } catch {
    return null
  }
}

function writeDraft(bookingId: string, value: string) {
  try {
    window.localStorage.setItem(draftKey(bookingId), value)
  } catch {
    // 저장 공간 제한 환경에서는 메모리 상태만 유지한다.
  }
}

function clearDraft(bookingId: string) {
  try {
    window.localStorage.removeItem(draftKey(bookingId))
  } catch {
    // 무시
  }
}

function formatUpdatedAt(iso: string): string {
  if (!iso) return ''
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (!match) return iso
  return `${Number(match[2])}월 ${Number(match[3])}일 ${match[4]}:${match[5]}`
}

function ConsultRecordingBox({
  bookingId,
  revision,
  disabled,
  role,
  toast,
  onRecordingActiveChange,
}: {
  bookingId: string
  revision: number
  disabled: boolean
  role: ConsultProps['session']['role']
  toast: ConsultProps['toast']
  onRecordingActiveChange: (active: boolean) => void
}) {
  const canDelete = role !== 'staff'
  const [recordings, setRecordings] = useState<Recording[]>([])
  const [listLoading, setListLoading] = useState(false)
  const [listError, setListError] = useState('')
  const [isRecording, setIsRecording] = useState(false)
  const [starting, setStarting] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [uploadingFile, setUploadingFile] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [micError, setMicError] = useState('')
  const [queueStatus, setQueueStatus] = useState<ChunkQueueStatus>({
    pending: 0,
    uploaded: 0,
    lastError: '',
  })
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const uploaderRef = useRef<SequentialChunkUploader | null>(null)
  const activeIdRef = useRef<string | null>(null)
  const startedAtRef = useRef<number>(0)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const micSupport = useMemo(() => checkMicrophoneSupport(), [])

  async function refreshList(signal?: AbortSignal) {
    setListLoading(true)
    setListError('')
    try {
      const items = await listRecordings(bookingId, signal)
      setRecordings(items)
    } catch (err) {
      if (signal?.aborted) return
      setRecordings([])
      setListError(
        err instanceof Error
          ? err.message
          : '녹음 목록을 불러오지 못했어요. 서버 업데이트 후 사용할 수 있어요.',
      )
    } finally {
      if (!signal?.aborted) setListLoading(false)
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    setConfirmDeleteId(null)
    void refreshList(controller.signal)
    return () => controller.abort()
  }, [bookingId])

  useEffect(() => {
    onRecordingActiveChange(isRecording)
  }, [isRecording, onRecordingActiveChange])

  useEffect(() => {
    if (!isRecording) return
    const timer = window.setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - startedAtRef.current) / 1000)))
    }, 1000)
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [isRecording])

  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop()
        } catch {
          // ignore
        }
      }
      streamRef.current?.getTracks().forEach((t) => t.stop())
      onRecordingActiveChange(false)
    }
  }, [onRecordingActiveChange])

  async function startRecording() {
    if (disabled || isRecording || starting) return
    setMicError('')
    if (!micSupport.ok) {
      setMicError(micSupport.reason)
      return
    }
    setStarting(true)
    let stream: MediaStream | null = null
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (err) {
      setMicError(describeMicError(err))
      setStarting(false)
      return
    }

    try {
      const { mimeType, contentType } = pickSupportedAudioMime()
      const recId = await createRecordingSession(bookingId, contentType, role)
      const uploader = new SequentialChunkUploader(recId, contentType, role, setQueueStatus)
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream)

      streamRef.current = stream
      recorderRef.current = recorder
      uploaderRef.current = uploader
      activeIdRef.current = recId
      startedAtRef.current = Date.now()
      setElapsedSec(0)
      setQueueStatus({ pending: 0, uploaded: 0, lastError: '' })

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          uploader.enqueue(ev.data)
        }
      }

      recorder.start(CHUNK_INTERVAL_MS)
      setIsRecording(true)
    } catch (err) {
      stream.getTracks().forEach((t) => t.stop())
      setMicError(
        err instanceof Error
          ? err.message
          : '녹음 세션을 시작하지 못했어요. 아래 ‘녹음 파일 올리기’를 이용해 주세요.',
      )
    } finally {
      setStarting(false)
    }
  }

  async function stopRecording() {
    if (!isRecording || stopping) return
    setStopping(true)
    const recorder = recorderRef.current
    const stream = streamRef.current
    const uploader = uploaderRef.current
    const recId = activeIdRef.current
    const duration = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000))

    try {
      if (recorder && recorder.state !== 'inactive') {
        await new Promise<void>((resolve) => {
          const done = () => resolve()
          recorder.addEventListener('stop', done, { once: true })
          recorder.stop()
        })
      }
      stream?.getTracks().forEach((t) => t.stop())
      setIsRecording(false)

      if (uploader && recId) {
        const allSent = await uploader.drain(3)
        if (!allSent) {
          setMicError(
            '일부 녹음 조각 전송에 실패했어요. 네트워크 확인 후 ‘미전송 조각 재시도’를 눌러 주세요.',
          )
          return
        }
        await finishRecordingSession(recId, duration, role)
        activeIdRef.current = null
        uploaderRef.current = null
        toast('상담 녹음을 저장했어요.')
        await refreshList()
      }
    } catch (err) {
      setMicError(err instanceof Error ? err.message : '녹음 저장을 완료하지 못했어요.')
    } finally {
      setStopping(false)
    }
  }

  async function retryPendingChunks() {
    const uploader = uploaderRef.current
    const recId = activeIdRef.current
    if (!uploader || !recId) return
    setStopping(true)
    setMicError('')
    try {
      const ok = await uploader.drain(3)
      if (!ok) {
        setMicError('녹음 조각 재전송에 실패했어요. 잠시 후 다시 시도해 주세요.')
        return
      }
      if (!isRecording) {
        const duration = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000))
        await finishRecordingSession(recId, duration, role)
        activeIdRef.current = null
        uploaderRef.current = null
        toast('미전송 녹음을 모두 저장했어요.')
        await refreshList()
      }
    } catch (err) {
      setMicError(err instanceof Error ? err.message : '재전송에 실패했어요.')
    } finally {
      setStopping(false)
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploadingFile(true)
    setMicError('')
    try {
      await uploadRecordingFile(bookingId, file, role)
      toast('녹음 파일을 올렸어요.')
      await refreshList()
    } catch (err) {
      setMicError(err instanceof Error ? err.message : '녹음 파일을 올리지 못했어요.')
    } finally {
      setUploadingFile(false)
    }
  }

  async function deleteRecording(id: string) {
    setMicError('')
    try {
      await deleteRecordingFile(id, revision, role)
      setConfirmDeleteId(null)
      toast('녹음 파일을 삭제했어요.')
      await refreshList()
    } catch (err) {
      setMicError(err instanceof Error ? err.message : '녹음 파일을 삭제하지 못했어요.')
    }
  }

  const hasPendingAfterStop = !isRecording && queueStatus.pending > 0 && activeIdRef.current !== null

  return (
    <div className={`consult-rec-box${isRecording ? ' is-recording' : ''}`}>
      <div className="consult-rec-top">
        <span className={`consult-rec-status${isRecording ? ' live' : ''}`}>
          {isRecording ? (
            <>
              <span className="consult-rec-dot" aria-hidden="true" />
              녹음 중 · {formatDuration(elapsedSec)}
            </>
          ) : (
            <>
              <Mic size={16} />
              상담 녹음
            </>
          )}
        </span>
        {(isRecording || queueStatus.pending > 0) && (
          <span className="small muted num">
            전송 완료 {queueStatus.uploaded}조각
            {queueStatus.pending > 0 ? ` · 대기 ${queueStatus.pending}조각` : ''}
          </span>
        )}
      </div>

      <p className="consult-rec-consent">
        녹음 전 보호자 동의를 받아 주세요. 녹음 중에는 10초마다 조각을 자동 저장하며 페이지를 떠나면 경고가 표시돼요.
      </p>

      <div className="consult-rec-controls">
        {!isRecording ? (
          <button
            type="button"
            className="btn small"
            disabled={disabled || starting || stopping || uploadingFile}
            onClick={() => void startRecording()}
          >
            <Mic size={16} />
            {starting ? '마이크 연결 중…' : '마이크 켜기'}
          </button>
        ) : (
          <button
            type="button"
            className="btn small danger"
            disabled={stopping}
            onClick={() => void stopRecording()}
          >
            <Square size={15} />
            {stopping ? '저장 중…' : '녹음 중지'}
          </button>
        )}

        <button
          type="button"
          className="btn small"
          disabled={disabled || isRecording || uploadingFile}
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload size={15} />
          {uploadingFile ? '파일 올리는 중…' : '녹음 파일 올리기'}
        </button>

        {hasPendingAfterStop && (
          <button
            type="button"
            className="btn small primary"
            disabled={stopping}
            onClick={() => void retryPendingChunks()}
          >
            미전송 조각 재시도 ({queueStatus.pending})
          </button>
        )}

        <input
          ref={fileInputRef}
          type="file"
          className="consult-rec-file-input"
          aria-label="녹음 파일 선택"
          accept="audio/webm,audio/ogg,audio/mp4,audio/mpeg,audio/wav,.webm,.ogg,.m4a,.mp4,.mp3,.wav"
          onChange={(e) => void handleFileSelect(e)}
        />
      </div>

      {!micSupport.ok && !micError && (
        <p className="small muted">{micSupport.reason}</p>
      )}

      {(micError || queueStatus.lastError) && (
        <div className="consult-alert" role="alert">
          <AlertTriangle size={17} />
          <div>{micError || queueStatus.lastError}</div>
        </div>
      )}

      {listLoading ? (
        <p className="small muted">녹음 목록을 불러오는 중…</p>
      ) : listError ? (
        <p className="small muted">{listError}</p>
      ) : recordings.length > 0 ? (
        <div className="consult-rec-list" aria-label="저장된 상담 녹음 목록">
          {recordings.map((rec) => (
            <div key={rec.id} className="consult-rec-item">
              <div className="consult-rec-item-head num">
                <span>
                  <strong>{formatUpdatedAt(rec.createdAt)}</strong> ·{' '}
                  {formatDuration(rec.durationSeconds)} · {formatBytes(rec.bytes)} · {rec.actor}
                </span>
                <div className="row" style={{ gap: '6px' }}>
                  <span className="consult-status-pill">
                    {rec.status === 'done' ? '저장됨' : '녹음 중'}
                  </span>
                  {canDelete &&
                    (confirmDeleteId === rec.id ? (
                      <>
                        <button
                          type="button"
                          className="btn small danger"
                          onClick={() => void deleteRecording(rec.id)}
                        >
                          삭제 확인
                        </button>
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          취소
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="녹음 삭제"
                        onClick={() => setConfirmDeleteId(rec.id)}
                      >
                        <Trash2 size={16} />
                      </button>
                    ))}
                </div>
              </div>
              <audio
                controls
                preload="metadata"
                src={`/api/recordings/${encodeURIComponent(rec.id)}/file`}
              />
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export default function Consult(props: ConsultProps) {
  const { state, session, mutate, busy, go, toast, bookingId: propBookingId } = props
  const workshop = state.workshop as ConsultWorkshop
  const { today } = state

  const [selectedId, setSelectedId] = useState<string>(() =>
    pickDefaultBookingId(workshop.bookings, today, getKstTimeHHmm(), propBookingId),
  )

  useEffect(() => {
    if (propBookingId && workshop.bookings.some((b) => b.id === propBookingId)) {
      setSelectedId(propBookingId)
    }
  }, [propBookingId, workshop.bookings])

  const todayPlanned = useMemo(
    () =>
      workshop.bookings
        .filter((b) => b.date === today && b.status === 'planned')
        .sort((a, b) => a.time.localeCompare(b.time)),
    [workshop.bookings, today],
  )

  const otherPlanned = useMemo(
    () =>
      workshop.bookings
        .filter((b) => b.date !== today && b.status === 'planned')
        .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)),
    [workshop.bookings, today],
  )

  const booking = useMemo(
    () => workshop.bookings.find((b) => b.id === selectedId),
    [workshop.bookings, selectedId],
  )

  const dog = useMemo(
    () => (booking ? workshop.dogs.find((d) => d.id === booking.dogId) : undefined),
    [workshop.dogs, booking],
  )

  const serverConsult = useMemo(
    () => (booking ? workshop.consultations?.find((c) => c.bookingId === booking.id) : undefined),
    [workshop.consultations, booking],
  )

  // 예약 전환 시 기준 체중, 체중 입력, 노트를 초기화한다.
  const [openedWeight, setOpenedWeight] = useState<number>(dog?.weight ?? 0)
  const [weightInput, setWeightInput] = useState<string>(dog ? String(dog.weight) : '')
  const [scales, setScales] = useState<number[]>([])
  const [scaleInputs, setScaleInputs] = useState<string[]>([])
  const [notes, setNotes] = useState<string>('')
  const [restoredDraft, setRestoredDraft] = useState<boolean>(false)
  const [scaleError, setScaleError] = useState<string>('')
  const [consultError, setConsultError] = useState<string>('')
  const [summaryError, setSummaryError] = useState<string>('')
  const [pendingSummarize, setPendingSummarize] = useState<{
    bookingId: string
    afterRevision: number
  } | null>(null)
  const [wideMode, setWideMode] = useState(false)
  const [recordingActive, setRecordingActive] = useState(false)

  useEffect(() => {
    document.body.classList.toggle('consult-wide', wideMode)
    return () => {
      document.body.classList.remove('consult-wide')
    }
  }, [wideMode])

  const activeBookingId = booking?.id ?? ''
  const menusSignature = booking
    ? booking.menus.map((m) => `${m.recipeId}@${m.version}:${m.scale}`).join('|')
    : ''

  useEffect(() => {
    if (!booking || !dog) {
      setOpenedWeight(0)
      setWeightInput('')
      setNotes('')
      setRestoredDraft(false)
      setScaleError('')
      setConsultError('')
      setSummaryError('')
      setPendingSummarize(null)
      return
    }
    const base = dog.weight
    setOpenedWeight(base)
    const initialWeight = serverConsult?.weight ?? base
    setWeightInput(String(initialWeight))

    const saved = serverConsult?.notes ?? ''
    const draft = readDraft(booking.id)
    if (draft !== null && draft !== saved) {
      setNotes(draft)
      setRestoredDraft(true)
    } else {
      setNotes(saved)
      setRestoredDraft(false)
    }
    setScaleError('')
    setConsultError('')
    setSummaryError('')
    setPendingSummarize(null)
    // 예약이 바뀔 때만 초기화한다(같은 예약에서 배수 저장 시 작성 중인 노트를 보존).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBookingId])

  useEffect(() => {
    if (!booking) {
      setScales([])
      setScaleInputs([])
      return
    }
    setScales(booking.menus.map((m) => m.scale))
    setScaleInputs(booking.menus.map((m) => String(m.scale)))
    setScaleError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBookingId, menusSignature])

  // 서버에서 상담 노트가 새로 로드되었고(초기 동기화 등) 로컬 임시본이 없을 때 반영한다.
  useEffect(() => {
    if (!booking || !serverConsult) return
    const draft = readDraft(booking.id)
    if (draft === null) {
      setNotes(serverConsult.notes)
      setRestoredDraft(false)
    }
  }, [booking?.id, serverConsult?.updatedAt])

  // 노트 저장 후 최신 revision으로 자동 요약 실행
  useEffect(() => {
    if (!pendingSummarize || busy || !booking) return
    if (pendingSummarize.bookingId !== booking.id) return
    if (state.revision <= pendingSummarize.afterRevision) return
    const targetId = pendingSummarize.bookingId
    setPendingSummarize(null)
    void runSummarize(targetId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSummarize, busy, state.revision, booking?.id])

  const parsedWeight = useMemo(() => {
    const trimmed = weightInput.trim()
    if (!trimmed) return null
    const value = Number(trimmed)
    return Number.isFinite(value) ? value : Number.NaN
  }, [weightInput])

  const weightIsValid = parsedWeight === null || isValidWeight(parsedWeight)
  const changeBaseWeight = serverConsult?.previousWeight ?? openedWeight
  const effectiveWeight =
    parsedWeight !== null && isValidWeight(parsedWeight) ? parsedWeight : openedWeight

  const weightDelta = useMemo(
    () => calcWeightDelta(changeBaseWeight, effectiveWeight),
    [changeBaseWeight, effectiveWeight],
  )

  const suggestedScales = useMemo(() => {
    if (!booking || parsedWeight === null || !isValidWeight(parsedWeight)) {
      return [] as (number | null)[]
    }
    return booking.menus.map((m) => suggestScale(m.scale, openedWeight, parsedWeight))
  }, [booking, openedWeight, parsedWeight])

  const hasScaleChange = useMemo(() => {
    if (!booking) return false
    return booking.menus.some((m, i) => Math.abs((scales[i] ?? m.scale) - m.scale) > 0.0001)
  }, [booking, scales])

  const allScalesValid = useMemo(() => {
    if (!booking) return false
    return scaleInputs.every((raw) => {
      const trimmed = raw.trim()
      if (!trimmed) return false
      return isValidScale(Number(trimmed))
    })
  }, [booking, scaleInputs])

  const menuCalcs = useMemo(() => {
    if (!booking || !dog) return []
    return calcMenuIngredients(
      booking.menus,
      scales,
      workshop.recipes,
      workshop.ingredients,
      dog.avoid,
    )
  }, [booking, dog, scales, workshop.recipes, workshop.ingredients])

  const totalCalc = useMemo(() => {
    if (!dog) return null
    return calcTotalIngredients(menuCalcs, workshop.ingredients, dog.avoid)
  }, [menuCalcs, workshop.ingredients, dog])

  const allergyIngredients = useMemo(() => {
    if (!dog?.allergies?.length) return []
    return dog.allergies.map((id) => workshop.ingredients.find((i) => i.id === id)?.name ?? id)
  }, [dog, workshop.ingredients])

  const avoidIngredients = useMemo(() => {
    if (!dog) return []
    const nonAllergy = getNonAllergyAvoids(dog.avoid, dog.allergies)
    return nonAllergy.map((id) => workshop.ingredients.find((i) => i.id === id)?.name ?? id)
  }, [dog, workshop.ingredients])

  const pastClasses = useMemo(() => {
    if (!dog || !booking) return []
    return workshop.bookings
      .filter((b) => b.dogId === dog.id && b.status === 'completed' && b.id !== booking.id)
      .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
      .slice(0, 5)
  }, [workshop.bookings, dog, booking])

  const weightHistory = useMemo(() => {
    if (!dog || !workshop.weightLogs?.length) return []
    return workshop.weightLogs
      .map((log, idx) => ({ log, idx }))
      .filter(({ log }) => log.dogId === dog.id)
      .sort((a, b) => b.log.date.localeCompare(a.log.date) || b.idx - a.idx)
      .slice(0, 5)
      .map(({ log }) => log)
  }, [workshop.weightLogs, dog])

  const savedNotes = serverConsult?.notes ?? ''
  const savedWeight = serverConsult?.weight ?? dog?.weight ?? null
  const notesDirty = notes !== savedNotes
  const weightDirty =
    parsedWeight !== null &&
    isValidWeight(parsedWeight) &&
    (savedWeight === null || Math.abs(parsedWeight - savedWeight) > 0.001)
  const hasUnsavedConsult = notesDirty || weightDirty

  const showCost = session.role !== 'staff' && Boolean(totalCalc?.hasPrice)
  const isCancelled = booking?.status === 'cancelled'
  const isCompleted = booking?.status === 'completed'
  const isPlanned = booking?.status === 'planned'

  const optionLabel = (b: (typeof workshop.bookings)[number]) => {
    const d = workshop.dogs.find((x) => x.id === b.dogId)
    const dayTag = b.date === today ? '오늘' : b.date.slice(5).replace('-', '.')
    const statusTag = b.status !== 'planned' ? ` [${statusLabel[b.status] ?? b.status}]` : ''
    return `${dayTag} ${b.time} · ${d?.name ?? b.dogId} (${d?.owner ?? ''}님)${statusTag}`
  }

  function handleNotesChange(value: string) {
    setNotes(value)
    setConsultError('')
    setSummaryError('')
    if (!booking) return
    if (value === savedNotes) {
      clearDraft(booking.id)
      setRestoredDraft(false)
    } else {
      writeDraft(booking.id, value)
    }
  }

  function stepWeight(delta: number) {
    const current = parsedWeight !== null && Number.isFinite(parsedWeight) ? parsedWeight : openedWeight
    const next = roundWeight(current + delta)
    setWeightInput(String(next))
    setConsultError('')
  }

  function updateScale(index: number, nextValue: number, raw?: string) {
    setScaleError('')
    setScales((prev) => prev.map((v, i) => (i === index ? nextValue : v)))
    setScaleInputs((prev) => prev.map((v, i) => (i === index ? (raw ?? String(nextValue)) : v)))
  }

  function handleScaleInputChange(index: number, raw: string) {
    setScaleError('')
    setScaleInputs((prev) => prev.map((v, i) => (i === index ? raw : v)))
    const num = Number(raw)
    if (raw.trim() !== '' && isValidScale(num)) {
      setScales((prev) => prev.map((v, i) => (i === index ? num : v)))
    }
  }

  function applyAllSuggestions() {
    if (!booking) return
    const nextScales = booking.menus.map((m, i) => suggestedScales[i] ?? scales[i] ?? m.scale)
    setScales(nextScales)
    setScaleInputs(nextScales.map((s) => String(s)))
    setScaleError('')
  }

  function resetScales() {
    if (!booking) return
    setScales(booking.menus.map((m) => m.scale))
    setScaleInputs(booking.menus.map((m) => String(m.scale)))
    setScaleError('')
  }

  async function saveScales() {
    if (!booking || !isPlanned) return
    if (!allScalesValid) {
      setScaleError(`배수는 ${SCALE_MIN}~${SCALE_MAX} 사이로 입력해 주세요.`)
      return
    }
    setScaleError('')
    const updatedBooking = {
      id: booking.id,
      date: booking.date,
      time: booking.time,
      dogId: booking.dogId,
      staff: booking.staff,
      note: booking.note,
      status: booking.status,
      menus: booking.menus.map((m, i) => ({
        recipeId: m.recipeId,
        version: m.version,
        scale: scales[i] ?? m.scale,
      })),
    }
    const ok = await mutate('/api/bookings', { booking: updatedBooking }, '예약 배수를 저장했어요.')
    if (!ok) {
      setScaleError('예약 배수를 저장하지 못했어요. 입력값이나 서버 상태를 확인해 주세요.')
    }
  }

  async function saveConsultation(successMessage = '상담 노트를 저장했어요.'): Promise<boolean> {
    if (!booking || isCancelled) return false
    if (!weightIsValid) {
      setConsultError(`체중은 ${WEIGHT_MIN}~${WEIGHT_MAX}kg 사이로 입력해 주세요.`)
      return false
    }
    if (notes.length > MAX_NOTE_LENGTH) {
      setConsultError(`상담 노트는 최대 ${MAX_NOTE_LENGTH.toLocaleString('ko-KR')}자까지 입력할 수 있어요.`)
      return false
    }
    setConsultError('')
    const weightToSend = parsedWeight !== null && isValidWeight(parsedWeight) ? parsedWeight : null
    const ok = await mutate(
      '/api/consultations',
      {
        consultation: {
          bookingId: booking.id,
          notes,
          weight: weightToSend,
        },
      },
      successMessage,
    )
    if (ok) {
      clearDraft(booking.id)
      setRestoredDraft(false)
      return true
    }
    setConsultError('상담 노트를 저장하지 못했어요. 상담 서버 연결 또는 입력값을 확인해 주세요.')
    return false
  }

  async function runSummarize(targetBookingId: string) {
    setSummaryError('')
    const ok = await mutate(
      `/api/consultations/${encodeURIComponent(targetBookingId)}/summarize`,
      {},
      '상담 내용을 정리했어요.',
    )
    if (!ok) {
      setSummaryError('상담 정리를 불러오지 못했어요. 상담 정리 API가 준비되었는지 확인해 주세요.')
    }
  }

  async function handleSummarizeClick() {
    if (!booking || isCancelled) return
    setSummaryError('')
    if (!notes.trim()) {
      setSummaryError('정리할 상담 노트를 먼저 입력해 주세요.')
      return
    }
    if (hasUnsavedConsult || !serverConsult) {
      setPendingSummarize({ bookingId: booking.id, afterRevision: state.revision })
      const saved = await saveConsultation('노트를 저장했어요. 내용을 정리하는 중…')
      if (!saved) {
        setPendingSummarize(null)
      }
      return
    }
    await runSummarize(booking.id)
  }

  const allPlanned = [...todayPlanned, ...otherPlanned]
  const bookingInPlanned = booking ? allPlanned.some((b) => b.id === booking.id) : false

  return (
    <div className="consult">
      {/* 1. 예약 선택 헤더 */}
      <section className="card consult-bar" aria-label="상담 예약 선택">
        <div className="consult-bar-head">
          <span className="consult-bar-label">
            <CalendarDays size={16} />
            수업 진행 · 상담 예약 선택
          </span>
          <div className="consult-bar-right">
            <span className="small muted num">
              오늘 {shortDate(today)} · 예정 {todayPlanned.length}팀
            </span>
            <button
              type="button"
              className={`consult-wide-btn${wideMode ? ' active' : ''}`}
              aria-pressed={wideMode}
              onClick={() => setWideMode((v) => !v)}
            >
              {wideMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              {wideMode ? '기본 폭으로' : '넓게 보기'}
            </button>
          </div>
        </div>
        <div className="consult-select-row">
          <select
            aria-label="상담할 예약 선택"
            className="consult-select"
            value={selectedId}
            onChange={(e) => {
              if (
                recordingActive &&
                !window.confirm('녹음이 진행 중이에요. 다른 예약으로 이동하면 녹음이 중단됩니다. 이동할까요?')
              ) {
                return
              }
              setSelectedId(e.target.value)
            }}
          >
            {!selectedId && <option value="">오늘 예정 수업 없음 — 다른 예약 선택</option>}
            {booking && !bookingInPlanned && (
              <optgroup label="선택된 예약">
                <option value={booking.id}>{optionLabel(booking)}</option>
              </optgroup>
            )}
            {todayPlanned.length > 0 && (
              <optgroup label="오늘 예정 수업">
                {todayPlanned.map((b) => (
                  <option key={b.id} value={b.id}>
                    {optionLabel(b)}
                  </option>
                ))}
              </optgroup>
            )}
            {otherPlanned.length > 0 && (
              <optgroup label="다른 날짜 예정 수업">
                {otherPlanned.map((b) => (
                  <option key={b.id} value={b.id}>
                    {optionLabel(b)}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
      </section>

      {/* 9. 빈 상태: 오늘 예정 수업이 없거나 선택된 예약이 없을 때 */}
      {!booking || !dog ? (
        <section className="card consult-empty-card">
          <ClipboardList size={32} className="muted" />
          <h2>오늘 예정된 수업이 없어요</h2>
          <p>
            {otherPlanned.length > 0
              ? '다른 날짜에 예정된 수업을 미리 열어 상담 내용을 준비할 수 있어요.'
              : '예약 관리에서 새 수업을 등록하면 상담 화면에서 바로 확인할 수 있어요.'}
          </p>
          {otherPlanned.length > 0 && (
            <div className="consult-quick-list">
              {otherPlanned.slice(0, 5).map((b) => {
                const d = workshop.dogs.find((x) => x.id === b.dogId)
                return (
                  <button
                    key={b.id}
                    type="button"
                    className="consult-quick-booking"
                    onClick={() => setSelectedId(b.id)}
                  >
                    <div>
                      <strong>
                        {d?.name ?? b.dogId} · {d?.owner ?? ''}님
                      </strong>
                      <div className="small muted num">
                        {shortDate(b.date)} {b.time} · 메뉴 {b.menus.length}종
                      </div>
                    </div>
                    <ArrowRight size={18} />
                  </button>
                )
              })}
            </div>
          )}
          <button type="button" className="btn primary" onClick={() => go('bookings')}>
            예약 관리로 이동
          </button>
        </section>
      ) : isCancelled ? (
        /* 9. 취소된 예약 상태 */
        <section className="card consult-empty-card">
          <AlertTriangle size={32} style={{ color: 'var(--clay)' }} />
          <span className="consult-status-pill cancelled">취소된 예약</span>
          <h2>
            {dog.name} ({dog.owner}님) 수업이 취소되었어요
          </h2>
          <p className="num">
            {shortDate(booking.date)} {booking.time} · 담당 {booking.staff}
            <br />
            취소된 예약은 배수 변경과 상담 노트 저장을 할 수 없어요.
          </p>
          {serverConsult?.notes && (
            <div className="consult-info-line" style={{ width: '100%', maxWidth: '520px', textAlign: 'left' }}>
              <span>기존 상담 노트 (읽기 전용)</span>
              <p>{serverConsult.notes}</p>
            </div>
          )}
          {allPlanned.length > 0 ? (
            <button
              type="button"
              className="btn primary"
              onClick={() => setSelectedId(allPlanned[0].id)}
            >
              다음 예정 수업 열기
            </button>
          ) : (
            <button type="button" className="btn" onClick={() => go('bookings')}>
              예약 관리로 이동
            </button>
          )}
        </section>
      ) : (
        /* 본문 2열 (1024px 이상 넓은 2단 / 미만 1단) */
        <div className="consult-grid">
          {/* 왼쪽 열: 고객·강아지·주의 정보 + 예약 영양 요약 + 체중·배수·재료 계량 */}
          <div className="consult-col">
            {/* 2. 고객 · 강아지 정보 */}
            <section className="card consult-card" aria-label="고객 및 강아지 정보">
              <div className="consult-dog-head">
                <div>
                  <h2 className="consult-dog-name">
                    {dog.name}
                    <span className="consult-dog-owner">{dog.owner}님</span>
                  </h2>
                  <p className="small muted num">
                    {shortDate(booking.date)} {booking.time} · 담당 {booking.staff}
                  </p>
                </div>
                <span className="consult-status-pill">
                  {statusLabel[booking.status] ?? booking.status}
                </span>
              </div>

              <div className="consult-meta-grid">
                <div className="consult-meta-item">
                  <span>품종</span>
                  <strong>{dog.breed || '미입력'}</strong>
                </div>
                <div className="consult-meta-item">
                  <span>등록 체중</span>
                  <strong className="num">{dog.weight}kg</strong>
                </div>
                <div className="consult-meta-item">
                  <span>목표 체중</span>
                  <strong className="num">
                    {dog.targetWeight ? `${dog.targetWeight}kg` : '미설정'}
                  </strong>
                </div>
                <div className="consult-meta-item">
                  <span>수업 메뉴</span>
                  <strong className="num">{booking.menus.length}종</strong>
                </div>
              </div>

              {/* 알레르기 · 주의 재료 칩 */}
              <div className="consult-avoid-box">
                <span className="consult-avoid-label">
                  <AlertTriangle size={15} />
                  알레르기 · 식이 주의 재료
                </span>
                <div className="consult-chip-list">
                  {allergyIngredients.map((name) => (
                    <span key={'allergy-' + name} className="consult-avoid-chip">
                      알레르기 · {name}
                    </span>
                  ))}
                  {avoidIngredients.map((name) => (
                    <span key={'avoid-' + name} className="consult-avoid-chip caution">
                      주의 · {name}
                    </span>
                  ))}
                  {allergyIngredients.length === 0 && avoidIngredients.length === 0 && (
                    <span className="consult-avoid-chip muted">등록된 알레르기·주의 재료 없음</span>
                  )}
                </div>
              </div>

              {/* 질환·병력 메모 (참고용, 적합성 자동 판정 없음) */}
              {dog.medicalNote?.trim() && (
                <div className="consult-info-line">
                  <span>질환 · 병력 메모 (확인 필요)</span>
                  <p>{dog.medicalNote}</p>
                  <small className="muted">참고용 기록이며 질환 적합성을 자동 판정하지 않아요.</small>
                </div>
              )}

              {/* 현재 메뉴에 주의 재료 포함 경고 */}
              {totalCalc && totalCalc.avoidWarnings.length > 0 && (
                <div className="consult-alert" role="alert">
                  <AlertTriangle size={18} />
                  <div>
                    현재 수업 메뉴에 주의 재료({totalCalc.avoidWarnings.join(', ')})가 포함되어
                    있어요. 수업 전 보호자와 사용 여부를 꼭 확인하세요.
                  </div>
                </div>
              )}

              {/* 강아지 특이사항 / 식이 제한 / 급여량 / 예약 메모 */}
              {(dog.note || booking.note || dog.dietNote?.trim() || dog.feedingNote?.trim()) && (
                <div className="consult-note-blocks">
                  {dog.dietNote?.trim() && (
                    <div className="consult-info-line">
                      <span>식이 제한</span>
                      <p>{dog.dietNote}</p>
                    </div>
                  )}
                  {dog.feedingNote?.trim() && (
                    <div className="consult-info-line">
                      <span>급여량 메모</span>
                      <p>{dog.feedingNote}</p>
                    </div>
                  )}
                  {dog.note && (
                    <div className="consult-info-line">
                      <span>강아지 특이사항</span>
                      <p>{dog.note}</p>
                    </div>
                  )}
                  {booking.note && (
                    <div className="consult-info-line">
                      <span>예약 메모</span>
                      <p>{booking.note}</p>
                    </div>
                  )}
                </div>
              )}

              {/* 이전 수업 이력 & 체중 이력 */}
              <div className="consult-history-group">
                <div className="consult-history-box">
                  <div className="consult-history-title">
                    <span className="row">
                      <History size={14} />
                      이전 수업 이력 (최근 5건)
                    </span>
                    <span className="num">{pastClasses.length}건</span>
                  </div>
                  {pastClasses.length > 0 ? (
                    <ul className="consult-history-list">
                      {pastClasses.map((past) => (
                        <li key={past.id}>
                          <span className="consult-history-date num">{past.date}</span>
                          <span className="consult-history-detail num">
                            {past.menus
                              .map((m) => {
                                const r = findFixedRecipe(workshop.recipes, m)
                                return `${r?.name ?? m.recipeId} ${m.scale}배`
                              })
                              .join(' · ')}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="consult-empty-hint">이전 완료된 수업 이력이 없어요.</p>
                  )}
                </div>

                <div className="consult-history-box">
                  <div className="consult-history-title">
                    <span className="row">
                      <DogIcon size={14} />
                      체중 이력 (최근 5건)
                    </span>
                    <span className="num">{weightHistory.length}건</span>
                  </div>
                  {weightHistory.length > 0 ? (
                    <ul className="consult-history-list">
                      {weightHistory.map((log, i) => (
                        <li key={`${log.date}-${log.kg}-${i}`}>
                          <span className="consult-history-date num">{log.date}</span>
                          <span className="consult-history-detail num">
                            <strong>{log.kg}kg</strong> ·{' '}
                            {weightSourceLabel[log.source] ?? log.source}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="consult-empty-hint">기록된 체중 이력이 없어요.</p>
                  )}
                </div>
              </div>
            </section>

            {/* 예약 영양 요약 (접이식) */}
            <NutritionSummary bookingId={booking.id} revision={state.revision} go={go} />

            {/* 3. 체중 입력 & 대사체중 배수 제안 */}
            <section className="card consult-card" aria-label="체중 입력 및 배수 제안">
              <div className="consult-section-head">
                <h2 className="consult-section-title">
                  <Scale size={18} />
                  오늘 체중 확인
                </h2>
                <span className="small muted num">
                  {serverConsult?.previousWeight != null
                    ? `상담 전 ${changeBaseWeight}kg`
                    : `기준 ${changeBaseWeight}kg`}
                </span>
              </div>

              <div className="consult-weight-row">
                <button
                  type="button"
                  className="consult-step-btn"
                  aria-label="체중 0.1kg 감소"
                  disabled={busy}
                  onClick={() => stepWeight(-WEIGHT_STEP)}
                >
                  <Minus size={18} />
                  <span className="num">0.1</span>
                </button>
                <div className="consult-weight-input-wrap">
                  <input
                    type="number"
                    aria-label="오늘 체중(kg)"
                    className="consult-weight-input num"
                    inputMode="decimal"
                    step={WEIGHT_STEP}
                    min={WEIGHT_MIN}
                    max={WEIGHT_MAX}
                    value={weightInput}
                    onChange={(e) => {
                      setWeightInput(e.target.value)
                      setConsultError('')
                    }}
                  />
                  <span className="consult-weight-unit">kg</span>
                </div>
                <button
                  type="button"
                  className="consult-step-btn"
                  aria-label="체중 0.1kg 증가"
                  disabled={busy}
                  onClick={() => stepWeight(WEIGHT_STEP)}
                >
                  <Plus size={18} />
                  <span className="num">0.1</span>
                </button>
              </div>

              {!weightIsValid && (
                <div className="consult-alert" role="alert">
                  <AlertTriangle size={18} />
                  <div>
                    체중은 {WEIGHT_MIN}~{WEIGHT_MAX}kg 범위로 입력해 주세요.
                  </div>
                </div>
              )}

              <div className="consult-delta-strip num">
                <span className="muted">기존 체중 대비 변화</span>
                <span
                  className={
                    'consult-delta-val ' +
                    (weightDelta.diffKg > 0 ? '' : weightDelta.diffKg < 0 ? 'neg' : 'zero')
                  }
                >
                  {weightDelta.diffKg === 0
                    ? '변화 없음 (0kg · 0%)'
                    : `${weightDelta.diffKg > 0 ? '+' : ''}${weightDelta.diffKg}kg (${
                        weightDelta.diffPercent !== null
                          ? `${weightDelta.diffPercent > 0 ? '+' : ''}${weightDelta.diffPercent}%`
                          : '–'
                      })`}
                </span>
              </div>

              {/* 메뉴별 제안 배수 */}
              {isPlanned && booking.menus.length > 0 && (
                <div className="consult-suggest-box">
                  <div className="between wrap">
                    <strong>메뉴별 제안 배수</strong>
                    <button
                      type="button"
                      className="btn small primary"
                      disabled={busy || !weightIsValid || parsedWeight === null}
                      onClick={applyAllSuggestions}
                    >
                      제안 적용
                    </button>
                  </div>
                  <div className="consult-suggest-list">
                    {booking.menus.map((m, i) => {
                      const r = findFixedRecipe(workshop.recipes, m)
                      const suggested = suggestedScales[i]
                      return (
                        <div key={`${m.recipeId}-${m.version}-${i}`} className="consult-suggest-item">
                          <span>{r?.name ?? m.recipeId}</span>
                          <span className="consult-suggest-arrow num">
                            {m.scale}배 <ArrowRight size={14} />{' '}
                            {suggested !== null && suggested !== undefined ? `${suggested}배` : '–'}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                  <p className="consult-disclaimer">
                    제안 배수는 대사체중 비율(예약 배수 × (새 체중 / 기존 체중)^0.75, 0.05 단위
                    반올림)을 적용한 시제품 가정입니다. 적용 여부는 직접 확인 후 선택해 주세요.
                    변경한 체중은 ‘노트 저장’ 시 함께 기록돼요.
                  </p>
                </div>
              )}
            </section>

            {/* 4 & 5. 메뉴별 배수 조정 및 재료량 실시간 표 */}
            <section className="card consult-card" aria-label="메뉴별 배수 조정과 재료량">
              <div className="consult-section-head">
                <h2 className="consult-section-title">
                  <Utensils size={18} />
                  메뉴별 배수 · 실시간 계량
                </h2>
                {hasScaleChange && isPlanned && (
                  <button type="button" className="text-btn" onClick={resetScales}>
                    <RotateCcw size={14} />
                    예약 배수로 되돌리기
                  </button>
                )}
              </div>

              {isCompleted && (
                <p className="small muted">
                  완료된 수업이에요. 확정된 예약 배수와 재료량을 읽기 전용으로 표시합니다.
                </p>
              )}

              {menuCalcs.map((menu) => {
                const rawInput = scaleInputs[menu.index] ?? String(menu.currentScale)
                const inputValid = rawInput.trim() !== '' && isValidScale(Number(rawInput))
                const changed = Math.abs(menu.currentScale - menu.bookedScale) > 0.0001
                return (
                  <div
                    key={`${menu.recipeId}-${menu.version}-${menu.index}`}
                    className="consult-menu-block"
                  >
                    <div className="consult-menu-head">
                      <div className="consult-menu-title">
                        <span>{menu.recipeName}</span>
                        <span className="consult-ver-tag num">v{menu.version}</span>
                      </div>
                      <span className="small muted num">
                        예약 {menu.bookedScale}배
                        {changed ? ` → 현재 ${menu.currentScale}배` : ''}
                      </span>
                    </div>

                    {isPlanned && (
                      <div className="consult-scale-controls">
                        <div className="consult-quick-chips">
                          {QUICK_SCALES.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              className={
                                'consult-chip-btn num ' +
                                (Math.abs(menu.currentScale - preset) < 0.0001 ? 'selected' : '')
                              }
                              onClick={() => updateScale(menu.index, preset)}
                            >
                              {preset}배
                            </button>
                          ))}
                        </div>
                        <div className="consult-scale-direct">
                          <label className="consult-scale-input-group">
                            직접 입력
                            <input
                              type="number"
                              aria-label={`${menu.recipeName} 배수 직접 입력`}
                              className="num"
                              inputMode="decimal"
                              step={SCALE_STEP}
                              min={SCALE_MIN}
                              max={SCALE_MAX}
                              value={rawInput}
                              onChange={(e) => handleScaleInputChange(menu.index, e.target.value)}
                            />
                            배
                          </label>
                          {!inputValid && (
                            <span className="small" style={{ color: 'var(--clay)', fontWeight: 600 }}>
                              {SCALE_MIN}~{SCALE_MAX}배 범위로 입력해 주세요
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* 메뉴별 재료 표 */}
                    <div className="consult-table" role="table" aria-label={`${menu.recipeName} 재료량`}>
                      <div className="consult-table-row consult-table-head" role="row">
                        <span role="columnheader">재료명</span>
                        <span role="columnheader">1배</span>
                        <span role="columnheader">현재</span>
                        <span role="columnheader">증감</span>
                      </div>
                      {menu.rows.map((row) => (
                        <div
                          key={row.ingredientId}
                          role="row"
                          className={'consult-table-row ' + (row.isAvoid ? 'is-avoid' : '')}
                        >
                          <span className="consult-ing-name" role="cell">
                            {row.name}
                            {row.isAvoid && <span className="consult-badge-warn">주의</span>}
                          </span>
                          <span className="muted" role="cell">
                            {grams(row.baseGrams)}
                          </span>
                          <span className="consult-gram-main" role="cell">
                            {grams(row.currentGrams)}
                          </span>
                          <span
                            role="cell"
                            className={
                              row.deltaGrams > 0
                                ? 'consult-delta-pos'
                                : row.deltaGrams < 0
                                  ? 'consult-delta-neg'
                                  : 'consult-delta-zero'
                            }
                          >
                            {formatSignedGrams(row.deltaGrams, (v) => numFormat.format(v))}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })}

              {/* 6. 예약 배수 저장 바 */}
              {isPlanned && hasScaleChange && (
                <div className="consult-save-bar">
                  <p>배수가 예약과 달라졌어요. 저장하면 계량표와 소요량에 반영돼요.</p>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={busy || !allScalesValid}
                    onClick={() => void saveScales()}
                  >
                    <Save size={18} />
                    예약 배수 저장
                  </button>
                </div>
              )}

              {scaleError && (
                <div className="consult-alert" role="alert">
                  <AlertTriangle size={18} />
                  <div>{scaleError}</div>
                </div>
              )}
            </section>

            {/* 5. 전체 합계 (공통 재료 합산) + 재고 경고 + 재료비 */}
            {totalCalc && (
              <section className="card consult-card" aria-label="전체 재료 합계">
                <div className="consult-section-head">
                  <h2 className="consult-section-title">전체 재료 합계</h2>
                  <span className="small muted num">{totalCalc.rows.length}종 합산</span>
                </div>

                {totalCalc.overStockItems.length > 0 && (
                  <div className="consult-alert" role="alert">
                    <AlertTriangle size={18} />
                    <div>
                      보유 재고를 넘는 재료가 있어요:{' '}
                      {totalCalc.overStockItems
                        .map((item) => `${item.name} (+${grams(item.shortageGrams)} 초과)`)
                        .join(', ')}
                    </div>
                  </div>
                )}

                <div className="consult-table" role="table" aria-label="전체 재료 합계표">
                  <div className="consult-table-row consult-table-head" role="row">
                    <span role="columnheader">재료명</span>
                    <span role="columnheader">재고</span>
                    <span role="columnheader">합계</span>
                    <span role="columnheader">증감</span>
                  </div>
                  {totalCalc.rows.map((row) => (
                    <div
                      key={row.ingredientId}
                      role="row"
                      className={
                        'consult-table-row ' +
                        (row.isAvoid ? 'is-avoid ' : '') +
                        (row.exceedsStock ? 'is-over' : '')
                      }
                    >
                      <span className="consult-ing-name" role="cell">
                        {row.name}
                        {row.isAvoid && <span className="consult-badge-warn">주의</span>}
                        {row.exceedsStock && <span className="consult-badge-warn">재고 초과</span>}
                      </span>
                      <span className={row.exceedsStock ? 'consult-stock-over' : 'muted'} role="cell">
                        {grams(row.stock)}
                      </span>
                      <span className="consult-gram-main" role="cell">
                        {grams(row.currentGrams)}
                      </span>
                      <span
                        role="cell"
                        className={
                          row.deltaGrams > 0
                            ? 'consult-delta-pos'
                            : row.deltaGrams < 0
                              ? 'consult-delta-neg'
                              : 'consult-delta-zero'
                        }
                      >
                        {formatSignedGrams(row.deltaGrams, (v) => numFormat.format(v))}
                      </span>
                    </div>
                  ))}
                </div>

                {/* 재료비: 대표/관리자이며 packPrice > 0일 때만 표시 */}
                {showCost && (
                  <div className="consult-cost-strip num">
                    <div>
                      <span className="small muted">예상 재료비 (현재 배수 기준)</span>
                      <div className="small muted">
                        예약 대비 {formatSignedWon(totalCalc.deltaCost)}
                      </div>
                    </div>
                    <strong>{won(totalCalc.currentCost)}</strong>
                  </div>
                )}
              </section>
            )}
          </div>

          {/* 오른쪽 열: 큰 상담 기록 입력란 + 상담 녹음 + AI 정리 */}
          <div className="consult-col consult-col-notes">
            <section className="card consult-card" aria-label="상담 노트와 녹음">
              <div className="consult-section-head">
                <h2 className="consult-section-title">
                  <NotebookPen size={18} />
                  상담 기록
                </h2>
                {hasUnsavedConsult ? (
                  <span className="consult-status-pill dirty">저장되지 않은 변경</span>
                ) : serverConsult ? (
                  <span className="consult-status-pill">
                    <Check size={13} />
                    저장됨
                  </span>
                ) : null}
              </div>

              {restoredDraft && (
                <p className="small muted">
                  새로고침 전에 임시 저장된 상담 내용을 불러왔어요. 저장하려면 아래 ‘노트 저장’을
                  눌러 주세요.
                </p>
              )}

              <label className="field">
                <span className="small muted">
                  오늘 컨디션, 알레르기 확인, 식감 선호, 급여 상담 내용을 자유롭게 기록하세요.
                </span>
                <textarea
                  className="consult-textarea"
                  aria-label="상담 노트 입력"
                  value={notes}
                  maxLength={MAX_NOTE_LENGTH}
                  placeholder="예) 최근 입맛이 줄어 닭가슴살을 더 잘게 다지길 원함. 체중이 소폭 늘어 배수 조정 상담."
                  onChange={(e) => handleNotesChange(e.target.value)}
                />
              </label>

              <div className="consult-note-meta num">
                <span>
                  {serverConsult?.updatedAt
                    ? `마지막 저장: ${formatUpdatedAt(serverConsult.updatedAt)} (${serverConsult.actor})`
                    : '아직 서버에 저장되지 않았어요 · 입력 내용은 기기에 자동 임시 저장돼요'}
                </span>
                <span>
                  {notes.length.toLocaleString('ko-KR')} / {MAX_NOTE_LENGTH.toLocaleString('ko-KR')}자
                </span>
              </div>

              {consultError && (
                <div className="consult-alert" role="alert">
                  <AlertTriangle size={18} />
                  <div>{consultError}</div>
                </div>
              )}

              <div className="consult-actions">
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy || !weightIsValid}
                  onClick={() => void saveConsultation()}
                >
                  <Save size={18} />
                  노트 저장
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy || !weightIsValid}
                  onClick={() => void handleSummarizeClick()}
                >
                  <Sparkles size={18} />
                  {pendingSummarize ? '저장 후 정리 중…' : 'AI로 정리'}
                </button>
              </div>

              {summaryError && (
                <div className="consult-alert" role="alert">
                  <AlertTriangle size={18} />
                  <div>{summaryError}</div>
                </div>
              )}

              {serverConsult?.summary && (
                <div className="consult-summary-card" aria-label="상담 정리 결과">
                  <div className="consult-summary-head">
                    <strong className="row">
                      <Sparkles size={16} />
                      상담 정리
                    </strong>
                    <span className="consult-status-pill">
                      {serverConsult.summarySource === 'rule'
                        ? '규칙 기반 정리 · AI 연결 전'
                        : serverConsult.summarySource === 'ai'
                          ? 'AI 정리'
                          : '정리 완료'}
                    </span>
                  </div>
                  <div className="consult-summary-body">{serverConsult.summary}</div>
                </div>
              )}

              <ConsultRecordingBox
                bookingId={booking.id}
                revision={state.revision}
                disabled={busy || isCancelled}
                role={session.role}
                toast={toast}
                onRecordingActiveChange={setRecordingActive}
              />
            </section>
          </div>
        </div>
      )}
    </div>
  )
}
