import { describe, expect, it } from 'vitest'
import {
  SCALE_MAX,
  SCALE_MIN,
  WEIGHT_MAX,
  WEIGHT_MIN,
  calcMenuIngredients,
  calcTotalIngredients,
  calcWeightDelta,
  clampScale,
  findFixedRecipe,
  formatSignedGrams,
  formatSignedWon,
  getKstTimeHHmm,
  isValidScale,
  isValidWeight,
  pickDefaultBookingId,
  roundGrams,
  roundWeight,
  suggestScale,
} from './consultMath'
import type { Booking, Ingredient, Menu, Recipe } from './types'

const baseIngredients: Ingredient[] = [
  {
    id: 'chicken',
    name: '닭가슴살',
    stock: 850,
    safety: 100,
    incoming: 0,
    packGrams: 1000,
    packPrice: 11900,
    supplier: 'Mungs 축산',
    storage: '냉동',
  },
  {
    id: 'pumpkin',
    name: '단호박',
    stock: 260,
    safety: 50,
    incoming: 0,
    packGrams: 500,
    packPrice: 3500,
    supplier: '아침 농장',
    storage: '냉장',
  },
  {
    id: 'carrot',
    name: '당근',
    stock: 380,
    safety: 40,
    incoming: 0,
    packGrams: 500,
    packPrice: 2600,
    supplier: '아침 농장',
    storage: '냉장',
  },
]

const baseRecipes: Recipe[] = [
  {
    id: 'chicken-bowl',
    version: 1,
    name: '닭가슴살 단호박 화식',
    method: '',
    parts: [
      { ingredientId: 'chicken', grams: 400 },
      { ingredientId: 'pumpkin', grams: 100 },
      { ingredientId: 'carrot', grams: 50 },
    ],
  },
  {
    id: 'chicken-bowl',
    version: 2,
    name: '닭가슴살 단호박 화식 신버전',
    method: '',
    parts: [{ ingredientId: 'chicken', grams: 500 }],
  },
  {
    id: 'muffin',
    version: 1,
    name: '단호박 한입볼',
    method: '',
    parts: [
      { ingredientId: 'pumpkin', grams: 120 },
      { ingredientId: 'carrot', grams: 20 },
    ],
  },
]

describe('suggestScale (대사체중 비율 배수 제안)', () => {
  it('동일 체중이면 예약 배수를 그대로 제안한다', () => {
    expect(suggestScale(1.5, 4.2, 4.2)).toBe(1.5)
  })

  it('체중 증감에 따라 대사체중 비율을 0.05 단위로 반올림한다', () => {
    // 1.5 * (5.0 / 4.2)^0.75 = 1.7094... -> 1.7
    expect(suggestScale(1.5, 4.2, 5.0)).toBe(1.7)
    // 2 * (5 / 10)^0.75 = 1.1892... -> 1.2
    expect(suggestScale(2, 10, 5)).toBe(1.2)
  })

  it('0.05 반올림 경계값(0.025 미만 내림, 0.025 이상 올림)을 정확히 처리한다', () => {
    expect(suggestScale(1.0249, 10, 10)).toBe(1)
    expect(suggestScale(1.025, 10, 10)).toBe(1.05)
    expect(suggestScale(1.0749, 10, 10)).toBe(1.05)
    expect(suggestScale(1.075, 10, 10)).toBe(1.1)

    // 실제 대사체중 비율 경계: (10.333/10)^0.75 ≈ 1.02487, (10.335/10)^0.75 ≈ 1.02502
    expect(suggestScale(1, 10, 10.333)).toBe(1)
    expect(suggestScale(1, 10, 10.335)).toBe(1.05)
  })

  it('최소(0.05)와 최대(20) 배수 범위로 클램프한다', () => {
    expect(suggestScale(0.1, 100, 0.1)).toBe(SCALE_MIN)
    expect(suggestScale(15, 1, 100)).toBe(SCALE_MAX)
  })

  it('체중이나 예약 배수가 0, 음수, 비유한 숫자면 null을 반환한다', () => {
    expect(suggestScale(1, 0, 5)).toBeNull()
    expect(suggestScale(1, 5, 0)).toBeNull()
    expect(suggestScale(1, -4.2, 5)).toBeNull()
    expect(suggestScale(1, 4.2, -5)).toBeNull()
    expect(suggestScale(0, 4.2, 5)).toBeNull()
    expect(suggestScale(-1, 4.2, 5)).toBeNull()
    expect(suggestScale(1, Number.NaN, 5)).toBeNull()
    expect(suggestScale(1, 5, Number.POSITIVE_INFINITY)).toBeNull()
  })
})

