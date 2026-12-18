import type { Booking, Ingredient, Menu, Recipe } from './types'

export const SCALE_MIN = 0.05
export const SCALE_MAX = 20
export const SCALE_STEP = 0.05
export const QUICK_SCALES = [0.5, 1, 1.5, 2, 3] as const

export const WEIGHT_MIN = 0.1
export const WEIGHT_MAX = 150
export const WEIGHT_STEP = 0.1
export const MAX_NOTE_LENGTH = 20000

export interface MenuIngredientRow {
  ingredientId: string
  name: string
  baseGrams: number
  bookedGrams: number
  currentGrams: number
  deltaGrams: number
  isAvoid: boolean
}

export interface MenuIngredientCalc {
  index: number
  recipeId: string
  version: number
  recipeName: string
  bookedScale: number
  currentScale: number
  rows: MenuIngredientRow[]
  bookedCost: number
  currentCost: number
}

export interface TotalIngredientRow {
  ingredientId: string
  name: string
  bookedGrams: number
  currentGrams: number
  deltaGrams: number
  stock: number
  safety: number
  exceedsStock: boolean
  shortageGrams: number
  isAvoid: boolean
}

export interface TotalIngredientCalc {
  rows: TotalIngredientRow[]
  bookedCost: number
  currentCost: number
  deltaCost: number
  hasPrice: boolean
  avoidWarnings: string[]
  overStockItems: TotalIngredientRow[]
}

export function roundGrams(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Number(value.toFixed(4))
}

export function roundWeight(value: number): number {
  if (!Number.isFinite(value)) return WEIGHT_MIN
  const clamped = Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, value))
  return Number(clamped.toFixed(1))
}

export function clampScale(value: number): number {
  const clamped = Math.min(SCALE_MAX, Math.max(SCALE_MIN, value))
  return Number(clamped.toFixed(2))
}

export function isValidScale(value: number): boolean {
  return Number.isFinite(value) && value >= SCALE_MIN && value <= SCALE_MAX
}

export function isValidWeight(value: number): boolean {
  return Number.isFinite(value) && value >= WEIGHT_MIN && value <= WEIGHT_MAX
}

/**
 * 대사체중 비율 기반 배수 제안 (API_SPEC v2):
 * 제안 배수 = 예약 배수 × (새 체중 / 기준 Dog.Weight)^0.75, 0.05 단위 반올림
 */
export function suggestScale(
  bookedScale: number,
  baseWeight: number,
  nextWeight: number,
): number | null {
  if (
    !Number.isFinite(bookedScale) ||
    !Number.isFinite(baseWeight) ||
    !Number.isFinite(nextWeight) ||
    bookedScale <= 0 ||
    baseWeight <= 0 ||
    nextWeight <= 0
  ) {
    return null
  }
  const raw = bookedScale * Math.pow(nextWeight / baseWeight, 0.75)
  const rounded = Math.round(raw * 20) / 20
  return clampScale(rounded)
}

export function calcWeightDelta(
  baseWeight: number,
  nextWeight: number,
): { diffKg: number; diffPercent: number | null } {
  if (!Number.isFinite(baseWeight) || !Number.isFinite(nextWeight)) {
    return { diffKg: 0, diffPercent: null }
  }
  const diffKg = Number((nextWeight - baseWeight).toFixed(2))
  const diffPercent =
    baseWeight > 0 ? Number((((nextWeight - baseWeight) / baseWeight) * 100).toFixed(1)) : null
  return { diffKg, diffPercent }
}

export function findFixedRecipe(recipes: Recipe[], menu: Pick<Menu, 'recipeId' | 'version'>): Recipe | undefined {
  return recipes.find((r) => r.id === menu.recipeId && r.version === menu.version)
}

export function calcMenuIngredients(
  menus: Menu[],
  currentScales: number[],
  recipes: Recipe[],
  ingredients: Ingredient[],
  avoidIds: string[],
): MenuIngredientCalc[] {
  const ingredientMap = new Map(ingredients.map((i) => [i.id, i]))
  const avoidSet = new Set(avoidIds)

  return menus.map((menu, index) => {
    const recipe = findFixedRecipe(recipes, menu)
    const rawScale = currentScales[index]
    const currentScale = Number.isFinite(rawScale) && rawScale >= 0 ? rawScale : menu.scale

    let bookedCostRaw = 0
    let currentCostRaw = 0

    const rows: MenuIngredientRow[] = (recipe?.parts ?? []).map((part) => {
      const ing = ingredientMap.get(part.ingredientId)
      const baseGrams = roundGrams(part.grams)
      const bookedGrams = roundGrams(part.grams * menu.scale)
      const currentGrams = roundGrams(part.grams * currentScale)
      const deltaGrams = roundGrams(currentGrams - bookedGrams)

      if (ing && ing.packGrams > 0 && ing.packPrice > 0) {
        bookedCostRaw += (bookedGrams * ing.packPrice) / ing.packGrams
        currentCostRaw += (currentGrams * ing.packPrice) / ing.packGrams
      }

      return {
        ingredientId: part.ingredientId,
        name: ing?.name ?? part.ingredientId,
        baseGrams,
        bookedGrams,
        currentGrams,
        deltaGrams,
        isAvoid: avoidSet.has(part.ingredientId),
      }
    })

    return {
      index,
      recipeId: menu.recipeId,
      version: menu.version,
      recipeName: recipe?.name ?? menu.recipeId,
      bookedScale: menu.scale,
      currentScale,
      rows,
      bookedCost: Math.round(bookedCostRaw),
      currentCost: Math.round(currentCostRaw),
    }
  })
}

