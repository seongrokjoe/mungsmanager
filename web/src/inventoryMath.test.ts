import { describe, expect, it } from 'vitest'
import {
  calcIngredientLotBreakdown,
  classifyExpiry,
  daysUntil,
  formatMovementDelta,
  formatMovementKind,
  formatShortAt,
  isValidDateString,
  shortLotId,
  sortLotsFifo,
  validateCountInput,
  validateDiscardInput,
  validateReceiveInput,
} from './inventoryMath'
import type { InventoryIngredient, StockLot } from './inventoryTypes'

const chicken: InventoryIngredient = {
  id: 'chicken',
  name: '닭가슴살',
  stock: 850,
  unassigned: 350,
  safety: 100,
  incoming: 0,
  packGrams: 1000,
  packPrice: 11900,
  supplier: 'Mungs 축산',
  storage: '냉동',
  loss: 0.1,
}

const sampleLots: StockLot[] = [
  {
    id: 'lot-no-exp',
    ingredientId: 'chicken',
    remaining: 100,
    receivedAt: '2026-12-10',
    expiresAt: null,
    lotNote: '기한 미지정',
  },
  {
    id: 'lot-later',
    ingredientId: 'chicken',
    remaining: 250,
    receivedAt: '2026-12-15',
    expiresAt: '2026-12-25',
    lotNote: '',
  },
  {
    id: 'lot-soon',
    ingredientId: 'chicken',
    remaining: 150,
    receivedAt: '2026-12-16',
    expiresAt: '2026-12-20',
    lotNote: '먼저 사용',
  },
  {
    id: 'lot-empty',
    ingredientId: 'chicken',
    remaining: 0,
    receivedAt: '2026-12-01',
    expiresAt: '2026-12-12',
    lotNote: '소진됨',
  },
  {
    id: 'lot-other-ing',
    ingredientId: 'beef',
    remaining: 400,
    receivedAt: '2026-12-18',
    expiresAt: '2026-12-19',
    lotNote: '',
  },
]

describe('소비기한 날짜 계산과 분류', () => {
  it('날짜 유효성과 남은 일수를 정확히 계산한다', () => {
    expect(isValidDateString('2026-12-18')).toBe(true)
    expect(isValidDateString('2026-02-30')).toBe(false)
    expect(isValidDateString('2026-13-01')).toBe(false)
    expect(isValidDateString('invalid')).toBe(false)

    expect(daysUntil('2026-12-18', '2026-12-16')).toBe(-2)
    expect(daysUntil('2026-12-18', '2026-12-18')).toBe(0)
    expect(daysUntil('2026-12-18', '2026-12-25')).toBe(7)
    expect(daysUntil('2026-12-18', 'bad')).toBeNull()
  })

  it('소비기한 상태(경과·오늘 만료·7일 이내·여유·없음)를 분류한다', () => {
    expect(classifyExpiry('2026-12-18', '2026-12-15')).toEqual({
      status: 'expired',
      days: -3,
      label: '3일 경과',
    })
    expect(classifyExpiry('2026-12-18', '2026-12-18')).toEqual({
      status: 'today',
      days: 0,
      label: '오늘 만료',
    })
    expect(classifyExpiry('2026-12-18', '2026-12-25')).toEqual({
      status: 'soon',
      days: 7,
      label: '7일 남음',
    })
    expect(classifyExpiry('2026-12-18', '2026-12-26')).toEqual({
      status: 'ok',
      days: 8,
      label: '8일 남음',
    })
    expect(classifyExpiry('2026-12-18', null)).toEqual({
      status: 'none',
      days: null,
      label: '기한 없음',
    })
  })
})