describe('체중·배수·중량 보조 함수', () => {
  it('calcWeightDelta가 변화량(kg, %)과 0 기준 경계를 계산한다', () => {
    expect(calcWeightDelta(4.2, 4.5)).toEqual({ diffKg: 0.3, diffPercent: 7.1 })
    expect(calcWeightDelta(5.0, 4.5)).toEqual({ diffKg: -0.5, diffPercent: -10 })
    expect(calcWeightDelta(6.8, 6.8)).toEqual({ diffKg: 0, diffPercent: 0 })
    expect(calcWeightDelta(0, 4.5)).toEqual({ diffKg: 4.5, diffPercent: null })
    expect(calcWeightDelta(Number.NaN, 4.5)).toEqual({ diffKg: 0, diffPercent: null })
  })

  it('유효 범위 검증과 반올림/클램프 경계가 정확하다', () => {
    expect(isValidScale(SCALE_MIN)).toBe(true)
    expect(isValidScale(SCALE_MAX)).toBe(true)
    expect(isValidScale(0.049)).toBe(false)
    expect(isValidScale(20.01)).toBe(false)
    expect(isValidScale(0)).toBe(false)
    expect(isValidScale(-1)).toBe(false)

    expect(isValidWeight(WEIGHT_MIN)).toBe(true)
    expect(isValidWeight(WEIGHT_MAX)).toBe(true)
    expect(isValidWeight(0.09)).toBe(false)
    expect(isValidWeight(150.1)).toBe(false)
    expect(isValidWeight(0)).toBe(false)
    expect(isValidWeight(-2)).toBe(false)

    expect(roundWeight(0)).toBe(WEIGHT_MIN)
    expect(roundWeight(-3)).toBe(WEIGHT_MIN)
    expect(roundWeight(180)).toBe(WEIGHT_MAX)
    expect(roundWeight(4.26)).toBe(4.3)
    expect(roundWeight(Number.NaN)).toBe(WEIGHT_MIN)

    expect(clampScale(0.01)).toBe(SCALE_MIN)
    expect(clampScale(25)).toBe(SCALE_MAX)
    expect(roundGrams(0.1 + 0.2)).toBe(0.3)
    expect(roundGrams(100 * 1.15)).toBe(115)
    expect(roundGrams(Number.NaN)).toBe(0)
  })
})

