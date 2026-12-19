import { describe, expect, it } from 'vitest'
import {
  buildUnitPriceSeries,
  canConfirmReceiptPreview,
  computeChartCoords,
  formatUnitPrice,
  isSafeExternalUrl,
  priceSourceLabel,
  receiptMatchLabel,
  sortCatalogProducts,
  unitPricePerGram,
  validateCatalogDraft,
  validateReceiptDraft,
} from './catalogMath'
import type { PriceChange, ReceiptPreview, SupplierProduct } from './catalogTypes'

describe('구매처 상품 정렬·검증·URL 안전성', () => {
  it('활성 -> 미품절 -> 우선순위 -> 배송일 -> 기본상품 순으로 정렬한다', () => {
    const items: SupplierProduct[] = [
      { id: 'inactive', ingredientId: 'beef', supplier: 'C', name: '비활성', packGrams: 500, packPrice: 10000, url: '', leadDays: 0, priority: 1, shippingFee: 0, freeShippingThreshold: 0, soldOut: false, active: false },
      { id: 'soldout', ingredientId: 'beef', supplier: 'B', name: '품절', packGrams: 500, packPrice: 10000, url: '', leadDays: 0, priority: 1, shippingFee: 0, freeShippingThreshold: 0, soldOut: true, active: true },
      { id: 'alt2', ingredientId: 'beef', supplier: 'B', name: '대체2', packGrams: 500, packPrice: 20000, url: '', leadDays: 2, priority: 2, shippingFee: 0, freeShippingThreshold: 0, soldOut: false, active: true },
      { id: 'default-beef', ingredientId: 'beef', supplier: 'A', name: '기본', packGrams: 500, packPrice: 24900, url: '', leadDays: 0, priority: 1, shippingFee: 0, freeShippingThreshold: 0, soldOut: false, active: true, isDefault: true },
    ]
    expect(sortCatalogProducts(items).map((p) => p.id)).toEqual([
      'default-beef',
      'alt2',
      'soldout',
      'inactive',
    ])
  })

  it('상품 입력 검증이 필수 항목과 정수/범위 경계를 검사한다', () => {
    const valid = {
      isDefault: false,
      supplier: '대체 농장',
      name: '소고기 안심 1kg',
      packGrams: 1000,
      packPrice: 42000,
      shippingFee: 3000,
      freeShippingThreshold: 50000,
      leadDays: 1,
      priority: 2,
      url: 'https://example.com/item',
    }
    expect(validateCatalogDraft(valid)).toBeNull()
    expect(validateCatalogDraft({ ...valid, supplier: '   ' })).not.toBeNull()
    expect(validateCatalogDraft({ ...valid, isDefault: true, supplier: '' })).toBeNull()
    expect(validateCatalogDraft({ ...valid, packGrams: 0.5 })).not.toBeNull()
    expect(validateCatalogDraft({ ...valid, packPrice: 1000.5 })).not.toBeNull()
    expect(validateCatalogDraft({ ...valid, priority: 0 })).not.toBeNull()
    expect(validateCatalogDraft({ ...valid, leadDays: -1 })).not.toBeNull()
  })

  it('외부 URL 안전성 판정이 http/https만 허용하고 javascript 스킴을 차단한다', () => {
    expect(isSafeExternalUrl('https://smartstore.example.com/p/1')).toBe(true)
    expect(isSafeExternalUrl('http://example.com')).toBe(true)
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeExternalUrl('not-a-url')).toBe(false)
    expect(isSafeExternalUrl('')).toBe(false)
  })
})

