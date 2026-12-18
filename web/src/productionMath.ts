import type {
  Ingredient,
  ProductionRun,
  Recipe,
  RunPreview,
  RunPreviewItem,
  SalesProduct,
} from './types'
import { categoryOf } from './categories'

export const MAX_RUN_DAYS = 14
export const MAX_RUN_ITEMS = 10
export const MAX_UNITS_PER_BATCH = 100_000
export const MAX_TARGET_QUANTITY = 100_000
export const MIN_RUN_SCALE = 0.001
export const MAX_RUN_SCALE = 10_000

export interface ScaleSuggestion {
  scale: number
  quantity: number
}

export interface RunDraftItem {
  productId: string
  targetQuantity: number
  scale: number
}

export function daysInclusive(startDate: string, endDate: string): number {
  if (!startDate || !endDate) return 0
  const s = Date.parse(startDate + 'T00:00:00Z')
  const e = Date.parse(endDate + 'T00:00:00Z')
  if (!Number.isFinite(s) || !Number.isFinite(e)) return 0
  return Math.round((e - s) / 86_400_000) + 1
}

export function isConfiguredProduct(product: SalesProduct): boolean {
  return Boolean(
    product.recipeId &&
      product.unitsPerBatch != null &&
      Number.isInteger(product.unitsPerBatch) &&
      product.unitsPerBatch >= 1,
  )
}

export function computeExpectedQuantity(scale: number, unitsPerBatch: number): number {
  if (!Number.isFinite(scale) || !Number.isFinite(unitsPerBatch) || scale <= 0 || unitsPerBatch <= 0) {
    return 0
  }
  return Math.floor(scale * unitsPerBatch + 1e-9)
}

export function computeScaleSuggestions(
  targetQuantity: number,
  unitsPerBatch: number,
): ScaleSuggestion[] {
  if (targetQuantity <= 0 || unitsPerBatch <= 0) return []
  const exact = targetQuantity / unitsPerBatch
  const halfDown = Math.floor(exact * 2) / 2
  const halfUp = Math.ceil(exact * 2 - 1e-9) / 2
  const intUp = Math.ceil(exact - 1e-9)

  const seen = new Set<number>()
  const result: ScaleSuggestion[] = []
  for (const s of [halfDown, halfUp, intUp]) {
    const rounded = Math.round(s * 1000) / 1000
    if (rounded > 0 && !seen.has(rounded)) {
      seen.add(rounded)
      result.push({
        scale: rounded,
        quantity: computeExpectedQuantity(rounded, unitsPerBatch),
      })
    }
  }
  return result
}

export function defaultScaleForTarget(targetQuantity: number, unitsPerBatch: number): number {
  if (targetQuantity <= 0 || unitsPerBatch <= 0) return 1
  const halfUp = Math.ceil((targetQuantity / unitsPerBatch) * 2 - 1e-9) / 2
  return Math.max(0.5, Math.round(halfUp * 1000) / 1000)
}

export function buildPreviewItemsQuery(items: RunDraftItem[]): string {
  return items
    .map((item) => `${item.productId}:${item.targetQuantity}:${item.scale}`)
    .join(',')
}

export function validateRunDraft(
  startDate: string,
  endDate: string,
  name: string,
  items: RunDraftItem[],
  products: SalesProduct[],
): string | null {
  if (!startDate || !endDate) return '시작일과 종료일을 입력해 주세요.'
  const days = daysInclusive(startDate, endDate)
  if (days < 1) return '종료일은 시작일 이후로 선택해 주세요.'
  if (days > MAX_RUN_DAYS) return `생산 기간은 최대 ${MAX_RUN_DAYS}일까지 등록할 수 있어요.`
  if (name.trim().length > 60) return '생산 기간 이름은 최대 60자까지 입력할 수 있어요.'
  if (items.length < 1 || items.length > MAX_RUN_ITEMS) {
    return `생산 품목은 1~${MAX_RUN_ITEMS}개까지 선택할 수 있어요.`
  }
  const seen = new Set<string>()
  for (let i = 0; i < items.length; i++) {
    const row = items[i]
    const n = i + 1
    if (!row.productId) return `${n}번째 품목의 제품을 선택해 주세요.`
    if (seen.has(row.productId)) return '같은 제품을 중복해서 넣을 수 없어요.'
    seen.add(row.productId)
    const prod = products.find((p) => p.id === row.productId)
    if (!prod || !prod.active || !isConfiguredProduct(prod)) {
      return `${n}번째 제품은 레시피와 1배당 생산 개수가 설정된 활성 제품이어야 해요.`
    }
    if (!Number.isInteger(row.targetQuantity) || row.targetQuantity < 1 || row.targetQuantity > MAX_TARGET_QUANTITY) {
      return `${n}번째 목표 수량은 1~${MAX_TARGET_QUANTITY.toLocaleString('ko-KR')} 정수로 입력해 주세요.`
    }
    if (!Number.isFinite(row.scale) || row.scale < MIN_RUN_SCALE || row.scale > MAX_RUN_SCALE) {
      return `${n}번째 배수는 ${MIN_RUN_SCALE}~${MAX_RUN_SCALE.toLocaleString('ko-KR')} 범위로 입력해 주세요.`
    }
  }
  return null
}