describe('calcMenuIngredients & findFixedRecipe (메뉴별 재료량 및 버전 고정)', () => {
  it('예약에 고정된 레시피 버전(v1)으로 1배·예약·현재·증감과 주의 재료를 계산한다', () => {
    const menus: Menu[] = [
      { recipeId: 'chicken-bowl', version: 1, scale: 1.5 },
      { recipeId: 'muffin', version: 1, scale: 0.5 },
    ]
    const calcs = calcMenuIngredients(menus, [2.5, 1], baseRecipes, baseIngredients, ['carrot'])

    expect(calcs[0].recipeName).toBe('닭가슴살 단호박 화식')
    expect(calcs[0].version).toBe(1)
    expect(calcs[0].rows[0]).toMatchObject({
      ingredientId: 'chicken',
      baseGrams: 400,
      bookedGrams: 600,
      currentGrams: 1000,
      deltaGrams: 400,
      isAvoid: false,
    })
    expect(calcs[0].rows[2]).toMatchObject({
      ingredientId: 'carrot',
      isAvoid: true,
    })
  })

  it('레시피 버전이 일치하지 않거나 레시피가 없으면 예외 없이 빈 재료 목록을 반환한다', () => {
    const mismatchMenu: Menu = { recipeId: 'chicken-bowl', version: 99, scale: 1 }
    const missingMenu: Menu = { recipeId: 'unknown-recipe', version: 1, scale: 2 }

    expect(findFixedRecipe(baseRecipes, mismatchMenu)).toBeUndefined()
    expect(findFixedRecipe(baseRecipes, missingMenu)).toBeUndefined()

    const calcs = calcMenuIngredients(
      [mismatchMenu, missingMenu],
      [1.5, 2],
      baseRecipes,
      baseIngredients,
      [],
    )
    expect(calcs[0]).toMatchObject({
      recipeId: 'chicken-bowl',
      version: 99,
      recipeName: 'chicken-bowl',
      rows: [],
      bookedCost: 0,
      currentCost: 0,
    })
    expect(calcs[1]).toMatchObject({
      recipeId: 'unknown-recipe',
      recipeName: 'unknown-recipe',
      rows: [],
      bookedCost: 0,
      currentCost: 0,
    })
  })

  it('잘못된 현재 배수(NaN, 음수)가 들어오면 예약 배수로 폴백한다', () => {
    const menus: Menu[] = [{ recipeId: 'muffin', version: 1, scale: 1 }]
    const calcs = calcMenuIngredients(menus, [Number.NaN], baseRecipes, baseIngredients, [])
    expect(calcs[0].currentScale).toBe(1)
    expect(calcs[0].rows[0].currentGrams).toBe(120)

    const negCalcs = calcMenuIngredients(menus, [-2], baseRecipes, baseIngredients, [])
    expect(negCalcs[0].currentScale).toBe(1)
  })
})

describe('calcTotalIngredients (공통 재료 합산·재고 초과·직원 재료비 숨김)', () => {
  const menus: Menu[] = [
    { recipeId: 'chicken-bowl', version: 1, scale: 1.5 },
    { recipeId: 'muffin', version: 1, scale: 0.5 },
  ]

  it('공통 재료를 합산하고 재고 초과·주의 재료·원가를 계산한다', () => {
    const menuCalcs = calcMenuIngredients(menus, [2.5, 1], baseRecipes, baseIngredients, ['carrot'])
    const total = calcTotalIngredients(menuCalcs, baseIngredients, ['carrot'])

    const pumpkin = total.rows.find((r) => r.ingredientId === 'pumpkin')
    expect(pumpkin).toMatchObject({
      bookedGrams: 210,
      currentGrams: 370,
      deltaGrams: 160,
      stock: 260,
      exceedsStock: true,
      shortageGrams: 110,
    })
    expect(total.avoidWarnings).toEqual(['당근'])
    expect(total.overStockItems.map((i) => i.ingredientId)).toEqual(['chicken', 'pumpkin'])
    expect(total.hasPrice).toBe(true)
    expect(total.currentCost).toBeGreaterThan(total.bookedCost)
    expect(total.deltaCost).toBe(total.currentCost - total.bookedCost)
  })

  it('재고와 합계가 정확히 같으면 재고 초과로 판정하지 않는다', () => {
    const exactStockIngredients = baseIngredients.map((i) =>
      i.id === 'chicken' ? { ...i, stock: 600 } : i,
    )
    const menuCalcs = calcMenuIngredients(
      [{ recipeId: 'chicken-bowl', version: 1, scale: 1.5 }],
      [1.5],
      baseRecipes,
      exactStockIngredients,
      [],
    )
    const total = calcTotalIngredients(menuCalcs, exactStockIngredients, [])
    const chicken = total.rows.find((r) => r.ingredientId === 'chicken')
    expect(chicken?.exceedsStock).toBe(false)
    expect(chicken?.shortageGrams).toBe(0)
  })

  it('packPrice가 0으로 오는 직원 화면에서는 hasPrice가 false이고 원가가 0이다', () => {
    const staffIngredients = baseIngredients.map((i) => ({ ...i, packPrice: 0 }))
    const menuCalcs = calcMenuIngredients(menus, [2.5, 1], baseRecipes, staffIngredients, [])
    const staffTotal = calcTotalIngredients(menuCalcs, staffIngredients, [])

    expect(staffTotal.hasPrice).toBe(false)
    expect(staffTotal.bookedCost).toBe(0)
    expect(staffTotal.currentCost).toBe(0)
    expect(staffTotal.deltaCost).toBe(0)
  })

  it('packGrams가 0이어도 0 나누기 없이 안전하게 처리한다', () => {
    const zeroPackIngredients = baseIngredients.map((i) => ({ ...i, packGrams: 0 }))
    const menuCalcs = calcMenuIngredients(menus, [1, 1], baseRecipes, zeroPackIngredients, [])
    const total = calcTotalIngredients(menuCalcs, zeroPackIngredients, [])

    expect(total.hasPrice).toBe(false)
    expect(total.currentCost).toBe(0)
  })
})

