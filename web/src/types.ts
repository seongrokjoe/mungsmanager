export interface Ingredient { id: string; name: string; stock: number; safety: number; incoming: number; packGrams: number; packPrice: number; supplier: string; storage: string; loss?: number; category?: IngredientCategory }
export interface Part { ingredientId: string; grams: number }
export interface Recipe { id: string; version: number; name: string; method: string; parts: Part[]; yield?: number }
export interface Owner { id: string; name: string; contact?: string | null; note?: string }
export interface Dog {
  id: string; owner: string; name: string; breed: string; weight: number; avoid: string[]; note: string
  ownerId?: string | null; birthDate?: string | null; sex?: 'male' | 'female' | 'unknown' | null; neutered?: boolean | null
  targetWeight?: number | null; activity?: 'low' | 'normal' | 'high' | null
  allergies?: string[]; dietNote?: string; medicalNote?: string; preferred?: string[]; feedingNote?: string
}
export interface Menu { recipeId: string; version: number; scale: number }
export type Status = 'planned' | 'completed' | 'cancelled'
export interface Booking { id: string; date: string; time: string; dogId: string; staff: string; note: string; status: Status; menus: Menu[]; price?: number | null }
export interface Batch { id: string; date: string; name: string; quantity: number; status: Status; menus: Menu[]; productId?: string | null }
export interface SalesProduct { id: string; name: string; price: number; menus: Menu[]; active: boolean; recipeId?: string | null; unitsPerBatch?: number | null }
export interface ProductionTarget { productId: string; month: string; quantity: number }
export interface FinishedLot { id: string; productId?: string | null; productName: string; producedAt: string; quantity: number; remaining: number; expiresAt?: string | null; batchId: string }
export interface ShipmentLine { lotId: string; quantity: number }
export interface Shipment { orderId: string; productId: string; shippedAt: string; unitPrice: number; lines: ShipmentLine[] }
export interface Purchase {
  id:string; from:string; to:string; actor:string; status:'ApprovalRequired'|'Completed'|'Cancelled'
  lines:{ingredientId:string;supplier:string;packGrams:number;packPrice:number;packs:number}[]
  amount:number; decidedBy:string|null
}
export interface Workshop { ingredients: Ingredient[]; recipes: Recipe[]; dogs: Dog[]; owners?: Owner[]; bookings: Booking[]; batches: Batch[]; purchases:Purchase[]; products?: SalesProduct[]; productionTargets?: ProductionTarget[]; finishedLots?: FinishedLot[]; shipments?: Shipment[]; mockOrderMonth?: string | null
  defaultClassPrice?: number; dayNotes?: DayNote[]; productionRuns?: ProductionRun[]; commerceOrders?: CommerceOrder[] }
export interface Sheet { id: string; parts: Part[]; cost: number; warnings: string[]; byMenu?: Part[][] | null; rawParts?: Part[]; rawByMenu?: Part[][] | null }
export interface Need { ingredientId: string; classes: number; production: number; required: number; shortage: number; packs: number; amount: number }
export interface Plan { sheets: Sheet[]; needs: Need[]; cost: number; amount: number }
export interface State {
  revision:number; role:Session['role']; today:string
  workshop:Workshop; plan:Plan; reserved:Part[]; lowStock:string[]
  recipeCosts:Record<string,number>; recipeWeights?:Record<string,number>; purchaseLimit:number
  earlier:{from:string;count:number;shortages:Part[]} | null
}
export interface Session { role: 'owner' | 'staff' | 'admin'; name: string }
export type Page = 'home'|'calendar'|'bookings'|'consult'|'prep'|'shopping'|'stock'|'inventory'|'tasks'|'recipes'|'dogs'|'production'|'orders'|'integrations'|'reports'|'audit'|'assistant'|'install'|'catalog'|'nutrition'|'settlement'|'notifications'|'more'
export interface Props {
  page: Page
  state: State
  session: Session
  from: string
  to: string
  setRange: (from: string, to?: string) => void
  go: (page: Page) => void
  openConsult?: (bookingId: string) => void
  mutate: (path: string, body: object, success?: string) => Promise<boolean>
  busy: boolean
  toast: (text: string) => void
}

// 계약 v11 (docs/API_SPEC.md '현장 사용성 개편')
export type IngredientCategory = 'meat' | 'vegetable' | 'grain' | 'other'
export interface DayNote { id: string; date: string; text: string; actor: string; updatedAt: string }
export interface RunItem {
  productId: string; recipeId: string; version: number; unitsPerBatch: number
  targetQuantity: number; scale: number; expectedQuantity: number; producedQuantity?: number | null
}
export interface ProductionRun {
  id: string; name: string; startDate: string; endDate: string; status: Status
  items: RunItem[]; note: string; completion?: Sheet | null; completedAt?: string | null
}
export interface RunPreviewItem extends RunItem { surplus: number; exactScale: number; suggestions: { scale: number; quantity: number }[] }
export interface RunNeed { ingredientId: string; category: IngredientCategory; required: number; stock: number; incoming: number; reservedBefore: number; shortage: number }
export interface RunPreview { items: RunPreviewItem[]; sheet: { parts: Part[]; rawParts: Part[]; cost: number }; needs: RunNeed[]; cost: number; amount: number }
export interface CommerceOrder {
  id: string; product: string; quantity: number; status: string; changedAt: string
  carrier?: string | null; trackingNumber?: string | null
  orderedAt?: string | null; ordererName?: string | null; ordererPhone?: string | null; shippingRegion?: string | null; amount?: number | null
}
export interface Recording {
  id: string; bookingId: string; contentType: string; bytes: number; durationSeconds?: number | null
  status: 'recording' | 'done'; actor: string; createdAt: string; updatedAt: string
}
// 계약 v12 (docs/API_SPEC.md '보호자 분리·병합과 수익·정산')
export interface SettlementProduct { productId: string; name: string; orders: number; quantity: number; revenue: number; unitMaterialCost: number | null; materialCost: number; profit: number; margin: number }
export interface Settlement {
  from: string; to: string
  classes: { count: number; priced: number; revenue: number; materialCost: number; profit: number }
  products: SettlementProduct[]
  store: { orders: number; revenue: number; cancelledAmount: number; returnedAmount: number }
  purchases: { receipts: number; receiptTotal: number }
  revenue: number; materialCost: number; grossProfit: number; margin: number; limitations: string[]
}
// 계약 v13 (docs/API_SPEC.md '알림과 휴대폰 HTTPS 접속')
export type NotificationKind = 'classCheck' | 'stockForecast' | 'productionPrep' | 'test'
export interface AppNotification { id: string; kind: NotificationKind; title: string; body: string; screen: string; relatedId?: string | null; createdAt: string; read: boolean }
export interface NotificationRule { enabled: boolean; time: string; roles: Session['role'][] }
export interface NotificationSettings {
  classCheck: NotificationRule
  stockForecast: NotificationRule & { days: number }
  productionPrep: NotificationRule & { daysBefore: number }
}