import { describe, expect, it } from 'vitest'
import {
  ALLERGY_PREFIX,
  MEDICAL_WARNING,
  buildWeightChartPoints,
  calcDogAge,
  classifyDogConflicts,
  classifySheetWarnings,
  getNonAllergyAvoids,
} from './dogProfileMath'
import type { Dog, Ingredient } from './types'

describe('calcDogAge', () => {
  it('returns null for empty, invalid, or future dates', () => {
    expect(calcDogAge(null, '2026-12-18')).toBeNull()
    expect(calcDogAge('', '2026-12-18')).toBeNull()
    expect(calcDogAge('2026-12-19', '2026-12-18')).toBeNull()
    expect(calcDogAge('2026-02-30', '2026-12-18')).toBeNull()
  })

  it('formats under-one-month, months, exact years, and years+months', () => {
    expect(calcDogAge('2026-12-01', '2026-12-18')).toBe('1개월 미만')
    expect(calcDogAge('2026-06-10', '2026-12-18')).toBe('6개월')
    expect(calcDogAge('2024-12-18', '2026-12-18')).toBe('2살')
    expect(calcDogAge('2024-12-20', '2026-12-18')).toBe('1살 11개월')
    expect(calcDogAge('2023-03-01', '2026-12-18')).toBe('3살 9개월')
  })
})

describe('getNonAllergyAvoids', () => {
  it('subtracts allergies from avoid so removing an allergy clears it on save', () => {
    expect(getNonAllergyAvoids(['duck', 'beef', 'carrot'], ['duck'])).toEqual(['beef', 'carrot'])
    expect(getNonAllergyAvoids(['duck', 'duck'], ['duck'])).toEqual([])
    expect(getNonAllergyAvoids(['beef', 'beef', 'carrot'], [])).toEqual(['beef', 'carrot'])
    expect(getNonAllergyAvoids(undefined, ['duck'])).toEqual([])
  })
})

describe('classifySheetWarnings', () => {
  it('separates allergy warnings, general avoid warnings, and medical note flag', () => {
    const result = classifySheetWarnings([
      `${ALLERGY_PREFIX}단호박`,
      '소고기 안심',
      MEDICAL_WARNING,
    ])
    expect(result).toEqual({
      allergies: ['단호박'],
      avoids: ['소고기 안심'],
      hasMedical: true,
    })
  })

  it('handles empty or undefined warnings', () => {
    expect(classifySheetWarnings(undefined)).toEqual({
      allergies: [],
      avoids: [],
      hasMedical: false,
    })
  })
})

describe('classifyDogConflicts', () => {
  const ingredients: Ingredient[] = [
    { id: 'chicken', name: '닭가슴살', stock: 500, safety: 100, incoming: 0, packGrams: 1000, packPrice: 10000, supplier: 'A', storage: '냉동' },
    { id: 'beef', name: '소고기 안심', stock: 500, safety: 100, incoming: 0, packGrams: 500, packPrice: 20000, supplier: 'A', storage: '냉장' },
    { id: 'duck', name: '오리 안심', stock: 500, safety: 100, incoming: 0, packGrams: 500, packPrice: 15000, supplier: 'A', storage: '냉동' },
  ]
  const dog: Dog = {
    id: 'bomi',
    owner: '김하늘',
    name: '봄이',
    breed: '말티푸',
    weight: 4.2,
    avoid: ['duck', 'beef'],
    allergies: ['duck'],
    medicalNote: '슬개골 주의',
    note: '',
  }

  it('prioritizes allergy over avoid for overlapping ingredient IDs and detects medical note', () => {
    expect(classifyDogConflicts(dog, ['chicken', 'duck', 'beef'], ingredients)).toEqual({
      allergyNames: ['오리 안심'],
      avoidNames: ['소고기 안심'],
      hasMedical: true,
    })
  })

  it('treats blank medicalNote as false', () => {
    expect(classifyDogConflicts({ ...dog, medicalNote: '   ' }, ['chicken'], ingredients)).toEqual({
      allergyNames: [],
      avoidNames: [],
      hasMedical: false,
    })
  })
})

describe('buildWeightChartPoints', () => {
  it('orders logs chronologically and places targetWeight within plot bounds', () => {
    // Server returns newest first
    const logs = [
      { dogId: 'bomi', date: '2026-12-18', kg: 4.6, source: 'profile', actor: '대표' },
      { dogId: 'bomi', date: '2026-12-01', kg: 4.2, source: 'consultation', actor: '대표' },
    ]
    const chart = buildWeightChartPoints(logs, 4.0)
    expect(chart.points).toHaveLength(2)
    expect(chart.points[0].date).toBe('2026-12-01')
    expect(chart.points[1].date).toBe('2026-12-18')
    expect(chart.points[0].x).toBeLessThan(chart.points[1].x)
    expect(chart.targetY).not.toBeNull()
    expect(chart.minKg).toBeLessThan(4.0)
    expect(chart.maxKg).toBeGreaterThan(4.6)
  })

  it('centers single point and handles empty logs cleanly', () => {
    const empty = buildWeightChartPoints([], 4.5)
    expect(empty.points).toEqual([])
    expect(empty.targetKg).toBe(4.5)

    const single = buildWeightChartPoints(
      [{ dogId: 'bomi', date: '2026-12-18', kg: 4.2, source: 'profile', actor: '대표' }],
      null,
    )
    expect(single.points).toHaveLength(1)
    expect(single.targetY).toBeNull()
  })
})
