import type { Page, Session } from './types'
import type { AlertItem, TaskAssignee, WorkTask } from './tasksTypes'

export const MAX_TASK_TITLE = 100
export const MAX_TASK_DETAIL = 2000

export type DueStatus = 'overdue' | 'today' | 'upcoming' | 'none'

export interface DueInfo {
  status: DueStatus
  days: number | null
  label: string
}

export type TaskTab = 'mine' | 'all' | 'closed'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

const VALID_PAGES = new Set<Page>([
  'home',
  'calendar',
  'bookings',
  'consult',
  'prep',
  'shopping',
  'stock',
  'inventory',
  'tasks',
  'recipes',
  'dogs',
  'production',
  'orders',
  'audit',
  'assistant',
  'more',
])

export function isValidTaskDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

export function classifyDueDate(today: string, dueDate: string | null): DueInfo {
  if (!dueDate) return { status: 'none', days: null, label: '기한 없음' }
  if (!isValidTaskDate(today) || !isValidTaskDate(dueDate)) {
    return { status: 'none', days: null, label: dueDate }
  }
  const [ty, tm, td] = today.split('-').map(Number)
  const [dy, dm, dd] = dueDate.split('-').map(Number)
  const diff = Math.round((Date.UTC(dy, dm - 1, dd) - Date.UTC(ty, tm - 1, td)) / 86_400_000)
  if (diff < 0) return { status: 'overdue', days: diff, label: `${Math.abs(diff)}일 경과` }
  if (diff === 0) return { status: 'today', days: 0, label: '오늘 마감' }
  return { status: 'upcoming', days: diff, label: `${diff}일 남음` }
}

export function isStaffScopedTask(task: Pick<WorkTask, 'assignee'>): boolean {
  return task.assignee === null || task.assignee === 'staff'
}

export function canSeeAllTasksTab(role: Session['role']): boolean {
  return role === 'owner' || role === 'admin'
}

export function canEditTask(task: WorkTask, role: Session['role'], actorName: string): boolean {
  if (task.source !== 'manual' || task.status !== 'open') return false
  if (role === 'owner' || role === 'admin') return true
  return isStaffScopedTask(task) && task.createdBy === actorName
}

export function canCompleteTask(task: WorkTask, role: Session['role']): boolean {
  if (task.status !== 'open') return false
  if (role === 'owner' || role === 'admin') return true
  return isStaffScopedTask(task)
}

export function canCancelTask(task: WorkTask, role: Session['role']): boolean {
  if (task.status !== 'open') return false
  return role === 'owner' || role === 'admin'
}

export function canReopenTask(task: WorkTask, role: Session['role'], actorName: string): boolean {
  if (task.status !== 'done' && task.status !== 'cancelled') return false
  if (role === 'owner' || role === 'admin') return true
  return isStaffScopedTask(task) && task.status === 'done' && task.completedBy === actorName
}

export function isMyOpenTask(task: WorkTask, role: Session['role']): boolean {
  if (task.status !== 'open') return false
  if (role === 'staff') return task.assignee === 'staff' || task.assignee === null
  return task.assignee === 'owner' || task.assignee === null
}

/**
 * 기한순 정렬:
 * 1) 기한 있는 업무 우선, 기한 오름차순(경과 -> 오늘 -> 예정)
 * 2) 기한 없는 업무는 뒤쪽
 */
export function sortTasksByDue(tasks: WorkTask[]): WorkTask[] {
  return [...tasks].sort((a, b) => {
    const aHas = a.dueDate !== null ? 0 : 1
    const bHas = b.dueDate !== null ? 0 : 1
    if (aHas !== bHas) return aHas - bHas
    if (a.dueDate !== null && b.dueDate !== null && a.dueDate !== b.dueDate) {
      return a.dueDate.localeCompare(b.dueDate)
    }
    return 0
  })
}

export function sortClosedTasks(tasks: WorkTask[]): WorkTask[] {
  return [...tasks].sort((a, b) => {
    const aAt = a.completedAt ?? ''
    const bAt = b.completedAt ?? ''
    if (aAt !== bAt) return bAt.localeCompare(aAt)
    const aDue = a.dueDate ?? ''
    const bDue = b.dueDate ?? ''
    return bDue.localeCompare(aDue)
  })
}

export function filterTasksForTab(
  tasks: WorkTask[],
  tab: TaskTab,
  role: Session['role'],
): WorkTask[] {
  if (tab === 'closed') {
    return sortClosedTasks(tasks.filter((t) => t.status === 'done' || t.status === 'cancelled'))
  }
  if (tab === 'all' && canSeeAllTasksTab(role)) {
    return sortTasksByDue(tasks.filter((t) => t.status === 'open'))
  }
  return sortTasksByDue(tasks.filter((t) => isMyOpenTask(t, role)))
}

export function validateTaskDraft(title: string, detail: string, dueDate: string): string | null {
  const trimmedTitle = title.trim()
  if (!trimmedTitle) return '업무 제목을 입력해 주세요.'
  if (trimmedTitle.length > MAX_TASK_TITLE) {
    return `업무 제목은 최대 ${MAX_TASK_TITLE}자까지 입력할 수 있어요.`
  }
  if (detail.trim().length > MAX_TASK_DETAIL) {
    return `업무 상세는 최대 ${MAX_TASK_DETAIL.toLocaleString('ko-KR')}자까지 입력할 수 있어요.`
  }
  const trimmedDue = dueDate.trim()
  if (trimmedDue !== '' && !isValidTaskDate(trimmedDue)) {
    return '기한 날짜 형식을 확인해 주세요.'
  }
  return null
}

const SEVERITY_RANK: Record<string, number> = {
  danger: 0,
  warn: 1,
  info: 2,
}

export function sortAlertsBySeverity(alerts: AlertItem[]): AlertItem[] {
  return [...alerts].sort((a, b) => {
    const ar = SEVERITY_RANK[a.severity] ?? 9
    const br = SEVERITY_RANK[b.severity] ?? 9
    return ar - br
  })
}

export function countAlertsBySeverity(alerts: AlertItem[]): {
  danger: number
  warn: number
  info: number
} {
  let danger = 0
  let warn = 0
  let info = 0
  for (const a of alerts) {
    if (a.severity === 'danger') danger += 1
    else if (a.severity === 'warn') warn += 1
    else info += 1
  }
  return { danger, warn, info }
}

export function resolveAlertNavigation(
  alert: Pick<AlertItem, 'screen' | 'relatedId'>,
): { page: Page; consultBookingId?: string } | null {
  if (!VALID_PAGES.has(alert.screen as Page)) return null
  const page = alert.screen as Page
  if (page === 'consult' && alert.relatedId) {
    return { page: 'consult', consultBookingId: alert.relatedId }
  }
  return { page }
}

export function assigneeLabel(assignee: TaskAssignee): string {
  if (assignee === 'owner') return '대표'
  if (assignee === 'staff') return '직원'
  return '미지정'
}

export function autoSourceLabel(ruleKey: string | null): string {
  if (ruleKey === 'prep') return '자동 · 내일 준비'
  if (ruleKey === 'purchase') return '자동 · 구매 승인'
  if (ruleKey === 'expiry') return '자동 · 소비기한'
  return '자동 생성'
}

export function severityLabel(severity: string): string {
  if (severity === 'danger') return '긴급'
  if (severity === 'warn') return '주의'
  return '안내'
}

export function formatCompletedAt(iso: string | null): string {
  if (!iso) return ''
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (!m) return iso
  return `${m[2]}.${m[3]} ${m[4]}:${m[5]}`
}