describe('pickDefaultBookingId 및 시간·포맷 유틸리티', () => {
  const bookings: Booking[] = [
    {
      id: 'c1',
      date: '2026-12-18',
      time: '10:30',
      dogId: 'bomi',
      staff: '대표',
      note: '',
      status: 'planned',
      menus: [],
    },
    {
      id: 'c2',
      date: '2026-12-18',
      time: '14:00',
      dogId: 'kong',
      staff: '직원',
      note: '',
      status: 'planned',
      menus: [],
    },
    {
      id: 'c-cancelled',
      date: '2026-12-18',
      time: '12:00',
      dogId: 'tori',
      staff: '대표',
      note: '',
      status: 'cancelled',
      menus: [],
    },
    {
      id: 'c3',
      date: '2026-12-19',
      time: '11:00',
      dogId: 'bori',
      staff: '대표',
      note: '',
      status: 'planned',
      menus: [],
    },
  ]

  it('오늘 예정 수업 중 현재 시각에 가장 가까운 예약을 고르고 취소 건은 제외한다', () => {
    expect(pickDefaultBookingId(bookings, '2026-12-18', '11:00')).toBe('c1')
    expect(pickDefaultBookingId(bookings, '2026-12-18', '12:00')).toBe('c1')
    expect(pickDefaultBookingId(bookings, '2026-12-18', '13:00')).toBe('c2')
  })

  it('preferredBookingId가 존재하면 우선 선택하고 없으면 오늘 예정으로 폴백한다', () => {
    expect(pickDefaultBookingId(bookings, '2026-12-18', '11:00', 'c3')).toBe('c3')
    expect(pickDefaultBookingId(bookings, '2026-12-18', '11:00', 'not-found')).toBe('c1')
  })

  it('오늘 예정 수업이 없으면 빈 문자열을 반환한다', () => {
    expect(pickDefaultBookingId(bookings, '2026-12-20', '11:00')).toBe('')
  })

  it('한국 시각(KST)과 부호 포맷을 올바르게 변환한다', () => {
    expect(getKstTimeHHmm(new Date('2026-12-18T01:30:00Z'))).toBe('10:30')
    expect(getKstTimeHHmm(new Date('2026-12-18T15:05:00Z'))).toBe('00:05')

    const fmt = (v: number) => String(v)
    expect(formatSignedGrams(0, fmt)).toBe('–')
    expect(formatSignedGrams(25, fmt)).toBe('+25g')
    expect(formatSignedGrams(-12.5, fmt)).toBe('-12.5g')

    expect(formatSignedWon(0)).toBe('변동 없음')
    expect(formatSignedWon(1685)).toBe('+1,685원')
    expect(formatSignedWon(-500)).toBe('-500원')
  })
})
