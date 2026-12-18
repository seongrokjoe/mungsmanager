import { describe, expect, it } from 'vitest'
import {
  buildInventoryForecast,
  classifyStockStatus,
  groupForecastRows,
  stockStatusLabels,
} from './inventoryForecast'
import type { Ingredient } from './types'

function makeIngredient(overrides: Partial<Ingredient> & { id: string; name: string }): Ingredient {
  return {
    stock: 0,
    safety: 0,
    incoming: 0,
    packGrams: 1000,
    packPrice: 10000,
    supplier: '테스트',
    storage: '냉장',
    ...overrides,
  }
}

describe('classifyStockStatus', () => {
  it('보유량이 기간 소요량보다 적으면 입고 예정이 많아도 부족으로 판정한다', () => {
    expect(classifyStockStatus(400, 500, 2000, 0)).toBe('shortage')
    expect(classifyStockStatus(0, 0.001, 100, 0)).toBe('shortage')
  })

  it('보유량이 기간 소요량 이상이지만 보유+입고 예정이 소요+안전재고보다 적으면 부족 예상이다', () => {
    expect(classifyStockStatus(500, 500, 0, 100)).toBe('low')
    expect(classifyStockStatus(500, 400, 50, 200)).toBe('low')
    expect(classifyStockStatus(0, 0, 0, 50)).toBe('low')
  })

  it('경계값(보유 === 소요, 보유+입고 === 소요+안전재고)은 여유로 판정한다', () => {
    expect(classifyStockStatus(500, 500, 0, 0)).toBe('ok')
    expect(classifyStockStatus(500, 400, 100, 200)).toBe('ok')
    expect(classifyStockStatus(0, 0, 0, 0)).toBe('ok')
  })
})

describe('buildInventoryForecast', () => {
  it('재료 분류(미지정 시 기타)별로 묶고 부족·부족 예상·여유 개수를 집계한다', () => {
    const ingredients: Ingredient[] = [
      makeIngredient({ id: 'i1', name: '닭가슴살', category: 'meat', stock: 300, incoming: 1000, safety: 200 }),
      makeIngredient({ id: 'i2', name: '당근', category: 'vegetable', stock: 500, incoming: 0, safety: 300 }),
      makeIngredient({ id: 'i3', name: '현미', category: 'grain', stock: 1000, incoming: 0, safety: 200 }),
      makeIngredient({ id: 'i4', name: '올리브유', stock: 200, incoming: 0, safety: 50 }), // category 생략 -> other
    ]
    const needs = [
      { ingredientId: 'i1', required: 500 }, // 300 < 500 -> shortage
      { ingredientId: 'i2', required: 400 }, // 500 >= 400, 500 < 700 -> low
      { ingredientId: 'i3', required: 300 }, // 1000 >= 500 -> ok
    ]

    const result = buildInventoryForecast(ingredients, needs)

    expect(result.shortageCount).toBe(1)
    expect(result.lowCount).toBe(1)
    expect(result.okCount).toBe(2)
    expect(result.groups.map((g) => g.category)).toEqual(['meat', 'vegetable', 'grain', 'other'])
    expect(result.groups[3].label).toBe('기타')
    expect(result.rows.find((r) => r.ingredient.id === 'i4')?.required).toBe(0)
    expect(result.rows.find((r) => r.ingredient.id === 'i4')?.status).toBe('ok')
    expect(stockStatusLabels.shortage).toBe('부족')
    expect(stockStatusLabels.low).toBe('부족 예상')
    expect(stockStatusLabels.ok).toBe('여유')
  })

  it('빈 분류는 그룹에서 제외한다', () => {
    const ingredients: Ingredient[] = [
      makeIngredient({ id: 'i1', name: '닭가슴살', category: 'meat', stock: 100, safety: 50 }),
    ]
    const result = buildInventoryForecast(ingredients, [])
    expect(result.groups).toHaveLength(1)
    expect(result.groups[0].category).toBe('meat')
    expect(groupForecastRows([])).toEqual([])
  })
})
