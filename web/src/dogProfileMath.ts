import type { Dog, Ingredient } from './types'
import type {
  ClassifiedWarnings,
  DogActivity,
  DogSex,
  DogWeightLog,
  WeightChartModel,
  WeightChartPoint,
} from './dogProfileTypes'

export const ALLERGY_PREFIX = '알레르기 · '
export const MEDICAL_WARNING = '질환 메모 확인 필요'

export const sexLabels: Record<DogSex, string> = {
  male: '남아',
  female: '여아',
  unknown: '미확인',
}

export const activityLabels: Record<DogActivity, string> = {
  low: '낮음',
  normal: '보통',
  high: '높음',
}

export function formatNeutered(value: boolean | null | undefined): string {
  if (value === true) return '중성화 완료'
  if (value === false) return '중성화 미완료'
  return '미입력'
}

/**
 * 생년월일(YYYY-MM-DD)과 기준일(today, YYYY-MM-DD)로 한국어 나이를 계산한다.
 * 미래 날짜나 잘못된 형식은 null을 반환한다.
 */
export function calcDogAge(birthDate: string | null | undefined, today: string): string | null {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || !/^\d{4}-\d{2}-\d{2}$/.test(today)) {
    return null
  }
  const [by, bm, bd] = birthDate.split('-').map(Number)
  const [ty, tm, td] = today.split('-').map(Number)
  const birth = new Date(Date.UTC(by, bm - 1, bd))
  const now = new Date(Date.UTC(ty, tm - 1, td))
  if (
    birth.getUTCFullYear() !== by ||
    birth.getUTCMonth() !== bm - 1 ||
    birth.getUTCDate() !== bd ||
    birth > now
  ) {
    return null
  }
  let months = (ty - by) * 12 + (tm - bm)
  if (td < bd) months -= 1
  if (months < 1) return '1개월 미만'
  const years = Math.floor(months / 12)
  const rem = months % 12
  if (years === 0) return `${rem}개월`
  if (rem === 0) return `${years}살`
  return `${years}살 ${rem}개월`
}

/**
 * 서버는 저장 시 avoid에 allergies를 합친다(Avoid = avoid ∪ allergies).
 * 화면의 '주의 재료' 칩에서는 allergies를 뺀 순수 주의 재료만 편집·전송해야
 * 알레르기 해제가 정상 동작한다.
 */
export function getNonAllergyAvoids(
  avoid: readonly string[] | undefined,
  allergies: readonly string[] | undefined,
): string[] {
  const allergySet = new Set(allergies ?? [])
  const seen = new Set<string>()
  const result: string[] = []
  for (const id of avoid ?? []) {
    if (!allergySet.has(id) && !seen.has(id)) {
      seen.add(id)
      result.push(id)
    }
  }
  return result
}

/**
 * 서버 계량표 warnings 배열을 알레르기 / 일반 주의 재료 / 질환 메모 확인으로 분류한다.
 */
export function classifySheetWarnings(warnings: readonly string[] | undefined): ClassifiedWarnings {
  const allergies: string[] = []
  const avoids: string[] = []
  let hasMedical = false
  for (const raw of warnings ?? []) {
    if (raw === MEDICAL_WARNING) {
      hasMedical = true
    } else if (raw.startsWith(ALLERGY_PREFIX)) {
      allergies.push(raw.slice(ALLERGY_PREFIX.length))
    } else if (raw.trim()) {
      avoids.push(raw)
    }
  }
  return { allergies, avoids, hasMedical }
}

/**
 * 예약 등록/수정 시 선택한 메뉴 재료 ID와 강아지 프로필을 대조해
 * 알레르기 충돌과 일반 주의 재료 충돌, 질환 메모 존재 여부를 구분한다.
 */
export function classifyDogConflicts(
  dog: Dog | undefined,
  menuIngredientIds: readonly string[],
  ingredients: readonly Ingredient[],
): { allergyNames: string[]; avoidNames: string[]; hasMedical: boolean } {
  if (!dog) return { allergyNames: [], avoidNames: [], hasMedical: false }
  const used = new Set(menuIngredientIds)
  const allergySet = new Set(dog.allergies ?? [])
  const avoidSet = new Set(dog.avoid ?? [])
  const allergyNames: string[] = []
  const avoidNames: string[] = []
  for (const ing of ingredients) {
    if (!used.has(ing.id)) continue
    if (allergySet.has(ing.id)) allergyNames.push(ing.name)
    else if (avoidSet.has(ing.id)) avoidNames.push(ing.name)
  }
  return {
    allergyNames,
    avoidNames,
    hasMedical: Boolean(dog.medicalNote?.trim()),
  }
}

/**
 * 의존성 없는 SVG 체중 꺾은선 그래프 좌표를 계산한다.
 * 서버 weightLogs는 최신순이므로 시간순(오래된 기록 -> 최근 기록)으로 정렬한다.
 */
export function buildWeightChartPoints(
  logs: readonly DogWeightLog[],
  targetWeight?: number | null,
  width = 320,
  height = 148,
): WeightChartModel {
  const padLeft = 36
  const padRight = 18
  const padTop = 18
  const padBottom = 26
  const plotW = Math.max(1, width - padLeft - padRight)
  const plotH = Math.max(1, height - padTop - padBottom)

  // 서버는 최신순(날짜 내림차순, 같은 날은 나중 기록 우선)으로 내려주므로 뒤집어 시간순으로 맞춘다.
  const ordered = [...logs].reverse()
  const targetKg =
    targetWeight != null && Number.isFinite(targetWeight) && targetWeight > 0 ? targetWeight : null

  if (!ordered.length) {
    return {
      points: [],
      polyline: '',
      minKg: targetKg ? Math.max(0, targetKg - 1) : 0,
      maxKg: targetKg ? targetKg + 1 : 1,
      targetY: targetKg != null ? Math.round(padTop + plotH / 2) : null,
      targetKg,
    }
  }

  const values = ordered.map((l) => l.kg)
  if (targetKg != null) values.push(targetKg)
  const rawMin = Math.min(...values)
  const rawMax = Math.max(...values)
  const spread = rawMax - rawMin
  const margin = spread < 0.2 ? 0.5 : spread * 0.18
  const minKg = Number(Math.max(0, rawMin - margin).toFixed(2))
  const maxKg = Number((rawMax + margin).toFixed(2))
  const range = Math.max(0.01, maxKg - minKg)

  const yFor = (kg: number) => Number((padTop + ((maxKg - kg) / range) * plotH).toFixed(1))

  const points: WeightChartPoint[] = ordered.map((log, index) => {
    const x =
      ordered.length === 1
        ? Number((padLeft + plotW / 2).toFixed(1))
        : Number((padLeft + (index / (ordered.length - 1)) * plotW).toFixed(1))
    return {
      x,
      y: yFor(log.kg),
      kg: log.kg,
      date: log.date,
      source: log.source,
    }
  })

  return {
    points,
    polyline: points.map((pt) => `${pt.x},${pt.y}`).join(' '),
    minKg,
    maxKg,
    targetY: targetKg != null ? yFor(targetKg) : null,
    targetKg,
  }
}
