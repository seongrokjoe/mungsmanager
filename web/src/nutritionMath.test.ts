import { describe, expect, it } from 'vitest'
import {
  buildIngredientNutritionPayload,
  calcMacroSumGrams,
  calcMineralSumMg,
  createNutritionDraft,
  formatCaPRatio,
  formatNutrientValue,
  formatPercent,
  groupRecipesById,
  validateNutritionDraft,
  validateQueryMeasure,
  type NutritionDraft,
} from './nutritionMath'
import type { NutritionIngredientRecord } from './nutritionTypes'
import type { Recipe } from './types'

const validDraft = (over: Partial<NutritionDraft> = {}): NutritionDraft => ({
  source: '국가표준식품성분표 10판',
  basis: 'raw',
  energyKcal: '120',
  moistureG: '74',
  proteinG: '22.5',
  fatG: '1.8',
  nfeG: '0.4',
  fiberG: '0.1',
  ashG: '1.2',
  calciumMg: '12',
  phosphorusMg: '210',
  ...over,
})

describe('validateNutritionDraft', () => {
  it('유효한 9개 성분과 출처·기준을 통과시킨다', () => {
    const res = validateNutritionDraft(validDraft())
    expect(res.error).toBeNull()
    expect(res.value).toEqual({
      source: '국가표준식품성분표 10판',
      basis: 'raw',
      per100g: {
        energyKcal: 120,
        moistureG: 74,
        proteinG: 22.5,
        fatG: 1.8,
        nfeG: 0.4,
        fiberG: 0.1,
        ashG: 1.2,
        calciumMg: 12,
        phosphorusMg: 210,
      },
    })
  })

  it('출처 누락이나 200자 초과를 거절한다', () => {
    expect(validateNutritionDraft(validDraft({ source: '   ' })).error).not.toBeNull()
    expect(validateNutritionDraft(validDraft({ source: 'a'.repeat(201) })).error).not.toBeNull()
  })

  it('빈 성분이나 음수는 0으로 채우지 않고 거절한다', () => {
    expect(validateNutritionDraft(validDraft({ fiberG: '' })).error).not.toBeNull()
    expect(validateNutritionDraft(validDraft({ fatG: '-0.1' })).error).not.toBeNull()
  })

  it('에너지 900kcal 초과를 거절한다', () => {
    expect(validateNutritionDraft(validDraft({ energyKcal: '900' })).error).toBeNull()
    expect(validateNutritionDraft(validDraft({ energyKcal: '900.1' })).error).not.toBeNull()
  })

  it('6대 일반성분 합계 100g 경계와 초과를 판별한다', () => {
    // 74 + 22.5 + 1.8 + 0.4 + 0.1 + 1.2 = 100.0
    expect(calcMacroSumGrams(validDraft())).toBe(100)
    expect(validateNutritionDraft(validDraft()).error).toBeNull()
    expect(validateNutritionDraft(validDraft({ nfeG: '0.5' })).error).not.toBeNull()
  })

  it('칼슘+인 합계가 회분×1000mg 경계 이하면 허용하고 초과하면 거절한다', () => {
    // ashG = 1.2 => max 1200mg
    expect(
      validateNutritionDraft(validDraft({ calciumMg: '600', phosphorusMg: '600' })).error,
    ).toBeNull()
    expect(calcMineralSumMg(validDraft({ calciumMg: '600', phosphorusMg: '600' }))).toBe(1200)
    expect(
      validateNutritionDraft(validDraft({ calciumMg: '600.1', phosphorusMg: '600' })).error,
    ).not.toBeNull()
  })
})

describe('validateQueryMeasure', () => {
  it('배수·급여량 범위(0.001~100,000,000)와 소수 셋째 자리 제한을 검증한다', () => {
    expect(validateQueryMeasure('', '급여량', true)).toEqual({ value: null, error: null })
    expect(validateQueryMeasure('', '배수', false).error).not.toBeNull()
    expect(validateQueryMeasure('1.255', '배수', false)).toEqual({ value: 1.255, error: null })
    expect(validateQueryMeasure('0.001', '급여량', true)).toEqual({ value: 0.001, error: null })
    expect(validateQueryMeasure('1.2555', '배수', false).error).not.toBeNull()
    expect(validateQueryMeasure('0', '배수', false).error).not.toBeNull()
    expect(validateQueryMeasure('-1', '급여량', true).error).not.toBeNull()
  })
})

describe('formatters & payload helpers', () => {
  it('null 값은 대시 또는 계산 불가로 표시한다', () => {
    expect(formatNutrientValue(null, 'g')).toBe('—')
    expect(formatNutrientValue(23.456, 'g')).toBe('23.456g')
    expect(formatPercent(null)).toBe('계산 불가')
    expect(formatPercent(41.25)).toBe('41.25%')
    expect(formatCaPRatio(null)).toBe('계산 불가')
    expect(formatCaPRatio(1.35)).toBe('1.35 : 1')
  })

  it('재료 기존 필드를 유지하면서 nutrition만 교체한다', () => {
    const ing: NutritionIngredientRecord = {
      id: 'chicken',
      name: '닭가슴살',
      stock: 850,
      safety: 100,
      incoming: 0,
      packGrams: 1000,
      packPrice: 11900,
      supplier: 'Mungs 축산',
      storage: '냉동',
      loss: 0.05,
      nutrition: null,
    }
    const payload = buildIngredientNutritionPayload(ing, null)
    expect(payload.packPrice).toBe(11900)
    expect(payload.loss).toBe(0.05)
    expect(payload.nutrition).toBeNull()

    const draft = createNutritionDraft(null)
    expect(draft.basis).toBe('raw')
    expect(draft.energyKcal).toBe('')
  })

  it('레시피를 ID별로 묶고 최신 버전 내림차순으로 정렬한다', () => {
    const recipes: Recipe[] = [
      { id: 'r1', version: 1, name: '구버전', method: '', parts: [] },
      { id: 'r1', version: 2, name: '신버전', method: '', parts: [] },
      { id: 'r2', version: 1, name: '다른레시피', method: '', parts: [] },
    ]
    const groups = groupRecipesById(recipes)
    expect(groups).toHaveLength(2)
    expect(groups[0].id).toBe('r1')
    expect(groups[0].latestName).toBe('신버전')
    expect(groups[0].versions.map((v) => v.version)).toEqual([2, 1])
  })
})
