import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  Bot,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  PencilLine,
  Plus,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react'
import { DataList, Modal, shortDate, type ListColumn } from './ui'
import { AlertsPanel } from './AlertsPanel'
import {
  MAX_TASK_DETAIL,
  MAX_TASK_TITLE,
  assigneeLabel,
  autoSourceLabel,
  canCancelTask,
  canCompleteTask,
  canEditTask,
  canReopenTask,
  canSeeAllTasksTab,
  classifyDueDate,
  filterTasksForTab,
  formatCompletedAt,
  isMyOpenTask,
  validateTaskDraft,
  type TaskTab,
} from './tasksMath'
import type { TaskAssignee, TasksProps, TasksState, WorkTask } from './tasksTypes'
import './tasks.css'

const newRequestId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')

const statusText: Record<string, string> = {
  open: '진행 중',
  done: '완료',
  cancelled: '취소됨',
}

export default function Tasks(props: TasksProps) {
  const { session, from, to, setRange, go, busy, toast, openConsult } = props
  const state = props.state as TasksState
  const { workshop, today } = state
  const tasks = workshop.tasks ?? []
  const showAllTab = canSeeAllTasksTab(session.role)

  const [tab, setTab] = useState<TaskTab>('mine')
  const [submitting, setSubmitting] = useState(false)
  const [conflictMessage, setConflictMessage] = useState('')
  const [actionError, setActionError] = useState('')
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingTask, setEditingTask] = useState<WorkTask | null>(null)
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)

  // 모달 입력 상태
  const [title, setTitle] = useState('')
  const [detail, setDetail] = useState('')
  const [assignee, setAssignee] = useState<TaskAssignee>('staff')
  const [dueDate, setDueDate] = useState('')
  const [bookingId, setBookingId] = useState('')
  const [formError, setFormError] = useState('')

  // 역할이 staff로 바뀌면 all 탭을 mine으로 보정
  useEffect(() => {
    if (tab === 'all' && !showAllTab) {
      setTab('mine')
    }
  }, [tab, showAllTab])

  // 최신 state가 로드되면 409 충돌 배너 자동 해제
  useEffect(() => {
    setConflictMessage('')
  }, [state.revision])

  const counts = useMemo(() => {
    let mine = 0
    let all = 0
    let closed = 0
    for (const t of tasks) {
      if (t.status === 'open') {
        all += 1
        if (isMyOpenTask(t, session.role)) mine += 1
      } else {
        closed += 1
      }
    }
    return { mine, all, closed }
  }, [tasks, session.role])

  const visibleTasks = useMemo(
    () => filterTasksForTab(tasks, tab, session.role),
    [tasks, tab, session.role],
  )

  const bookingOptions = useMemo(() => {
    return [...workshop.bookings]
      .filter((b) => b.status !== 'cancelled' || b.id === editingTask?.bookingId)
      .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  }, [workshop.bookings, editingTask?.bookingId])

  const dogMap = useMemo(() => new Map(workshop.dogs.map((d) => [d.id, d])), [workshop.dogs])
  const bookingMap = useMemo(
    () => new Map(workshop.bookings.map((b) => [b.id, b])),
    [workshop.bookings],
  )
  const batchMap = useMemo(
    () => new Map(workshop.batches.map((b) => [b.id, b])),
    [workshop.batches],
  )

  const isBusy = busy || submitting

  /**
   * 업무 전용 POST 헬퍼:
   * 자동 업무 생성으로 revision이 바뀐 409 충돌 시 전체 화면을 끊지 않고
   * 인라인 재조회 안내 배너를 보여 줍니다.
   */
  async function postTask(
    path: string,
    body: object,
    successMessage: string,
  ): Promise<'ok' | 'conflict' | 'error'> {
    if (isBusy) return 'error'
    setSubmitting(true)
    setActionError('')
    setFormError('')
    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Mungs-Role': session.role,
        },
        body: JSON.stringify({
          ...body,
          revision: state.revision,
          requestId: newRequestId(),
        }),
        cache: 'no-store',
        signal: AbortSignal.timeout(20000),
      })
      const data = await response.json().catch(() => null)
      if (response.status === 409) {
        const msg =
          data?.message ??
          '자동 업무 생성 또는 다른 작업으로 공방 정보가 변경되었어요.'
        setConflictMessage(
          `${msg} 최신 목록을 다시 불러온 뒤 작업을 이어가 주세요.`,
        )
        return 'conflict'
      }
      if (response.status === 401) {
        setActionError('로그인이 만료되었어요. 새로고침 후 다시 로그인해 주세요.')
        return 'error'
      }
      if (!response.ok || !data) {
        const msg = data?.message ?? '요청을 처리하지 못했어요. 입력과 권한을 확인해 주세요.'
        setActionError(msg)
        toast(msg)
        return 'error'
      }
      toast(successMessage)
      setRange(from, to)
      return 'ok'
    } catch {
      const msg = '서버에 연결할 수 없어요. 네트워크 상태를 확인해 주세요.'
      setActionError(msg)
      toast(msg)
      return 'error'
    } finally {
      setSubmitting(false)
    }
  }

  function openCreateModal() {
    setEditingTask(null)
    setTitle('')
    setDetail('')
    setAssignee(session.role === 'staff' ? 'staff' : 'owner')
    setDueDate(today)
    setBookingId('')
    setFormError('')
    setActionError('')
    setEditorOpen(true)
  }

  function openEditModal(task: WorkTask) {
    setEditingTask(task)
    setTitle(task.title)
    setDetail(task.detail)
    setAssignee(task.assignee)
    setDueDate(task.dueDate ?? '')
    setBookingId(task.bookingId ?? '')
    setFormError('')
    setActionError('')
    setEditorOpen(true)
  }

  async function handleSaveSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const validation = validateTaskDraft(title, detail, dueDate)
    if (validation) {
      setFormError(validation)
      return
    }
    const payload = {
      id: editingTask?.id ?? '',
      title: title.trim(),
      detail: detail.trim(),
      assignee,
      dueDate: dueDate.trim() || null,
      bookingId: bookingId || null,
      batchId: editingTask?.batchId ?? null,
      purchaseId: editingTask?.purchaseId ?? null,
    }
    const result = await postTask(
      '/api/tasks',
      { task: payload },
      editingTask ? '업무를 수정했어요.' : '업무를 등록했어요.',
    )
    if (result === 'ok') {
      setEditorOpen(false)
      setEditingTask(null)
    } else if (result === 'conflict') {
      setFormError('다른 변경(자동 업무 생성 등)으로 버전이 바뀌었어요. 최신 목록을 다시 불러온 뒤 저장해 주세요.')
    } else if (actionError) {
      setFormError(actionError)
    }
  }

  async function handleStatusAction(
    task: WorkTask,
    action: 'complete' | 'reopen' | 'cancel',
  ) {
    const label =
      action === 'complete'
        ? '업무를 완료했어요.'
        : action === 'reopen'
          ? '업무를 다시 열었어요.'
          : '업무를 취소했어요.'
    const result = await postTask(`/api/tasks/${encodeURIComponent(task.id)}/${action}`, {}, label)
    if (result === 'ok') {
      setSelectedTaskId(null)
    }
  }

  const selectedTask = selectedTaskId ? tasks.find((t) => t.id === selectedTaskId) ?? null : null

  const taskColumns: ListColumn<WorkTask>[] = useMemo(() => [
    {
      key: 'title',
      label: '업무',
      width: 'minmax(0, 1.9fr)',
      mobileRole: 'primary',
      sortValue: (t) => t.title,
      render: (t) => (
        <span className={'dl-title' + (t.status === 'cancelled' ? ' dl-strike' : '')}>
          {t.title}
          {t.source === 'auto' && <span className="dl-sub"> · {autoSourceLabel(t.ruleKey)}</span>}
        </span>
      ),
    },
    {
      key: 'assignee',
      label: '담당',
      width: '76px',
      align: 'center',
      mobileRole: 'secondary',
      sortValue: (t) => assigneeLabel(t.assignee),
      render: (t) => <span className="dl-sub">{assigneeLabel(t.assignee)}</span>,
    },
    {
      key: 'due',
      label: '기한',
      width: '108px',
      align: 'right',
      mobileRole: 'meta',
      sortValue: (t) => t.dueDate ?? '9999-12-31',
      render: (t) => <span className="dl-sub">{t.dueDate ? shortDate(t.dueDate) : '미지정'}</span>,
    },
    {
      key: 'status',
      label: '상태',
      width: '92px',
      align: 'center',
      mobileRole: 'right',
      sortValue: (t) => {
        if (t.status !== 'open') return t.status === 'done' ? 4 : 5
        const due = classifyDueDate(today, t.dueDate)
        return due.status === 'overdue' ? 0 : due.status === 'today' ? 1 : 2
      },
      render: (t) => {
        if (t.status !== 'open') {
          return <span className="dl-status muted">{statusText[t.status] ?? t.status}</span>
        }
        const due = classifyDueDate(today, t.dueDate)
        return (
          <span
            className={
              'dl-status ' +
              (due.status === 'overdue' ? 'danger' : due.status === 'today' ? 'warn' : 'muted')
            }
          >
            {due.label}
          </span>
        )
      },
    },
  ], [today])

  function formatBookingOption(b: (typeof workshop.bookings)[number]): string {
    const dog = dogMap.get(b.dogId)
    return `${b.date.slice(5).replace('-', '.')} ${b.time} · ${dog?.name ?? b.dogId} (${dog?.owner ?? ''}님)`
  }

  return (
    <div className="tsk">
      {/* 상단 알림 패널 */}
      <AlertsPanel state={state} go={go} openConsult={openConsult} title="오늘의 알림" />

      {/* 409 버전 충돌 재조회 안내 배너 */}
      {conflictMessage && (
        <div className="tsk-conflict" role="alert">
          <div className="tsk-conflict-msg">
            <AlertTriangle size={18} />
            <span>{conflictMessage}</span>
          </div>
          <button
            type="button"
            className="btn small primary"
            disabled={isBusy}
            onClick={() => setRange(from, to)}
          >
            <RefreshCw size={15} />
            최신 목록 다시 불러오기
          </button>
        </div>
      )}

      {actionError && !editorOpen && (
        <div className="tsk-form-error" role="alert">
          <AlertTriangle size={17} />
          <span>{actionError}</span>
        </div>
      )}

      {/* 업무 목록 카드 */}
      <section className="tsk-card" aria-label="업무 목록">
        <div className="tsk-toolbar">
          <div className="tsk-tabs" role="tablist" aria-label="업무 보기 탭">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'mine'}
              className={'tsk-tab ' + (tab === 'mine' ? 'active' : '')}
              onClick={() => setTab('mine')}
            >
              내 업무 <span className="tsk-tab-count num">{counts.mine}</span>
            </button>
            {showAllTab && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'all'}
                className={'tsk-tab ' + (tab === 'all' ? 'active' : '')}
                onClick={() => setTab('all')}
              >
                전체 <span className="tsk-tab-count num">{counts.all}</span>
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'closed'}
              className={'tsk-tab ' + (tab === 'closed' ? 'active' : '')}
              onClick={() => setTab('closed')}
            >
              완료·취소 <span className="tsk-tab-count num">{counts.closed}</span>
            </button>
          </div>

          <button
            type="button"
            className="btn primary"
            disabled={isBusy}
            onClick={openCreateModal}
          >
            <Plus size={18} />
            업무 추가
          </button>
        </div>

        {visibleTasks.length === 0 ? (
          <div className="alerts-empty">
            <ClipboardCheck size={18} />
            {tab === 'closed'
              ? '완료하거나 취소한 업무가 아직 없어요.'
              : '진행 중인 업무가 없어요.'}
          </div>
        ) : (
          <DataList
            plain
            ariaLabel="업무 목록"
            columns={taskColumns}
            items={visibleTasks}
            rowKey={(t) => t.id}
            rowClassName={(t) => {
              if (t.status !== 'open') return 'dl-tone-muted'
              const due = classifyDueDate(today, t.dueDate)
              if (due.status === 'overdue') return 'dl-tone-danger'
              if (due.status === 'today') return 'dl-tone-warn'
              return undefined
            }}
            onRowClick={(t) => setSelectedTaskId(t.id)}
            footer={
              <>
                <span>표시 업무</span>
                <span className="tabular">{visibleTasks.length}건</span>
              </>
            }
          />
        )}
      </section>

      {/* 업무 상세 및 처리 모달 */}
      {selectedTask && (() => {
        const task = selectedTask
        const due = classifyDueDate(today, task.dueDate)
        const isOpen = task.status === 'open'
        const isAuto = task.source === 'auto'
        const allowComplete = canCompleteTask(task, session.role)
        const allowEdit = canEditTask(task, session.role, session.name)
        const allowCancel = canCancelTask(task, session.role)
        const allowReopen = canReopenTask(task, session.role, session.name)
        const linkedBooking = task.bookingId ? bookingMap.get(task.bookingId) : undefined
        const linkedDog = linkedBooking ? dogMap.get(linkedBooking.dogId) : undefined
        const linkedBatch = task.batchId ? batchMap.get(task.batchId) : undefined

        return (
          <Modal title="업무 상세" onClose={() => setSelectedTaskId(null)}>
            <div className="stack">
              <div className="tsk-item-badges">
                {isOpen ? (
                  <span
                    className={
                      'tsk-badge ' +
                      (due.status === 'overdue'
                        ? 'danger'
                        : due.status === 'today'
                          ? 'warn'
                          : 'muted')
                    }
                  >
                    {due.label}
                  </span>
                ) : (
                  <span className="tsk-badge muted">
                    {statusText[task.status] ?? task.status}
                  </span>
                )}
                <span className="tsk-badge muted">담당 {assigneeLabel(task.assignee)}</span>
                {isAuto && (
                  <span className="tsk-badge auto">
                    <Bot size={12} />
                    {autoSourceLabel(task.ruleKey)}
                  </span>
                )}
              </div>

              <h3 className={'tsk-item-title' + (task.status === 'cancelled' ? ' dl-strike' : '')}>
                {task.title}
              </h3>

              {task.detail && <p className="tsk-item-detail">{task.detail}</p>}

              <div className="tsk-item-meta num">
                {task.dueDate && (
                  <span className="row" style={{ gap: '4px' }}>
                    <CalendarDays size={14} />
                    기한 {shortDate(task.dueDate)}
                  </span>
                )}
                <span>등록 {task.createdBy}</span>
                {task.status === 'done' && task.completedBy && (
                  <span>
                    · 완료 {task.completedBy} ({formatCompletedAt(task.completedAt)})
                  </span>
                )}
              </div>

              {(linkedBooking || linkedBatch || task.purchaseId || task.lotId) && (
                <div className="row wrap" style={{ gap: 'var(--t-xs)' }}>
                  {linkedBooking && (
                    <button
                      type="button"
                      className="tsk-link-chip num"
                      onClick={() => {
                        setSelectedTaskId(null)
                        if (openConsult) openConsult(linkedBooking.id)
                        else go('consult')
                      }}
                    >
                      수업 · {linkedDog?.name ?? linkedBooking.dogId} (
                      {linkedBooking.date.slice(5)} {linkedBooking.time})
                    </button>
                  )}
                  {linkedBatch && (
                    <button
                      type="button"
                      className="tsk-link-chip"
                      onClick={() => {
                        setSelectedTaskId(null)
                        go('production')
                      }}
                    >
                      생산 · {linkedBatch.name}
                    </button>
                  )}
                  {task.purchaseId && (
                    <button
                      type="button"
                      className="tsk-link-chip"
                      onClick={() => {
                        setSelectedTaskId(null)
                        go('shopping')
                      }}
                    >
                      구매 요청 확인
                    </button>
                  )}
                  {task.lotId && (
                    <button
                      type="button"
                      className="tsk-link-chip"
                      onClick={() => {
                        setSelectedTaskId(null)
                        go('stock')
                      }}
                    >
                      재고 확인
                    </button>
                  )}
                </div>
              )}

              {(allowComplete || allowEdit || allowCancel || allowReopen) && (
                <div className="tsk-item-actions">
                  {allowComplete && (
                    <button
                      type="button"
                      className="btn small primary"
                      disabled={isBusy}
                      onClick={() => void handleStatusAction(task, 'complete')}
                    >
                      <CheckCircle2 size={15} />
                      완료
                    </button>
                  )}
                  {allowEdit && (
                    <button
                      type="button"
                      className="btn small"
                      disabled={isBusy}
                      onClick={() => {
                        setSelectedTaskId(null)
                        openEditModal(task)
                      }}
                    >
                      <PencilLine size={15} />
                      수정
                    </button>
                  )}
                  {allowCancel && (
                    <button
                      type="button"
                      className="btn small danger"
                      disabled={isBusy}
                      onClick={() => void handleStatusAction(task, 'cancel')}
                    >
                      <XCircle size={15} />
                      취소
                    </button>
                  )}
                  {allowReopen && (
                    <button
                      type="button"
                      className="btn small"
                      disabled={isBusy}
                      onClick={() => void handleStatusAction(task, 'reopen')}
                    >
                      <RotateCcw size={15} />
                      다시 열기
                    </button>
                  )}
                </div>
              )}
            </div>
          </Modal>
        )
      })()}

      {/* 업무 추가 / 수정 모달 */}
      {editorOpen && (
        <Modal
          title={editingTask ? '업무 수정' : '업무 추가'}
          onClose={() => setEditorOpen(false)}
        >
          <form className="tsk-form" onSubmit={handleSaveSubmit}>
            <label className="field">
              제목
              <input
                type="text"
                aria-label="업무 제목"
                required
                maxLength={MAX_TASK_TITLE}
                placeholder="예: 내일 수업 소분 용기 준비"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value)
                  setFormError('')
                }}
              />
            </label>

            <label className="field">
              상세 (선택)
              <textarea
                aria-label="업무 상세"
                rows={3}
                maxLength={MAX_TASK_DETAIL}
                placeholder="확인할 사항이나 메모를 남겨 주세요."
                value={detail}
                onChange={(e) => {
                  setDetail(e.target.value)
                  setFormError('')
                }}
              />
            </label>

            <div className="field">
              <span>담당</span>
              <div className="tsk-assignee-group" role="radiogroup" aria-label="업무 담당자">
                {(
                  [
                    ['owner', '대표'],
                    ['staff', '직원'],
                    [null, '미지정'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={label}
                    type="button"
                    role="radio"
                    aria-checked={assignee === val}
                    className={'tsk-assignee-btn ' + (assignee === val ? 'selected' : '')}
                    onClick={() => setAssignee(val)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {session.role === 'staff' && assignee === 'owner' && (
                <p className="small muted">
                  대표 담당으로 배정하면 저장 후 직원 업무 목록에서 보이지 않아요.
                </p>
              )}
            </div>

            <label className="field">
              기한 (선택)
              <input
                type="date"
                aria-label="업무 기한"
                value={dueDate}
                onChange={(e) => {
                  setDueDate(e.target.value)
                  setFormError('')
                }}
              />
            </label>

            <label className="field">
              관련 예약 (선택)
              <select
                aria-label="관련 예약 선택"
                value={bookingId}
                onChange={(e) => setBookingId(e.target.value)}
              >
                <option value="">선택 안 함</option>
                {bookingOptions.map((b) => (
                  <option key={b.id} value={b.id}>
                    {formatBookingOption(b)}
                  </option>
                ))}
              </select>
            </label>

            {formError && (
              <div className="tsk-form-error" role="alert">
                <AlertTriangle size={17} />
                <div className="stack" style={{ gap: 'var(--t-sm)', flex: '1 1 auto' }}>
                  <span>{formError}</span>
                  {conflictMessage && (
                    <button
                      type="button"
                      className="btn small"
                      disabled={isBusy}
                      onClick={() => {
                        setRange(from, to)
                        setFormError('')
                      }}
                    >
                      <RefreshCw size={14} />
                      최신 목록 다시 불러오기
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="row">
              <button
                type="button"
                className="btn block"
                disabled={isBusy}
                onClick={() => setEditorOpen(false)}
              >
                닫기
              </button>
              <button type="submit" className="btn primary block" disabled={isBusy}>
                {editingTask ? '수정 저장' : '업무 등록'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
