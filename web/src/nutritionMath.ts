import type { Recipe } from './types'
import type {
  IngredientNutrition,
  Nutrients,
  NutritionBasis,
  NutritionIngredientRecord,
} from './nutritionTypes'

export const MAX_SOURCE_LENGTH = 200
export const MAX_ENERGY_KCAL = 900
export const MIN_MEASURE = 0.001
export const MAX_MEASURE = 100_000_000

const DECIMAL3_RE = /^\d+(?:\.\d{1,3})?$/

export interface NutrientMeta {
  key: keyof Nutrients
  label: string
  unit: string
}

export const NUTRIENT_ROWS: readonly NutrientMeta[] = [
  { key: 'energyKcal', label: '에너지', unit: 'kcal' },
  { key: 'moistureG', label: '수분', unit: 'g' },
  { key: 'proteinG', label: '조단백', unit: 'g' },
  { key: 'fatG', label: '조지방', unit: 'g' },
  { key: 'nfeG', label: '가용무질소물 (NFE)', unit: 'g' },
  { key: 'fiberG', label: '조섬유', unit: 'g' },
  { key: 'ashG', label: '회분', unit: 'g' },
  { key: 'calciumMg', label: '칼슘', unit: 'mg' },
  { key: 'phosphorusMg', label: '인', unit: 'mg' },
] as const

export interface NutritionDraft {
  source: string
  basis: NutritionBasis
  energyKcal: string
  moistureG: string
  proteinG: string
  fatG: string
  nfeG: string
  fiberG: string
  ashG: string
  calciumMg: string
  phosphorusMg: string
}

export interface RecipeGroup {
  id: string
  latestName: string
  versions: Recipe[]
}

const fmt3 = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 3 })
const fmt2 = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 })

export function formatNutrientValue(
  value: number | null | undefined,
  unit: string,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return `${fmt3.format(value)}${unit}`
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '계산 불가'
  return `${fmt2.format(value)}%`
}

export function formatCaPRatio(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '계산 불가'
  return `${fmt2.format(value)} : 1`
}

export function basisLabel(basis: string): string {
  if (basis === 'raw') return '생재료 (raw)'
  if (basis === 'cooked') return '조리됨 (cooked)'
  return basis
}

export function createNutritionDraft(
  nutrition: IngredientNutrition | null | undefined,
): NutritionDraft {
  if (!nutrition) {
    return {
      source: '',
      basis: 'raw',
      energyKcal: '',
      moistureG: '',
      proteinG: '',
      fatG: '',
      nfeG: '',
      fiberG: '',
      ashG: '',
      calciumMg: '',
      phosphorusMg: '',
    }
  }
  const p = nutrition.per100g
  return {
    source: nutrition.source,
    basis: nutrition.basis === 'cooked' ? 'cooked' : 'raw',
    energyKcal: String(p.energyKcal),
    moistureG: p.moistureG === null ? '' : String(p.moistureG),
    proteinG: String(p.proteinG),
    fatG: String(p.fatG),
    nfeG: String(p.nfeG),
    fiberG: String(p.fiberG),
    ashG: String(p.ashG),
    calciumMg: String(p.calciumMg),
    phosphorusMg: String(p.phosphorusMg),
  }
}

export function validateQueryMeasure(
  raw: string,
  label: string,
  optional: boolean,
): { value: number | null; error: string | null } {
  const trimmed = raw.trim()
  if (!trimmed) {
    return optional
      ? { value: null, error: null }
      : { value: null, error: `${label}을(를) 입력해 주세요.` }
  }
  if (!DECIMAL3_RE.test(trimmed)) {
    return {
      value: null,
      error: `${label}은(는) 0보다 큰 수이며 소수 셋째 자리까지 입력할 수 있어요.`,
    }
  }
  const num = Number(trimmed)
  if (!Number.isFinite(num) || num < MIN_MEASURE || num > MAX_MEASURE) {
    return {
      value: null,
      error: `${label}은(는) ${MIN_MEASURE}~${fmt3.format(MAX_MEASURE)} 범위로 입력해 주세요.`,
    }
  }
  return { value: num, error: null }
}

function parseRequiredNonNegative(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const num = Number(trimmed)
  if (!Number.isFinite(num) || num < 0) return null
  return num
}