describe('LOT FIFO 정렬과 총량 대조', () => {
  it('소비기한 빠른 순 -> 기한 없음 -> 소진 LOT 순으로 정렬한다', () => {
    const chickenLots = sampleLots.filter((l) => l.ingredientId === 'chicken')
    const sorted = sortLotsFifo(chickenLots)
    expect(sorted.map((l) => l.id)).toEqual([
      'lot-soon',
      'lot-later',
      'lot-no-exp',
      'lot-empty',
    ])
  })

  it('같은 소비기한이면 입고일 빠른 순으로 정렬한다', () => {
    const sameExpiry: StockLot[] = [
      { id: 'b', ingredientId: 'chicken', remaining: 50, receivedAt: '2026-12-18', expiresAt: '2026-12-22', lotNote: '' },
      { id: 'a', ingredientId: 'chicken', remaining: 50, receivedAt: '2026-12-16', expiresAt: '2026-12-22', lotNote: '' },
    ]
    expect(sortLotsFifo(sameExpiry).map((l) => l.id)).toEqual(['a', 'b'])
  })

  it('재료별 총량이 LOT 잔량 합 + 미지정 잔량과 일치함을 계산한다', () => {
    const breakdown = calcIngredientLotBreakdown(chicken, sampleLots)
    expect(breakdown.activeLots.map((l) => l.id)).toEqual(['lot-soon', 'lot-later', 'lot-no-exp'])
    expect(breakdown.depletedLots.map((l) => l.id)).toEqual(['lot-empty'])
    expect(breakdown.lotSum).toBe(500)
    expect(breakdown.unassigned).toBe(350)
    expect(breakdown.totalStock).toBe(850)
    expect(breakdown.matchesTotal).toBe(true)
    expect(breakdown.lotPercent).toBe(58.8)
    expect(breakdown.unassignedPercent).toBe(41.2)
  })

  it('unassigned가 생략된 과거 응답에서도 총량에서 LOT 합을 빼서 안전하게 계산한다', () => {
    const legacyIngredient: InventoryIngredient = { ...chicken, unassigned: undefined }
    const breakdown = calcIngredientLotBreakdown(legacyIngredient, sampleLots)
    expect(breakdown.lotSum).toBe(500)
    expect(breakdown.unassigned).toBe(350)
    expect(breakdown.matchesTotal).toBe(true)
  })
})

describe('입고·실사·폐기 입력 검증 및 포맷', () => {
  it('입고량과 소비기한 형식을 검증한다', () => {
    expect(validateReceiveInput(500, '')).toBeNull()
    expect(validateReceiveInput(500, '2026-12-31')).toBeNull()
    expect(validateReceiveInput(0, '')).not.toBeNull()
    expect(validateReceiveInput(-10, '')).not.toBeNull()
    expect(validateReceiveInput(500, '2026-02-31')).not.toBeNull()
  })

  it('실사 사유가 기타이면 메모를 필수로 요구한다', () => {
    expect(validateCountInput(0, '손질 오차', '')).toBeNull()
    expect(validateCountInput(300, '기타', '냉동고 재정리')).toBeNull()
    expect(validateCountInput(300, '기타', '   ')).not.toBeNull()
    expect(validateCountInput(-1, '손질 오차', '')).not.toBeNull()
  })

  it('LOT 폐기량이 0 이하이거나 잔량을 초과하면 거절한다', () => {
    expect(validateDiscardInput(150, 150)).toBeNull()
    expect(validateDiscardInput(0, 150)).not.toBeNull()
    expect(validateDiscardInput(150.1, 150)).not.toBeNull()
  })

  it('이동 이력 종류·증감·시각·LOT ID를 포맷한다', () => {
    expect(formatMovementKind('receive')).toBe('입고')
    expect(formatMovementKind('consume')).toBe('제조 차감')
    expect(formatMovementKind('count')).toBe('실사')
    expect(formatMovementKind('discard')).toBe('폐기')
    expect(formatMovementKind('incoming')).toBe('입고 예정')

    const fmt = (v: number) => String(v)
    expect(formatMovementDelta(500, fmt)).toBe('+500g')
    expect(formatMovementDelta(-120, fmt)).toBe('-120g')
    expect(formatMovementDelta(0, fmt)).toBe('0g')

    expect(formatShortAt('2026-12-18T14:20:05+09:00')).toBe('12.18 14:20')
    expect(shortLotId(null)).toBe('미지정')
    expect(shortLotId('abcdef123456')).toBe('LOT-abcdef')
  })
})
