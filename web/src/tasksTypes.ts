import type { Page, Props, State, Workshop } from './types'

export type TaskAssignee = 'owner' | 'staff' | null
export type TaskStatus = 'open' | 'done' | 'cancelled'
export type TaskSource = 'manual' | 'auto'

export interface WorkTask {
  id: string
  title: string
  detail: string
  assignee: TaskAssignee
  dueDate: string | null
  status: TaskStatus
  createdBy: string
  completedBy: string | null
  completedAt: string | null
  bookingId: string | null
  batchId: string | null
  purchaseId: string | null
  lotId: string | null
  source: TaskSource | string
  ruleKey: string | null
  targetId: string | null
}

export type AlertSeverity = 'danger' | 'warn' | 'info'

export interface AlertItem {
  kind: 'task' | 'stockout' | 'expiry' | 'purchase' | 'consultation' | string
  severity: AlertSeverity | string
  title: string
  content: string
  relatedId: string
  screen: string
}

export interface TasksWorkshop extends Workshop {
  tasks?: WorkTask[]
}

export interface TasksState extends State {
  workshop: TasksWorkshop
  alerts?: AlertItem[]
}

export type TasksProps = Props

export interface AlertsPanelProps {
  state: State
  go: (page: Page) => void
  openConsult?: (bookingId: string) => void
  compact?: boolean
  title?: string
}