export function calcMacroSumGrams(draft: NutritionDraft): number {
  const vals = [
    draft.moistureG,
    draft.proteinG,
    draft.fatG,
    draft.nfeG,
    draft.fiberG,
    draft.ashG,
  ].map((s) => {
    const n = Number(s.trim())
    return s.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : 0
  })
  const scaled = vals.reduce((acc, v) => acc + Math.round(v * 1_000_000), 0)
  return scaled / 1_000_000
}

export function calcMineralSumMg(draft: NutritionDraft): number {
  const vals = [draft.calciumMg, draft.phosphorusMg].map((s) => {
    const n = Number(s.trim())
    return s.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : 0
  })
  const scaled = vals.reduce((acc, v) => acc + Math.round(v * 1_000_000), 0)
  return scaled / 1_000_000
}

export function validateNutritionDraft(draft: NutritionDraft): {
  value: IngredientNutrition | null
  error: string | null
} {
  const source = draft.source.trim()
  if (!source || source.length > MAX_SOURCE_LENGTH) {
    return { value: null, error: `출처는 1~${MAX_SOURCE_LENGTH}자로 입력해 주세요.` }
  }
  if (draft.basis !== 'raw' && draft.basis !== 'cooked') {
    return { value: null, error: '기준 상태(생재료/조리됨)를 선택해 주세요.' }
  }

  const parsed: Record<keyof Nutrients, number> = {
    energyKcal: 0,
    moistureG: 0,
    proteinG: 0,
    fatG: 0,
    nfeG: 0,
    fiberG: 0,
    ashG: 0,
    calciumMg: 0,
    phosphorusMg: 0,
  }

  for (const row of NUTRIENT_ROWS) {
    const val = parseRequiredNonNegative(draft[row.key])
    if (val === null) {
      return {
        value: null,
        error: `${row.label} 값을 0 이상의 숫자로 입력해 주세요. 일부 성분이 없으면 임의로 0을 채우지 말고 미등록 상태로 두세요.`,
      }
    }
    parsed[row.key] = val
  }

  if (parsed.energyKcal > MAX_ENERGY_KCAL) {
    return {
      value: null,
      error: `100g당 에너지는 0~${MAX_ENERGY_KCAL}kcal로 입력해 주세요.`,
    }
  }

  const macroScaled =
    Math.round(parsed.moistureG * 1_000_000) +
    Math.round(parsed.proteinG * 1_000_000) +
    Math.round(parsed.fatG * 1_000_000) +
    Math.round(parsed.nfeG * 1_000_000) +
    Math.round(parsed.fiberG * 1_000_000) +
    Math.round(parsed.ashG * 1_000_000)
  if (parsed.moistureG > 100 || macroScaled > 100 * 1_000_000) {
    return {
      value: null,
      error: '수분·조단백·조지방·NFE·조섬유·회분 합계는 100g 이하로 입력해 주세요.',
    }
  }

  const mineralScaled =
    Math.round(parsed.calciumMg * 1_000_000) +
    Math.round(parsed.phosphorusMg * 1_000_000)
  const ashMgScaled = Math.round(parsed.ashG * 1000 * 1_000_000)
  if (mineralScaled > ashMgScaled) {
    return {
      value: null,
      error: '칼슘과 인의 합계는 회분 중량(회분 g × 1,000mg)을 넘을 수 없어요.',
    }
  }

  return {
    value: {
      source,
      basis: draft.basis,
      per100g: parsed,
    },
    error: null,
  }
}

export function buildIngredientNutritionPayload(
  ingredient: NutritionIngredientRecord,
  nutrition: IngredientNutrition | null,
) {
  return {
    id: ingredient.id,
    name: ingredient.name,
    stock: ingredient.stock,
    safety: ingredient.safety,
    incoming: ingredient.incoming,
    packGrams: ingredient.packGrams,
    packPrice: ingredient.packPrice,
    supplier: ingredient.supplier,
    storage: ingredient.storage,
    loss: ingredient.loss ?? 0,
    nutrition,
  }
}

export function groupRecipesById(recipes: Recipe[]): RecipeGroup[] {
  const map = new Map<string, Recipe[]>()
  for (const r of recipes) {
    const list = map.get(r.id) ?? []
    list.push(r)
    map.set(r.id, list)
  }
  const groups: RecipeGroup[] = []
  for (const [id, list] of map.entries()) {
    const versions = [...list].sort((a, b) => b.version - a.version)
    groups.push({
      id,
      latestName: versions[0].name,
      versions,
    })
  }
  return groups
}
