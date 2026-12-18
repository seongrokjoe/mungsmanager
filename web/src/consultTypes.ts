import type { Props, Workshop } from './types'

export type SummarySource = '' | 'rule' | 'ai'

export interface Consultation {
  id: string
  bookingId: string
  notes: string
  weight: number | null
  previousWeight?: number | null
  summary: string
  summarySource: SummarySource | string
  actor: string
  updatedAt: string
}

export interface WeightLog {
  dogId: string
  date: string
  kg: number
  source: 'consultation' | 'profile' | string
  actor: string
}

export interface ConsultWorkshop extends Workshop {
  consultations?: Consultation[]
  weightLogs?: WeightLog[]
}

export interface ConsultProps extends Props {
  bookingId?: string
}
