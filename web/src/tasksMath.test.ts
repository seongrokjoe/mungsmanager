import { describe, expect, it } from 'vitest'
import {
  assigneeLabel,
  autoSourceLabel,
  canCancelTask,
  canCompleteTask,
  canEditTask,
  canReopenTask,
  canSeeAllTasksTab,
  classifyDueDate,
  countAlertsBySeverity,
  filterTasksForTab,
  formatCompletedAt,
  resolveAlertNavigation,
  sortAlertsBySeverity,
  sortTasksByDue,
  validateTaskDraft,
} from './tasksMath'
import type { AlertItem, WorkTask } from './tasksTypes'

const baseTask = (overrides: Partial<WorkTask> = {}): WorkTask => ({
  id: 't1',
  title: '테스트 업무',
  detail: '',
  assignee: 'staff',
  dueDate: '2026-12-18',
  status: 'open',
  createdBy: '직원',
  completedBy: null,
  completedAt: null,
  bookingId: null,
  batchId: null,
  purchaseId: null,
  lotId: null,
  source: 'manual',
  ruleKey: null,
  targetId: null,
  ...overrides,
})

describe('업무 기한 분류 및 정렬', () => {
  it('기한 경과, 오늘 마감, 예정, 기한 없음을 정확히 분류한다', () => {
    expect(classifyDueDate('2026-12-18', '2026-12-16')).toEqual({
      status: 'overdue',
      days: -2,
      label: '2일 경과',
    })
    expect(classifyDueDate('2026-12-18', '2026-12-18')).toEqual({
      status: 'today',
      days: 0,
      label: '오늘 마감',
    })
    expect(classifyDueDate('2026-12-18', '2026-12-20')).toEqual({
      status: 'upcoming',
      days: 2,
      label: '2일 남음',
    })
    expect(classifyDueDate('2026-12-18', null)).toEqual({
      status: 'none',
      days: null,
      label: '기한 없음',
    })
  })

  it('기한이 있는 업무를 기한 오름차순으로 두고 기한 없는 업무를 뒤에 배치한다', () => {
    const tasks = [
      baseTask({ id: 'no-due', dueDate: null }),
      baseTask({ id: 'later', dueDate: '2026-12-21' }),
      baseTask({ id: 'overdue', dueDate: '2026-12-16' }),
      baseTask({ id: 'today', dueDate: '2026-12-18' }),
    ]
    expect(sortTasksByDue(tasks).map((t) => t.id)).toEqual([
      'overdue',
      'today',
      'later',
      'no-due',
    ])
  })
})

describe('역할별 업무 권한 및 탭 필터', () => {
  it('전체 탭은 대표와 관리자만 볼 수 있다', () => {
    expect(canSeeAllTasksTab('owner')).toBe(true)
    expect(canSeeAllTasksTab('admin')).toBe(true)
    expect(canSeeAllTasksTab('staff')).toBe(false)
  })

  it('수정은 진행 중인 수동 업무만 가능하며 직원은 본인이 만든 직원/미지정 업무만 가능하다', () => {
    const staffOwn = baseTask({ assignee: 'staff', createdBy: '직원' })
    const ownerCreatedForStaff = baseTask({ assignee: 'staff', createdBy: '대표' })
    const autoTask = baseTask({ source: 'auto', ruleKey: 'prep', createdBy: '시스템' })
    const doneTask = baseTask({ status: 'done' })

    expect(canEditTask(staffOwn, 'staff', '직원')).toBe(true)
    expect(canEditTask(ownerCreatedForStaff, 'staff', '직원')).toBe(false)
    expect(canEditTask(ownerCreatedForStaff, 'owner', '대표')).toBe(true)
    expect(canEditTask(autoTask, 'owner', '대표')).toBe(false)
    expect(canEditTask(doneTask, 'owner', '대표')).toBe(false)
  })

  it('취소는 대표와 관리자만 가능하고 완료/재개 권한이 서버 규칙과 일치한다', () => {
    const openStaff = baseTask({ assignee: 'staff', status: 'open' })
    const openOwner = baseTask({ assignee: 'owner', status: 'open' })
    const doneByStaff = baseTask({ status: 'done', assignee: 'staff', completedBy: '직원' })
    const doneByOwner = baseTask({ status: 'done', assignee: 'staff', completedBy: '대표' })
    const cancelledTask = baseTask({ status: 'cancelled', assignee: 'staff' })

    expect(canCancelTask(openStaff, 'staff')).toBe(false)
    expect(canCancelTask(openStaff, 'owner')).toBe(true)
    expect(canCancelTask(openStaff, 'admin')).toBe(true)

    expect(canCompleteTask(openStaff, 'staff')).toBe(true)
    expect(canCompleteTask(openOwner, 'staff')).toBe(false)
    expect(canCompleteTask(openOwner, 'owner')).toBe(true)

    expect(canReopenTask(doneByStaff, 'staff', '직원')).toBe(true)
    expect(canReopenTask(doneByOwner, 'staff', '직원')).toBe(false)
    expect(canReopenTask(cancelledTask, 'staff', '직원')).toBe(false)
    expect(canReopenTask(cancelledTask, 'owner', '대표')).toBe(true)
    expect(canReopenTask(doneByStaff, 'admin', '관리자')).toBe(true)
  })

  it('탭별로 내 업무/전체/완료·취소를 정확히 필터링한다', () => {
    const list = [
      baseTask({ id: 'o1', assignee: 'owner', status: 'open', dueDate: '2026-12-19' }),
      baseTask({ id: 's1', assignee: 'staff', status: 'open', dueDate: '2026-12-18' }),
      baseTask({ id: 'u1', assignee: null, status: 'open', dueDate: '2026-12-17' }),
      baseTask({ id: 'd1', status: 'done', completedAt: '2026-12-18T11:00:00+09:00' }),
      baseTask({ id: 'x1', status: 'cancelled', completedAt: null, dueDate: '2026-12-16' }),
    ]
    expect(filterTasksForTab(list, 'mine', 'owner').map((t) => t.id)).toEqual(['u1', 'o1'])
    expect(filterTasksForTab(list, 'mine', 'staff').map((t) => t.id)).toEqual(['u1', 's1'])
    expect(filterTasksForTab(list, 'all', 'owner').map((t) => t.id)).toEqual(['u1', 's1', 'o1'])
    expect(filterTasksForTab(list, 'closed', 'owner').map((t) => t.id)).toEqual(['d1', 'x1'])
  })
})