export function validateProductDraft(draft: {
  name: string
  price: number
  recipeId: string
  unitsPerBatch: number
}): string | null {
  const name = draft.name.trim()
  if (!name || name.length > 60) return '제품명은 1~60자로 입력해 주세요.'
  if (!Number.isInteger(draft.price) || draft.price < 0 || draft.price > 1_000_000_000) {
    return '판매가는 0원 이상 10억 원 이하의 정수로 입력해 주세요.'
  }
  if (!draft.recipeId) return '연결할 레시피를 선택해 주세요.'
  if (
    !Number.isInteger(draft.unitsPerBatch) ||
    draft.unitsPerBatch < 1 ||
    draft.unitsPerBatch > MAX_UNITS_PER_BATCH
  ) {
    return `1배당 생산 개수는 1~${MAX_UNITS_PER_BATCH.toLocaleString('ko-KR')} 정수로 입력해 주세요.`
  }
  return null
}

export function latestRecipes(recipes: Recipe[]): Recipe[] {
  return recipes.filter(
    (r) => !recipes.some((other) => other.id === r.id && other.version > r.version),
  )
}

export function sortProductionRuns(runs: ProductionRun[]): ProductionRun[] {
  const order: Record<string, number> = { planned: 0, completed: 1, cancelled: 2 }
  return [...runs].sort((a, b) => {
    const sa = order[a.status] ?? 9
    const sb = order[b.status] ?? 9
    if (sa !== sb) return sa - sb
    if (a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate)
    return a.id.localeCompare(b.id)
  })
}

export function formatRunRange(startDate: string, endDate: string): string {
  const s = startDate.slice(5).replace('-', '.')
  const e = endDate.slice(5).replace('-', '.')
  const days = daysInclusive(startDate, endDate)
  return startDate === endDate ? `${s} (1일)` : `${s} ~ ${e} (${days}일)`
}

/**
 * v11 서버 /api/production/preview가 아직 배포되지 않았을 때 화면이 깨지지 않도록
 * 동일한 계약 형태의 미리보기를 로컬 계산으로 제공한다.
 */
export function buildFallbackPreview(
  items: RunDraftItem[],
  products: SalesProduct[],
  recipes: Recipe[],
  ingredients: Ingredient[],
  hidePrice: boolean,
): RunPreview {
  const newest = latestRecipes(recipes)
  const ingMap = new Map(ingredients.map((i) => [i.id, i]))
  const previewItems: RunPreviewItem[] = []
  const partTotals = new Map<string, number>()
  const rawTotals = new Map<string, number>()

  for (const row of items) {
    const prod = products.find((p) => p.id === row.productId)
    if (!prod || !prod.recipeId || !prod.unitsPerBatch) continue
    const recipe = newest.find((r) => r.id === prod.recipeId)
    if (!recipe) continue
    const units = prod.unitsPerBatch
    const exactScale = Math.round((row.targetQuantity / units) * 1000) / 1000
    const expectedQuantity = computeExpectedQuantity(row.scale, units)
    const surplus = expectedQuantity - row.targetQuantity
    previewItems.push({
      productId: prod.id,
      recipeId: recipe.id,
      version: recipe.version,
      unitsPerBatch: units,
      targetQuantity: row.targetQuantity,
      scale: row.scale,
      expectedQuantity,
      producedQuantity: null,
      surplus,
      exactScale,
      suggestions: computeScaleSuggestions(row.targetQuantity, units),
    })
    for (const part of recipe.parts) {
      const net = part.grams * row.scale
      const ing = ingMap.get(part.ingredientId)
      const loss = ing?.loss ?? 0
      const raw = loss > 0 && loss < 1 ? net / (1 - loss) : net
      partTotals.set(part.ingredientId, (partTotals.get(part.ingredientId) ?? 0) + net)
      rawTotals.set(part.ingredientId, (rawTotals.get(part.ingredientId) ?? 0) + raw)
    }
  }

  let cost = 0
  let amount = 0
  const parts = Array.from(partTotals.entries()).map(([ingredientId, grams]) => ({
    ingredientId,
    grams: Math.round(grams * 1000) / 1000,
  }))
  const rawParts = Array.from(rawTotals.entries()).map(([ingredientId, grams]) => ({
    ingredientId,
    grams: Math.round(grams * 1000) / 1000,
  }))
  const needs = rawParts.map(({ ingredientId, grams: required }) => {
    const ing = ingMap.get(ingredientId)
    const stock = ing?.stock ?? 0
    const incoming = ing?.incoming ?? 0
    const safety = ing?.safety ?? 0
    const shortage = Math.max(0, Math.round((required + safety - stock - incoming) * 1000) / 1000)
    if (!hidePrice && ing && ing.packGrams > 0) {
      cost += (required / ing.packGrams) * ing.packPrice
      if (shortage > 0) {
        amount += Math.ceil(shortage / ing.packGrams) * ing.packPrice
      }
    }
    return {
      ingredientId,
      category: categoryOf(ing),
      required,
      stock,
      incoming,
      reservedBefore: 0,
      shortage,
    }
  })

  return {
    items: previewItems,
    sheet: { parts, rawParts, cost: hidePrice ? 0 : Math.round(cost) },
    needs,
    cost: hidePrice ? 0 : Math.round(cost),
    amount: hidePrice ? 0 : Math.round(amount),
  }
}
