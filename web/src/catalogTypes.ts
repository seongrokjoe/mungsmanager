import type { Plan, Props, Purchase, State, Workshop } from './types'

export interface SupplierProduct {
  id: string
  ingredientId: string
  supplier: string
  name: string
  packGrams: number
  packPrice: number
  url: string
  leadDays: number
  priority: number
  shippingFee: number
  freeShippingThreshold: number
  soldOut: boolean
  active: boolean
  isDefault?: boolean
}

export interface PriceChange {
  at: string
  ingredientId: string
  productId: string
  supplier: string
  name: string
  oldPrice: number
  newPrice: number
  oldPackGrams: number
  newPackGrams: number
  oldUnitPrice: number
  newUnitPrice: number
  source: 'manual' | 'receipt' | 'mock' | string
}

export interface PurchaseLine {
  ingredientId: string
  supplier: string
  packGrams: number
  packPrice: number
  packs: number
  productId?: string | null
  name?: string
  leadDays?: number
  priority?: number
  shippingFee?: number
  freeShippingThreshold?: number
  reason?: string
  subtotal?: number
}

export interface SupplierTotal {
  supplier: string
  subtotal: number
  shippingFee: number
  freeShippingThreshold: number
  remaining: number
  amount: number
  reason: string
}

export interface UnavailableItem {
  ingredientId: string
  reason: string
}

export interface ReceiptItem {
  name: string
  quantity: number
  amount: number
  expiresAt?: string | null
}

export interface ReceiptMatch {
  item: ReceiptItem
  match: 'exact' | 'contains' | 'unmatched' | 'ambiguous' | string
  productId: string | null
  ingredientId: string | null
  productName: string | null
  grams: number
  packPrice: number
  lotId: string | null
}

export interface ReceiptPreview {
  revision: number
  previewId: string
  receiptId: string
  supplier: string
  date: string
  lines: ReceiptMatch[]
  alreadyConfirmed: boolean
  shippingFee?: number
}

export interface ConfirmedReceipt {
  id: string
  supplier: string
  date: string
  lines: ReceiptMatch[]
  confirmedAt: string
  actor: string
  shippingFee?: number
}

export interface CatalogPurchase extends Omit<Purchase, 'lines'> {
  lines: PurchaseLine[]
  supplierTotals?: SupplierTotal[]
}

export interface CatalogPlan extends Plan {
  purchaseLines?: PurchaseLine[]
  supplierTotals?: SupplierTotal[]
  unavailable?: UnavailableItem[]
}

export interface CatalogWorkshop extends Omit<Workshop, 'purchases'> {
  purchases: CatalogPurchase[]
  catalog?: SupplierProduct[]
  receipts?: ConfirmedReceipt[]
}

export interface CatalogState extends Omit<State, 'workshop' | 'plan'> {
  workshop: CatalogWorkshop
  plan: CatalogPlan
}

export type CatalogProps = Props