describe('입력 검증과 알림 정렬·이동', () => {
  it('제목·상세·기한 날짜를 검증한다', () => {
    expect(validateTaskDraft('소분 용기 확인', '10개 준비', '2026-12-18')).toBeNull()
    expect(validateTaskDraft('   ', '', '')).not.toBeNull()
    expect(validateTaskDraft('a'.repeat(101), '', '')).not.toBeNull()
    expect(validateTaskDraft('제목', 'a'.repeat(2001), '')).not.toBeNull()
    expect(validateTaskDraft('제목', '', '2026-02-30')).not.toBeNull()
  })

  it('알림을 심각도순(danger -> warn -> info)으로 정렬하고 건수를 집계한다', () => {
    const alerts: AlertItem[] = [
      { kind: 'consultation', severity: 'info', title: '상담 노트 미작성', content: '10:30 봄이', relatedId: 'class-1', screen: 'consult' },
      { kind: 'expiry', severity: 'warn', title: '소비기한 임박', content: '닭가슴살', relatedId: 'lot-1', screen: 'stock' },
      { kind: 'task', severity: 'danger', title: '업무 기한 경과', content: '확인', relatedId: 't1', screen: 'tasks' },
    ]
    const sorted = sortAlertsBySeverity(alerts)
    expect(sorted.map((a) => a.severity)).toEqual(['danger', 'warn', 'info'])
    expect(countAlertsBySeverity(alerts)).toEqual({ danger: 1, warn: 1, info: 1 })
  })

  it('알림 이동 대상이 consult이면 bookingId를 함께 반환하고 유효하지 않은 screen은 null이다', () => {
    expect(resolveAlertNavigation({ screen: 'consult', relatedId: 'class-2' })).toEqual({
      page: 'consult',
      consultBookingId: 'class-2',
    })
    expect(resolveAlertNavigation({ screen: 'shopping', relatedId: 'p1' })).toEqual({
      page: 'shopping',
    })
    expect(resolveAlertNavigation({ screen: 'unknown', relatedId: 'x' })).toBeNull()
  })

  it('라벨과 완료 시각 포맷을 변환한다', () => {
    expect(assigneeLabel('owner')).toBe('대표')
    expect(assigneeLabel('staff')).toBe('직원')
    expect(assigneeLabel(null)).toBe('미지정')
    expect(autoSourceLabel('prep')).toBe('자동 · 내일 준비')
    expect(autoSourceLabel('purchase')).toBe('자동 · 구매 승인')
    expect(autoSourceLabel('expiry')).toBe('자동 · 소비기한')
    expect(formatCompletedAt('2026-12-18T14:35:00+09:00')).toBe('12.18 14:35')
  })
})
