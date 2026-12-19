import { describe, expect, it } from 'vitest'
import {
  formatMargin,
  formatSignedWon,
  isCostUnconfirmed,
  monthRange,
  settlementDaysInclusive,
  validateClassPrice,
  validateSettlementRange,
} from './settlementMath'

describe('settlementMath', () => {
  it('이번 달과 지난달 범위를 윤년·연도 경계 포함해 정확히 계산한다', () => {
    expect(monthRange('2026-12-19', 0)).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(monthRange('2026-12-19', -1)).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(monthRange('2026-01-10', -1)).toEqual({ from: '2025-12-01', to: '2025-12-31' })
    expect(monthRange('2024-02-10', 0)).toEqual({ from: '2024-02-01', to: '2024-02-29' })
  })

  it('정산 기간 역전과 최대 366일 경계를 검증한다', () => {
    expect(settlementDaysInclusive('2026-01-01', '2026-12-31')).toBe(365)
    expect(validateSettlementRange('2026-01-01', '2027-01-01')).toBeNull() // 366일 허용
    expect(validateSettlementRange('2026-01-01', '2027-01-02')).not.toBeNull() // 367일 거절
    expect(validateSettlementRange('2026-12-10', '2026-12-09')).not.toBeNull()
  })

  it('수업료 정수 범위(0~1천만)와 빈 값 허용 여부를 검증한다', () => {
    expect(validateClassPrice('', true)).toEqual({ value: null, error: null })
    expect(validateClassPrice('', false).error).not.toBeNull()
    expect(validateClassPrice('0', false)).toEqual({ value: 0, error: null })
    expect(validateClassPrice('85000', true)).toEqual({ value: 85000, error: null })
    expect(validateClassPrice('10000000', false)).toEqual({ value: 10000000, error: null })
    expect(validateClassPrice('10000001', false).error).not.toBeNull()
    expect(validateClassPrice('-100', false).error).not.toBeNull()
    expect(validateClassPrice('1200.5', false).error).not.toBeNull()
  })

  it('이익률·부호 금액·원가 미확정 여부를 포맷/판정한다', () => {
    expect(formatMargin(42.35)).toBe('42.35%')
    expect(formatMargin(0)).toBe('0%')
    expect(formatSignedWon(15000)).toBe('+15,000원')
    expect(formatSignedWon(-3200)).toBe('-3,200원')
    expect(formatSignedWon(0)).toBe('0원')
    expect(isCostUnconfirmed({ unitMaterialCost: null })).toBe(true)
    expect(isCostUnconfirmed({ unitMaterialCost: 2400 })).toBe(false)
  })
})
