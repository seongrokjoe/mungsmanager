import type { Dog, Owner } from './types'

export type DogSex = 'male' | 'female' | 'unknown'
export type DogActivity = 'low' | 'normal' | 'high'

export interface DogClassMenu {
  recipeId: string
  version: number
  name: string
  scale: number
}

export interface DogClassHistory {
  bookingId: string
  date: string
  time: string
  status: string
  completed: boolean
  menus: DogClassMenu[]
}

export interface DogConsultHistory {
  bookingId: string
  date: string
  summary: string
  summarySource: string
  updatedAt: string
}

export interface DogWeightLog {
  dogId: string
  date: string
  kg: number
  source: string
  actor: string
}

export interface RecipeFrequencyItem {
  recipeId: string
  name: string
  count: number
}

export interface DogHistoryResponse {
  classes: DogClassHistory[]
  consultations: DogConsultHistory[]
  weightLogs: DogWeightLog[]
  recipeFrequency: RecipeFrequencyItem[]
}

export interface ClassifiedWarnings {
  allergies: string[]
  avoids: string[]
  hasMedical: boolean
}

export interface WeightChartPoint {
  x: number
  y: number
  kg: number
  date: string
  source: string
}

export interface WeightChartModel {
  points: WeightChartPoint[]
  polyline: string
  minKg: number
  maxKg: number
  targetY: number | null
  targetKg: number | null
}

export type { Dog, Owner }
