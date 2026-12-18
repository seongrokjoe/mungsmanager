import { categoryLabels, categoryOf, categoryOrder } from './categories'
import type { Ingredient, IngredientCategory, Need } from './types'

export type StockStatus = 'shortage' | 'low' | 'ok'

export const stockStatusLabels: Record<StockStatus, string> = {
  shortage: '부족',
  low: '부족 예상',
  ok: '여유',
}

export const stockStatusOrder: Record<StockStatus, number> = {
  shortage: 0,
  low: 1,
  ok: 2,
}

/**
 * 계약 v11 재고 상태 판정 순서:
 * 1) 부족: stock < required (보유량만으로 기간 소요량 부족)
 * 2) 부족 예상: stock + incoming < required + safety
 * 3) 여유: 그 외
 */
export function classifyStockStatus(
  stock: number,
  required: number,
  incoming: number,
  safety: number,
): StockStatus {
  if (stock < required) return 'shortage'
  if (stock + incoming < required + safety) return 'low'
  return 'ok'
}

export interface InventoryForecastRow {
  ingredient: Ingredient
  category: IngredientCategory
  required: number
  status: StockStatus
}

export interface InventoryForecastGroup {
  category: IngredientCategory
  label: string
  rows: InventoryForecastRow[]
}

export interface InventoryForecastResult {
  rows: InventoryForecastRow[]
  groups: InventoryForecastGroup[]
  shortageCount: number
  lowCount: number
  okCount: number
}

export function buildInventoryForecast(
  ingredients: Ingredient[],
  needs: Pick<Need, 'ingredientId' | 'required'>[],
): InventoryForecastResult {
  const needMap = new Map<string, number>()
  for (const n of needs) {
    needMap.set(n.ingredientId, n.required)
  }

  let shortageCount = 0
  let lowCount = 0
  let okCount = 0

  const rows: InventoryForecastRow[] = ingredients.map((ingredient) => {
    const required = needMap.get(ingredient.id) ?? 0
    const status = classifyStockStatus(
      ingredient.stock,
      required,
      ingredient.incoming,
      ingredient.safety,
    )
    if (status === 'shortage') shortageCount += 1
    else if (status === 'low') lowCount += 1
    else okCount += 1

    return {
      ingredient,
      category: categoryOf(ingredient),
      required,
      status,
    }
  })

  const groups = groupForecastRows(rows)
  return { rows, groups, shortageCount, lowCount, okCount }
}

export function groupForecastRows(rows: InventoryForecastRow[]): InventoryForecastGroup[] {
  return categoryOrder
    .map((category) => ({
      category,
      label: categoryLabels[category],
      rows: rows.filter((r) => r.category === category),
    }))
    .filter((g) => g.rows.length > 0)
}