export function calcTotalIngredients(
  menuCalcs: MenuIngredientCalc[],
  ingredients: Ingredient[],
  avoidIds: string[],
): TotalIngredientCalc {
  const ingredientMap = new Map(ingredients.map((i) => [i.id, i]))
  const avoidSet = new Set(avoidIds)

  const merged = new Map<string, { bookedGrams: number; currentGrams: number }>()
  for (const menu of menuCalcs) {
    for (const row of menu.rows) {
      const prev = merged.get(row.ingredientId)
      if (prev) {
        prev.bookedGrams = roundGrams(prev.bookedGrams + row.bookedGrams)
        prev.currentGrams = roundGrams(prev.currentGrams + row.currentGrams)
      } else {
        merged.set(row.ingredientId, {
          bookedGrams: row.bookedGrams,
          currentGrams: row.currentGrams,
        })
      }
    }
  }

  let bookedCostRaw = 0
  let currentCostRaw = 0
  let hasPrice = false
  const avoidWarnings: string[] = []
  const rows: TotalIngredientRow[] = []

  for (const [ingredientId, sums] of merged.entries()) {
    const ing = ingredientMap.get(ingredientId)
    const name = ing?.name ?? ingredientId
    const stock = ing?.stock ?? 0
    const safety = ing?.safety ?? 0
    const deltaGrams = roundGrams(sums.currentGrams - sums.bookedGrams)
    const exceedsStock = sums.currentGrams > stock
    const shortageGrams = exceedsStock ? roundGrams(sums.currentGrams - stock) : 0
    const isAvoid = avoidSet.has(ingredientId)

    if (isAvoid && sums.currentGrams > 0) {
      avoidWarnings.push(name)
    }

    if (ing && ing.packGrams > 0 && ing.packPrice > 0) {
      hasPrice = true
      bookedCostRaw += (sums.bookedGrams * ing.packPrice) / ing.packGrams
      currentCostRaw += (sums.currentGrams * ing.packPrice) / ing.packGrams
    }

    rows.push({
      ingredientId,
      name,
      bookedGrams: sums.bookedGrams,
      currentGrams: sums.currentGrams,
      deltaGrams,
      stock,
      safety,
      exceedsStock,
      shortageGrams,
      isAvoid,
    })
  }

  const bookedCost = Math.round(bookedCostRaw)
  const currentCost = Math.round(currentCostRaw)

  return {
    rows,
    bookedCost,
    currentCost,
    deltaCost: currentCost - bookedCost,
    hasPrice,
    avoidWarnings,
    overStockItems: rows.filter((r) => r.exceedsStock),
  }
}

export function getKstTimeHHmm(now: Date = new Date()): string {
  const kstMs = now.getTime() + 9 * 60 * 60 * 1000
  const kst = new Date(kstMs)
  const hh = String(kst.getUTCHours()).padStart(2, '0')
  const mm = String(kst.getUTCMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

function toMinutes(timeHHmm: string): number {
  const [h, m] = timeHHmm.split(':').map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0
  return h * 60 + m
}

/**
 * 기본 예약 선택:
 * 1) 외부에서 전달된 preferredBookingId가 존재하면 우선 선택
 * 2) 오늘(today) 예정(planned) 수업 중 현재 시각(nowTimeHHmm)에 가장 가까운 예약
 * 3) 오늘 예정 수업이 없으면 빈 문자열 반환(빈 상태 안내)
 */
export function pickDefaultBookingId(
  bookings: Booking[],
  today: string,
  nowTimeHHmm: string = getKstTimeHHmm(),
  preferredBookingId?: string,
): string {
  if (preferredBookingId && bookings.some((b) => b.id === preferredBookingId)) {
    return preferredBookingId
  }
  const todayPlanned = bookings
    .filter((b) => b.date === today && b.status === 'planned')
    .sort((a, b) => a.time.localeCompare(b.time))

  if (todayPlanned.length === 0) return ''

  const nowMin = toMinutes(nowTimeHHmm)
  let best = todayPlanned[0]
  let bestDiff = Math.abs(toMinutes(best.time) - nowMin)

  for (let i = 1; i < todayPlanned.length; i++) {
    const candidate = todayPlanned[i]
    const diff = Math.abs(toMinutes(candidate.time) - nowMin)
    if (diff < bestDiff) {
      best = candidate
      bestDiff = diff
    }
  }
  return best.id
}

export function formatSignedGrams(delta: number, formatNumber: (v: number) => string): string {
  if (delta === 0) return '–'
  const sign = delta > 0 ? '+' : '-'
  return `${sign}${formatNumber(Math.abs(delta))}g`
}

export function formatSignedWon(delta: number): string {
  if (delta === 0) return '변동 없음'
  const sign = delta > 0 ? '+' : '-'
  return `${sign}${Math.round(Math.abs(delta)).toLocaleString('ko-KR')}원`
}
