import { describe, expect, it } from 'vitest'
import {
  ALLERGY_PREFIX,
  MEDICAL_WARNING,
  buildWeightChartPoints,
  calcDogAge,
  checkDuplicateOwnerContact,
  classifyDogConflicts,
  classifySheetWarnings,
  contactDigits,
  filterMergeTargets,
  getNonAllergyAvoids,
  getOwnerReviewFlags,
  needsOwnerReview,
  validateOwnerSplit,
} from './dogProfileMath'
import type { Dog, Ingredient, Owner } from './types'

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

describe('getOwnerReviewFlags / needsOwnerReview', () => {
  const owners: Owner[] = [
    { id: 'own-1', name: '김하늘', contact: '010-1111-1111', note: '' },
    { id: 'own-2', name: '김하늘', contact: '010-2222-2222', note: '' },
    { id: 'legacy-3', name: '박지민', contact: null, note: '' },
    { id: 'own-4', name: '이유진', contact: null, note: '' },
  ]

  it('flags duplicate owner names (2+ owners with the same name)', () => {
    const flags = getOwnerReviewFlags(owners[0], [{ id: 'd1' }], owners)
    expect(flags.map((f) => f.kind)).toEqual(['duplicate_name'])
    expect(needsOwnerReview(owners[0], [{ id: 'd1' }], owners)).toBe(true)
  })

  it('flags legacy- owners with 2 or more dogs, but not legacy- owners with 1 dog', () => {
    const multiFlags = getOwnerReviewFlags(owners[2], [{ id: 'd1' }, { id: 'd2' }], owners)
    expect(multiFlags.map((f) => f.kind)).toEqual(['legacy_multi_dog'])
    expect(needsOwnerReview(owners[2], [{ id: 'd1' }], owners)).toBe(false)
  })

  it('does not flag unique non-legacy owners even with multiple dogs', () => {
    expect(needsOwnerReview(owners[3], [{ id: 'd1' }, { id: 'd2' }], owners)).toBe(false)
  })

  it('returns both flags when a legacy- owner has duplicate name and multiple dogs', () => {
    const dupLegacy: Owner[] = [
      { id: 'legacy-1', name: '최민수', contact: null, note: '' },
      { id: 'own-2', name: '최민수', contact: null, note: '' },
    ]
    const flags = getOwnerReviewFlags(dupLegacy[0], [{ id: 'd1' }, { id: 'd2' }], dupLegacy)
    expect(flags.map((f) => f.kind)).toEqual(['duplicate_name', 'legacy_multi_dog'])
  })
})

describe('validateOwnerSplit', () => {
  it('blocks splitting when total dogs < 2, none selected, all selected, or name blank', () => {
    expect(validateOwnerSplit(1, ['d1'], '새보호자').ok).toBe(false)
    expect(validateOwnerSplit(2, [], '새보호자').ok).toBe(false)
    expect(validateOwnerSplit(2, ['d1', 'd2'], '새보호자')).toMatchObject({ ok: false, remainingCount: 0 })
    expect(validateOwnerSplit(2, ['d1'], '   ').ok).toBe(false)
  })

  it('allows valid partial split and computes remaining count', () => {
    expect(validateOwnerSplit(3, ['d1', 'd2'], '김새보호자')).toEqual({
      ok: true,
      reason: null,
      remainingCount: 1,
    })
  })
})

describe('filterMergeTargets', () => {
  const owners: Owner[] = [
    { id: 'o1', name: '김하늘', contact: '010-1111-1111', note: '오전 선호' },
    { id: 'o2', name: '박지민', contact: '010-2222-2222', note: '' },
    { id: 'o3', name: '김하늘', contact: '010-3333-3333', note: '동명이인' },
  ]

  it('excludes source owner and sorts same-name candidates first', () => {
    const result = filterMergeTargets(owners[0], owners, '')
    expect(result.map((o) => o.id)).toEqual(['o3', 'o2'])
  })

  it('filters by name, contact, or note', () => {
    expect(filterMergeTargets(owners[0], owners, '3333').map((o) => o.id)).toEqual(['o3'])
    expect(filterMergeTargets(owners[0], owners, '박지민').map((o) => o.id)).toEqual(['o2'])
  })
})

describe('checkDuplicateOwnerContact', () => {
  const owners: Owner[] = [
    { id: 'o1', name: '김하늘', contact: '010-1111-2222', note: '' },
    { id: 'o2', name: '박지민', contact: null, note: '' },
  ]

  it('extracts digits only for contact comparison', () => {
    expect(contactDigits('010-1111-2222')).toBe('01011112222')
    expect(contactDigits(' 010 1111 2222 ')).toBe('01011112222')
    expect(contactDigits(null)).toBe('')
  })

  it('requires distinct contact when splitting into an existing owner name', () => {
    const empty = checkDuplicateOwnerContact('김하늘', '', owners, { mode: 'split' })
    expect(empty.hasSameName).toBe(true)
    expect(empty.needsContact).toBe(true)
    expect(empty.ok).toBe(false)
    expect(empty.message).toContain('같은 이름으로 나누려면 구분할 연락처를 입력해 주세요')

    const sameDigits = checkDuplicateOwnerContact('김하늘', '01011112222', owners, { mode: 'split' })
    expect(sameDigits.ok).toBe(false)
    expect(sameDigits.isDuplicateContact).toBe(true)

    const distinct = checkDuplicateOwnerContact('김하늘', '010-9999-8888', owners, { mode: 'split' })
    expect(distinct.hasSameName).toBe(true)
    expect(distinct.ok).toBe(true)
  })

  it('excludes self when editing an existing owner and blocks duplicate name without contact', () => {
    expect(
      checkDuplicateOwnerContact('김하늘', '', owners, { excludeOwnerId: 'o1', mode: 'edit' }).ok,
    ).toBe(true)

    const clash = checkDuplicateOwnerContact('박지민', '', owners, {
      excludeOwnerId: 'o1',
      mode: 'edit',
    })
    expect(clash.hasSameName).toBe(true)
    expect(clash.ok).toBe(false)

    const resolved = checkDuplicateOwnerContact('박지민', '010-3333-4444', owners, {
      excludeOwnerId: 'o1',
      mode: 'edit',
    })
    expect(resolved.ok).toBe(true)
  })
})