describe('단가 이력 시계열과 SVG 좌표 계산', () => {
  it('단가 이력을 시간순으로 변환하고 변경 전 단가를 시작점으로 포함한다', () => {
    const history: PriceChange[] = [
      { at: '2026-12-18T14:00:00+09:00', ingredientId: 'beef', productId: 'default-beef', supplier: 'Mungs 축산', name: '소고기 안심', oldPrice: 24900, newPrice: 22500, oldPackGrams: 500, newPackGrams: 500, oldUnitPrice: 49.8, newUnitPrice: 45, source: 'receipt' },
      { at: '2026-12-15T10:00:00+09:00', ingredientId: 'beef', productId: 'default-beef', supplier: 'Mungs 축산', name: '소고기 안심', oldPrice: 23000, newPrice: 24900, oldPackGrams: 500, newPackGrams: 500, oldUnitPrice: 46, newUnitPrice: 49.8, source: 'manual' },
    ]
    const series = buildUnitPriceSeries(history)
    expect(series.map((p) => p.unitPrice)).toEqual([46, 49.8, 45])

    const { coords, min, max } = computeChartCoords(series, 560, 180)
    expect(min).toBe(45)
    expect(max).toBe(49.8)
    expect(coords).toHaveLength(3)
    expect(coords[0].x).toBeLessThan(coords[2].x)
    expect(coords[1].y).toBeLessThan(coords[2].y) // 높은 단가가 위쪽(y 작음)
  })

  it('단가 계산과 포맷이 0g 방어를 포함한다', () => {
    expect(unitPricePerGram(11900, 1000)).toBe(11.9)
    expect(unitPricePerGram(11900, 0)).toBe(0)
    expect(formatUnitPrice(23.856)).toBe('23.86원/g')
    expect(priceSourceLabel('receipt')).toBe('영수증')
    expect(priceSourceLabel('manual')).toBe('직접 수정')
  })
})

describe('영수증 입력 검증 및 미리보기 확정 가능 여부', () => {
  it('영수증 품목 입력을 검증한다', () => {
    expect(
      validateReceiptDraft('Mungs 축산', '2026-12-18', [
        { name: '소고기 안심', quantity: '2', amount: '45000', expiresAt: '2026-12-25' },
      ]),
    ).toBeNull()
    expect(validateReceiptDraft('', '2026-12-18', [])).not.toBeNull()
    expect(
      validateReceiptDraft('Mungs 축산', '2026-12-18', [
        { name: '소고기 안심', quantity: '0', amount: '45000', expiresAt: '' },
      ]),
    ).not.toBeNull()
    expect(
      validateReceiptDraft('Mungs 축산', '2026-12-18', [
        { name: '소고기 안심', quantity: '1', amount: '100.5', expiresAt: '' },
      ]),
    ).not.toBeNull()
    expect(
      validateReceiptDraft('Mungs 축산', '2026-12-18', [
        { name: '소고기 안심', quantity: '1', amount: '1000', expiresAt: '2026-02-30' },
      ]),
    ).not.toBeNull()
    expect(
      validateReceiptDraft('Mungs 축산', '2026-12-18', [
        { name: '소고기 안심', quantity: '1', amount: '10000', expiresAt: '' },
      ], '3500'),
    ).toBeNull()
    expect(
      validateReceiptDraft('Mungs 축산', '2026-12-18', [
        { name: '소고기 안심', quantity: '1', amount: '10000', expiresAt: '' },
      ], '-100'),
    ).not.toBeNull()
    expect(
      validateReceiptDraft('Mungs 축산', '2026-12-18', [
        { name: '소고기 안심', quantity: '1', amount: '10000', expiresAt: '' },
      ], '10000001'),
    ).not.toBeNull()
    expect(
      validateReceiptDraft('Mungs 축산', '2026-12-18', [
        { name: '소고기 안심', quantity: '1', amount: '10000', expiresAt: '' },
      ], '350.5'),
    ).not.toBeNull()
  })

  it('모든 줄이 단일 상품에 매칭되고 미확인일 때만 확정을 허용한다', () => {
    const basePreview: ReceiptPreview = {
      revision: 5,
      previewId: 'p1',
      receiptId: 'r1',
      supplier: 'Mungs 축산',
      date: '2026-12-18',
      alreadyConfirmed: false,
      lines: [
        { item: { name: '소고기 안심', quantity: 2, amount: 45000 }, match: 'exact', productId: 'default-beef', ingredientId: 'beef', productName: '소고기 안심', grams: 1000, packPrice: 22500, lotId: null },
      ],
    }
    expect(canConfirmReceiptPreview(basePreview)).toBe(true)
    expect(canConfirmReceiptPreview({ ...basePreview, alreadyConfirmed: true })).toBe(false)
    expect(
      canConfirmReceiptPreview({
        ...basePreview,
        lines: [{ ...basePreview.lines[0], match: 'unmatched', productId: null }],
      }),
    ).toBe(false)
    expect(receiptMatchLabel('exact')).toBe('정확 일치')
    expect(receiptMatchLabel('contains')).toBe('부분 일치')
    expect(receiptMatchLabel('ambiguous')).toBe('다중 후보')
    expect(receiptMatchLabel('unmatched')).toBe('미매칭')
  })
})
