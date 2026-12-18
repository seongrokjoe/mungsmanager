import { describe, expect, it } from 'vitest'
import {
  buildFallbackPreview,
  buildPreviewItemsQuery,
  computeExpectedQuantity,
  computeScaleSuggestions,
  daysInclusive,
  defaultScaleForTarget,
  isConfiguredProduct,
  sortProductionRuns,
  validateProductDraft,
  validateRunDraft,
} from './productionMath'
import type { Ingredient, ProductionRun, Recipe, SalesProduct } from './types'

const sampleProducts: SalesProduct[] = [
  {
    id: 'p1',
    name: '단호박 한입볼 6입',
    price: 12000,
    menus: [],
    active: true,
    recipeId: 'muffin',
    unitsPerBatch: 12,
  },
  {
    id: 'p2',
    name: '구버전 제품',
    price: 9000,
    menus: [],
    active: true,
    recipeId: null,
    unitsPerBatch: null,
  },
]

describe('productionMath', () => {
  it('기간 일수와 최대 14일 규칙을 검증한다', () => {
    expect(daysInclusive('2026-12-21', '2026-12-23')).toBe(3)
    expect(daysInclusive('2026-12-21', '2026-12-20')).toBe(0)
    expect(
      validateRunDraft(
        '2026-12-21',
        '2027-01-03',
        '14일 생산',
        [{ productId: 'p1', targetQuantity: 20, scale: 2 }],
        sampleProducts,
      ),
    ).toBeNull()
    expect(
      validateRunDraft(
        '2026-12-21',
        '2027-01-04',
        '15일 초과',
        [{ productId: 'p1', targetQuantity: 20, scale: 2 }],
        sampleProducts,
      ),
    ).not.toBeNull()
  })

  it('0.5배 내림·올림과 정수 올림 제안을 중복 없이 계산한다', () => {
    // target 20, unitsPerBatch 12 => exact 1.666... => halfDown 1.5(18), halfUp 2(24), intUp 2(중복 제거)
    const sug = computeScaleSuggestions(20, 12)
    expect(sug).toEqual([
      { scale: 1.5, quantity: 18 },
      { scale: 2, quantity: 24 },
    ])
    expect(defaultScaleForTarget(20, 12)).toBe(2)

    // target 15, unitsPerBatch 12 => exact 1.25 => halfDown 1(12), halfUp 1.5(18), intUp 2(24)
    expect(computeScaleSuggestions(15, 12)).toEqual([
      { scale: 1, quantity: 12 },
      { scale: 1.5, quantity: 18 },
      { scale: 2, quantity: 24 },
    ])
    expect(computeExpectedQuantity(1.5, 12)).toBe(18)
  })

  it('설정되지 않은 제품과 중복 품목을 거절한다', () => {
    expect(isConfiguredProduct(sampleProducts[0])).toBe(true)
    expect(isConfiguredProduct(sampleProducts[1])).toBe(false)
    expect(
      validateRunDraft(
        '2026-12-21',
        '2026-12-22',
        '생산',
        [{ productId: 'p2', targetQuantity: 10, scale: 1 }],
        sampleProducts,
      ),
    ).not.toBeNull()
    expect(
      validateRunDraft(
        '2026-12-21',
        '2026-12-22',
        '생산',
        [
          { productId: 'p1', targetQuantity: 10, scale: 1 },
          { productId: 'p1', targetQuantity: 5, scale: 0.5 },
        ],
        sampleProducts,
      ),
    ).not.toBeNull()
  })

  it('제품 등록 검증과 미리보기 쿼리 문자열을 생성한다', () => {
    expect(
      validateProductDraft({ name: '한입볼', price: 10000, recipeId: 'muffin', unitsPerBatch: 10 }),
    ).toBeNull()
    expect(
      validateProductDraft({ name: '한입볼', price: 10000, recipeId: 'muffin', unitsPerBatch: 0 }),
    ).not.toBeNull()
    expect(
      buildPreviewItemsQuery([{ productId: 'p1', targetQuantity: 20, scale: 2 }]),
    ).toBe('p1:20:2')
  })

  it('생산 기간을 예정→완료→취소, 시작일 순으로 정렬한다', () => {
    const runs: ProductionRun[] = [
      { id: 'r2', name: '완료', startDate: '2026-12-20', endDate: '2026-12-21', status: 'completed', items: [], note: '' },
      { id: 'r1', name: '예정', startDate: '2026-12-25', endDate: '2026-12-27', status: 'planned', items: [], note: '' },
    ]
    expect(sortProductionRuns(runs).map((r) => r.id)).toEqual(['r1', 'r2'])
  })

  it('로컬 폴백 미리보기에서 직원의 금액을 0으로 숨긴다', () => {
    const recipes: Recipe[] = [
      { id: 'muffin', version: 1, name: '한입볼', method: '', parts: [{ ingredientId: 'pumpkin', grams: 100 }] },
    ]
    const ingredients: Ingredient[] = [
      { id: 'pumpkin', name: '단호박', stock: 50, safety: 20, incoming: 0, packGrams: 500, packPrice: 3500, supplier: '농장', storage: '냉장', category: 'vegetable' },
    ]
    const ownerPreview = buildFallbackPreview(
      [{ productId: 'p1', targetQuantity: 20, scale: 2 }],
      sampleProducts,
      recipes,
      ingredients,
      false,
    )
    const staffPreview = buildFallbackPreview(
      [{ productId: 'p1', targetQuantity: 20, scale: 2 }],
      sampleProducts,
      recipes,
      ingredients,
      true,
    )
    expect(ownerPreview.items[0].expectedQuantity).toBe(24)
    expect(ownerPreview.items[0].surplus).toBe(4)
    expect(ownerPreview.needs[0].category).toBe('vegetable')
    expect(ownerPreview.needs[0].shortage).toBe(170)
    expect(ownerPreview.amount).toBe(3500)
    expect(staffPreview.cost).toBe(0)
    expect(staffPreview.amount).toBe(0)
  })
})
