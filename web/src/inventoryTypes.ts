import type { Ingredient, Part, Plan, Props, Recipe, Sheet, State, Workshop } from './types'

export interface StockLot {
  id: string
  ingredientId: string
  remaining: number
  receivedAt: string
  expiresAt: string | null
  lotNote: string
}

export type StockMovementKind = 'receive' | 'consume' | 'count' | 'discard' | 'incoming'

export interface StockMovement {
  at: string
  ingredientId: string
  lotId: string | null
  delta: number
  kind: StockMovementKind | string
  reason: string
  note: string
  actor: string
  bookingId: string | null
  batchId: string | null
  purchaseId: string | null
}

export interface StockoutForecast {
  ingredientId: string
  safetyDate: string | null
  stockoutDate: string | null
}

export interface InventoryIngredient extends Ingredient {
  loss?: number
  unassigned?: number
}

export interface InventoryRecipe extends Recipe {
  yield?: number
}

export interface InventorySheet extends Sheet {
  rawParts?: Part[]
  rawByMenu?: Part[][] | null
}

export interface InventoryPlan extends Plan {
  sheets: InventorySheet[]
}

export interface InventoryWorkshop extends Workshop {
  ingredients: InventoryIngredient[]
  recipes: InventoryRecipe[]
  lots?: StockLot[]
  stockMovements?: StockMovement[]
}

export interface InventoryState extends State {
  workshop: InventoryWorkshop
  plan: InventoryPlan
  expiring?: StockLot[]
  recipeWeights?: Record<string, number>
  stockouts?: StockoutForecast[]
}

export type InventoryProps = Props

export const COUNT_REASONS = ['손질 오차', '입고 누락', '폐기 누락', '기타'] as const
export type CountReason = (typeof COUNT_REASONS)[number]
