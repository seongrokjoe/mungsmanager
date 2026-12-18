import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Package,
  Pencil,
  Plus,
  ShoppingBasket,
  Target,
  Trash2,
  XCircle,
} from 'lucide-react'
import type {
  Batch,
  Ingredient,
  ProductionRun,
  Props,
  RunNeed,
  RunPreview,
  SalesProduct,
} from './types'
import { Modal, add, grams, shortDate, won } from './ui'
import { groupByCategory } from './categories'
import {
  buildFallbackPreview,
  buildPreviewItemsQuery,
  defaultScaleForTarget,
  formatRunRange,
  isConfiguredProduct,
  latestRecipes,
  sortProductionRuns,
  validateProductDraft,
  validateRunDraft,
  type RunDraftItem,
} from './productionMath'
import './production.css'

type ProductionTab = 'runs' | 'products' | 'monthly'

interface MonthlyProductRow {
  productId?: string | null
  name: string
  target: number
  planned: number
  completed: number
  ordered: number
  cancelled: number
  shipped: number
  legacyShipped: number
  open: number
  stock: number
  available: number
}

interface MonthlyProduction {
  month: string
  products: MonthlyProductRow[]
}

const statusLabel: Record<string, string> = {
  planned: '예정',
  completed: '완료',
  cancelled: '취소',
}

function shiftMonth(month: string, diff: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + diff, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

function formatMonth(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return `${y}년 ${m}월`
}

function NeedsGroupedTable({
  needs,
  ingredients,
}: {
  needs: RunNeed[]
  ingredients: Ingredient[]
}) {
  const ingMap = useMemo(() => new Map(ingredients.map((i) => [i.id, i])), [ingredients])
  const groups = useMemo(
    () =>
      groupByCategory(needs, (n) => {
        const ing = ingMap.get(n.ingredientId)
        return ing ? { category: n.category ?? ing.category } : { category: n.category }
      }),
    [needs, ingMap],
  )

  if (needs.length === 0) {
    return <div className="prod-empty">계산된 필요 재료가 없어요.</div>
  }

  return (
    <div className="prod-table" role="table" aria-label="생산 필요 재료표">
      <div className="prod-row prod-thead cols-needs" role="row">
        <span role="columnheader">재료명</span>
        <span className="prod-cell r" role="columnheader">필요량</span>
        <span className="prod-cell r" role="columnheader">보유</span>
        <span className="prod-cell r" role="columnheader">입고 예정</span>
        <span className="prod-cell r" role="columnheader">앞선 일정</span>
        <span className="prod-cell r" role="columnheader">부족</span>
      </div>
      {groups.map((g) => (
        <div key={g.category}>
          <div className="prod-cat-head">{g.label}</div>
          {g.items.map((n) => {
            const ing = ingMap.get(n.ingredientId)
            return (
              <div key={n.ingredientId} className="prod-row cols-needs" role="row">
                <div className="prod-cell" role="cell">
                  <strong>{ing?.name ?? n.ingredientId}</strong>
                </div>
                <div className="prod-cell r num" role="cell">
                  <span className="prod-mlabel">필요</span>
                  <strong>{grams(n.required)}</strong>
                </div>
                <div className="prod-cell r num" role="cell">
                  <span className="prod-mlabel">보유</span>
                  {grams(n.stock)}
                </div>
                <div className="prod-cell r num" role="cell">
                  <span className="prod-mlabel">입고 예정</span>
                  {grams(n.incoming)}
                </div>
                <div className="prod-cell r num" role="cell">
                  <span className="prod-mlabel">앞선 일정</span>
                  {grams(n.reservedBefore)}
                </div>
                <div className="prod-cell r num" role="cell">
                  <span className="prod-mlabel">부족</span>
                  <span className={n.shortage > 0 ? 'prod-short' : 'prod-ok'}>
                    {n.shortage > 0 ? grams(n.shortage) : '충분'}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

export default function Production(props: Props) {
  const { state, session, mutate, busy, go, setRange } = props
  const w = state.workshop
  const manager = session.role !== 'staff'
  const products = w.products ?? []
  const runs = useMemo(() => sortProductionRuns(w.productionRuns ?? []), [w.productionRuns])
  const legacyBatches = useMemo(
    () => [...w.batches].sort((a, b) => b.date.localeCompare(a.date)),
    [w.batches],
  )
  const newest = useMemo(() => latestRecipes(w.recipes), [w.recipes])
  const configuredActiveProducts = useMemo(
    () => products.filter((p) => p.active && isConfiguredProduct(p)),
    [products],
  )

  const [tab, setTab] = useState<ProductionTab>('runs')

  // 생산 기간 등록 상태
  const [creatingRun, setCreatingRun] = useState(false)
  const [startDate, setStartDate] = useState(state.today)
  const [endDate, setEndDate] = useState(add(state.today, 2))
  const [runName, setRunName] = useState('')
  const [runNote, setRunNote] = useState('')
  const [draftItems, setDraftItems] = useState<RunDraftItem[]>([])
  const [runFormError, setRunFormError] = useState('')
  const [preview, setPreview] = useState<RunPreview | null>(null)
  const [previewUsingFallback, setPreviewUsingFallback] = useState(false)
  const [previewLoading, setPreviewLoading] = useState(false)

  // 생산 기간 상세/완료/취소 모달
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const selectedRun = useMemo(
    () => runs.find((r) => r.id === selectedRunId) ?? null,
    [runs, selectedRunId],
  )
  const [detailPreview, setDetailPreview] = useState<RunPreview | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailAction, setDetailAction] = useState<'view' | 'complete' | 'cancel'>('view')
  const [producedInputs, setProducedInputs] = useState<Record<string, string>>({})

  // 이전 생산 일정(legacy batch) 완료/취소
  const [legacyAction, setLegacyAction] = useState<{ batch: Batch; op: 'complete' | 'cancel' } | null>(null)

  // 판매 제품 추가/수정 모달
  const [prodModal, setProdModal] = useState<{
    id: string
    name: string
    price: string
    recipeId: string
    unitsPerBatch: string
    active: boolean
  } | null>(null)
  const [prodError, setProdError] = useState('')

  // 월별 현황 상태
  const [month, setMonth] = useState(() => state.today.slice(0, 7))
  const [monthly, setMonthly] = useState<MonthlyProduction | null>(null)
  const [monthlyErr, setMonthlyErr] = useState(false)
  const [targetEdit, setTargetEdit] = useState<{
    productId: string
    name: string
    month: string
    quantity: string
  } | null>(null)

  function openCreateRun() {
    const first = configuredActiveProducts[0]
    setStartDate(state.today)
    setEndDate(add(state.today, 2))
    setRunName('')
    setRunNote('')
    setRunFormError('')
    setDraftItems(
      first
        ? [
            {
              productId: first.id,
              targetQuantity: first.unitsPerBatch ?? 10,
              scale: 1,
            },
          ]
        : [],
    )
    setCreatingRun(true)
  }

  // 생산 기간 등록 실시간 미리보기 (GET /api/production/preview)
  useEffect(() => {
    if (!creatingRun || draftItems.length === 0) {
      setPreview(null)
      return
    }
    const validationErr = validateRunDraft(startDate, endDate, runName, draftItems, products)
    if (validationErr) {
      setPreview(null)
      return
    }

    const controller = new AbortController()
    const query = buildPreviewItemsQuery(draftItems)
    setPreviewLoading(true)
    fetch(
      `/api/production/preview?startDate=${encodeURIComponent(startDate)}&items=${encodeURIComponent(query)}`,
      { cache: 'no-store', signal: controller.signal },
    )
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status))
        return (await res.json()) as RunPreview
      })
      .then((data) => {
        setPreview(data)
        setPreviewUsingFallback(false)
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setPreview(
          buildFallbackPreview(draftItems, products, w.recipes, w.ingredients, !manager),
        )
        setPreviewUsingFallback(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) setPreviewLoading(false)
      })
    return () => controller.abort()
  }, [creatingRun, startDate, endDate, runName, draftItems, products, w.recipes, w.ingredients, manager, state.revision])

  // 선택된 생산 기간 상세 미리보기
  useEffect(() => {
    if (!selectedRun) {
      setDetailPreview(null)
      setDetailAction('view')
      return
    }
    const defaults: Record<string, string> = {}
    for (const item of selectedRun.items) {
      defaults[item.productId] = String(item.producedQuantity ?? item.expectedQuantity)
    }
    setProducedInputs(defaults)
    setDetailAction('view')

    const controller = new AbortController()
    setDetailLoading(true)
    fetch(`/api/production/preview?runId=${encodeURIComponent(selectedRun.id)}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status))
        return (await res.json()) as RunPreview
      })
      .then((data) => setDetailPreview(data))
      .catch(() => {
        if (controller.signal.aborted) return
        const fallback = buildFallbackPreview(
          selectedRun.items.map((i) => ({
            productId: i.productId,
            targetQuantity: i.targetQuantity,
            scale: i.scale,
          })),
          products,
          w.recipes,
          w.ingredients,
          !manager,
        )
        setDetailPreview(fallback)
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false)
      })
    return () => controller.abort()
  }, [selectedRun?.id, state.revision])

  // 월별 현황 조회
  useEffect(() => {
    if (tab !== 'monthly') return
    const controller = new AbortController()
    setMonthlyErr(false)
    fetch('/api/production/monthly?month=' + encodeURIComponent(month), {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((r) => {
        if (!r.ok) throw Error()
        return r.json()
      })
      .then((data: MonthlyProduction) => setMonthly(data))
      .catch(() => {
        if (!controller.signal.aborted) setMonthlyErr(true)
      })
    return () => controller.abort()
  }, [tab, month, state.revision])

  const productName = (id: string) => products.find((p) => p.id === id)?.name ?? id
  const recipeNameById = (id: string | null | undefined) => {
    if (!id) return null
    return newest.find((r) => r.id === id)?.name ?? w.recipes.find((r) => r.id === id)?.name ?? id
  }

  function updateDraftItem(index: number, patch: Partial<RunDraftItem>) {
    setDraftItems((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)))
    setRunFormError('')
  }

  async function saveRun(e: FormEvent) {
    e.preventDefault()
    const err = validateRunDraft(startDate, endDate, runName, draftItems, products)
    if (err) {
      setRunFormError(err)
      return
    }
    setRunFormError('')
    const ok = await mutate(
      '/api/production/runs',
      {
        run: {
          id: '',
          ...(runName.trim() ? { name: runName.trim() } : {}),
          startDate,
          endDate,
          note: runNote.trim(),
          items: draftItems.map((d) => ({
            productId: d.productId,
            targetQuantity: d.targetQuantity,
            scale: d.scale,
          })),
        },
      },
      '생산 기간을 등록했어요.',
    )
    if (ok) setCreatingRun(false)
  }

  async function submitCompleteRun() {
    if (!selectedRun) return
    const items = selectedRun.items.map((item) => {
      const raw = Number(producedInputs[item.productId])
      const qty = Number.isInteger(raw) && raw >= 0 ? raw : item.expectedQuantity
      return { productId: item.productId, producedQuantity: qty }
    })
    const ok = await mutate(
      `/api/production/runs/${encodeURIComponent(selectedRun.id)}/complete`,
      { items },
      '생산 기간을 완료하고 재고를 차감했어요.',
    )
    if (ok) setSelectedRunId(null)
  }

  async function submitCancelRun() {
    if (!selectedRun) return
    const ok = await mutate(
      `/api/production/runs/${encodeURIComponent(selectedRun.id)}/cancel`,
      {},
      '생산 기간을 취소했어요.',
    )
    if (ok) setSelectedRunId(null)
  }

  function openProductModal(existing?: SalesProduct) {
    setProdError('')
    if (existing) {
      setProdModal({
        id: existing.id,
        name: existing.name,
        price: String(Math.round(existing.price)),
        recipeId: existing.recipeId ?? newest[0]?.id ?? '',
        unitsPerBatch: existing.unitsPerBatch ? String(existing.unitsPerBatch) : '',
        active: existing.active,
      })
    } else {
      setProdModal({
        id: '',
        name: '',
        price: '12000',
        recipeId: newest[0]?.id ?? '',
        unitsPerBatch: '10',
        active: true,
      })
    }
  }

  async function saveProduct(e: FormEvent) {
    e.preventDefault()
    if (!prodModal) return
    const price = Number(prodModal.price)
    const unitsPerBatch = Number(prodModal.unitsPerBatch)
    const err = validateProductDraft({
      name: prodModal.name,
      price,
      recipeId: prodModal.recipeId,
      unitsPerBatch,
    })
    if (err) {
      setProdError(err)
      return
    }
    setProdError('')
    const ok = await mutate(
      '/api/products',
      {
        product: {
          id: prodModal.id,
          name: prodModal.name.trim(),
          price,
          recipeId: prodModal.recipeId,
          unitsPerBatch,
          active: prodModal.active,
        },
      },
      prodModal.id ? '판매 제품을 수정했어요.' : '판매 제품을 등록했어요.',
    )
    if (ok) setProdModal(null)
  }

  async function saveTarget(e: FormEvent) {
    e.preventDefault()
    if (!targetEdit) return
    const quantity = Number(targetEdit.quantity)
    if (!Number.isInteger(quantity) || quantity < 0) return
    const ok = await mutate(
      '/api/production/targets',
      { target: { productId: targetEdit.productId, month: targetEdit.month, quantity } },
      '월 생산 목표를 저장했어요.',
    )
    if (ok) setTargetEdit(null)
  }

  return (
    <div className="prod">
      <div className="prod-topbar">
        <div className="prod-tabs" role="tablist" aria-label="생산 관리 탭">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'runs'}
            className={`prod-tab${tab === 'runs' ? ' active' : ''}`}
            onClick={() => setTab('runs')}
          >
            <CalendarRange size={16} />
            생산 기간
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'products'}
            className={`prod-tab${tab === 'products' ? ' active' : ''}`}
            onClick={() => setTab('products')}
          >
            <Package size={16} />
            판매 제품
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'monthly'}
            className={`prod-tab${tab === 'monthly' ? ' active' : ''}`}
            onClick={() => setTab('monthly')}
          >
            <Target size={16} />
            월별 현황
          </button>
        </div>

        {tab === 'runs' && !creatingRun && (
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={openCreateRun}
          >
            <Plus size={17} />
            생산 기간 등록
          </button>
        )}

        {tab === 'products' && manager && (
          <button
            type="button"
            className="btn primary"
            disabled={busy || newest.length === 0}
            onClick={() => openProductModal()}
          >
            <Plus size={17} />
            제품 등록
          </button>
        )}
      </div>

      {/* 탭 1: 생산 기간 */}
      {tab === 'runs' && (
        <>
          {creatingRun && (
            <section className="prod-card" aria-label="새 생산 기간 등록">
              <div className="prod-head">
                <h2 className="prod-title">
                  <CalendarRange size={18} />
                  생산 기간 등록
                </h2>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => setCreatingRun(false)}
                >
                  닫기
                </button>
              </div>

              {configuredActiveProducts.length === 0 ? (
                <div className="prod-empty">
                  생산 기간에 넣을 활성 판매 제품이 없어요. ‘판매 제품’ 탭에서 레시피와 1배당 생산 개수를 먼저 설정해 주세요.
                </div>
              ) : (
                <form className="stack" onSubmit={saveRun}>
                  <div className="prod-form-grid cols-3">
                    <label className="field">
                      시작일
                      <input
                        type="date"
                        required
                        value={startDate}
                        onChange={(e) => {
                          const next = e.target.value
                          setStartDate(next)
                          if (endDate < next) setEndDate(next)
                        }}
                      />
                    </label>
                    <label className="field">
                      종료일 (최대 14일)
                      <input
                        type="date"
                        required
                        min={startDate}
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      생산 기간 이름 (선택)
                      <input
                        type="text"
                        maxLength={60}
                        placeholder="비우면 'M월 생산'으로 저장"
                        value={runName}
                        onChange={(e) => setRunName(e.target.value)}
                      />
                    </label>
                  </div>

                  <label className="field">
                    메모 (선택)
                    <input
                      type="text"
                      maxLength={300}
                      placeholder="예: 연말 대량 주문 대비 집중 생산"
                      value={runNote}
                      onChange={(e) => setRunNote(e.target.value)}
                    />
                  </label>

                  <div className="between wrap">
                    <h3>생산 품목 및 목표 수량</h3>
                    <button
                      type="button"
                      className="btn small"
                      disabled={draftItems.length >= Math.min(10, configuredActiveProducts.length)}
                      onClick={() => {
                        const next = configuredActiveProducts.find(
                          (p) => !draftItems.some((d) => d.productId === p.id),
                        )
                        if (next) {
                          setDraftItems([
                            ...draftItems,
                            {
                              productId: next.id,
                              targetQuantity: next.unitsPerBatch ?? 10,
                              scale: 1,
                            },
                          ])
                        }
                      }}
                    >
                      <Plus size={15} />
                      품목 추가
                    </button>
                  </div>

                  <div className="stack" style={{ gap: '8px' }}>
                    {draftItems.map((row, idx) => {
                      const prod = configuredActiveProducts.find((p) => p.id === row.productId)
                      return (
                        <div key={idx} className="prod-draft-row">
                          <label className="field prod-d-product">
                            판매 제품 #{idx + 1}
                            <select
                              value={row.productId}
                              onChange={(e) => {
                                const pid = e.target.value
                                const chosen = configuredActiveProducts.find((p) => p.id === pid)
                                const target = chosen?.unitsPerBatch ?? row.targetQuantity
                                const scale = chosen?.unitsPerBatch
                                  ? defaultScaleForTarget(target, chosen.unitsPerBatch)
                                  : 1
                                updateDraftItem(idx, {
                                  productId: pid,
                                  targetQuantity: target,
                                  scale,
                                })
                              }}
                            >
                              {configuredActiveProducts.map((p) => (
                                <option
                                  key={p.id}
                                  value={p.id}
                                  disabled={draftItems.some(
                                    (other, oi) => oi !== idx && other.productId === p.id,
                                  )}
                                >
                                  {p.name} (1배당 {p.unitsPerBatch}개)
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="field">
                            목표 수량 (개)
                            <input
                              type="number"
                              min={1}
                              max={100000}
                              step={1}
                              required
                              value={row.targetQuantity}
                              onChange={(e) => {
                                const nextTarget = Math.max(1, Number(e.target.value) || 1)
                                const nextScale = prod?.unitsPerBatch
                                  ? defaultScaleForTarget(nextTarget, prod.unitsPerBatch)
                                  : row.scale
                                updateDraftItem(idx, {
                                  targetQuantity: nextTarget,
                                  scale: nextScale,
                                })
                              }}
                            />
                          </label>
                          <label className="field">
                            적용 배수
                            <input
                              type="number"
                              min={0.001}
                              max={10000}
                              step="any"
                              required
                              value={row.scale}
                              onChange={(e) =>
                                updateDraftItem(idx, { scale: Number(e.target.value) || 0 })
                              }
                            />
                          </label>
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={`${idx + 1}번째 품목 삭제`}
                            disabled={draftItems.length <= 1}
                            onClick={() =>
                              setDraftItems((prev) => prev.filter((_, oi) => oi !== idx))
                            }
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      )
                    })}
                  </div>

                  {/* 배수 제안 표 */}
                  {previewLoading ? (
                    <p className="small muted">배수 제안과 필요 재료를 계산하는 중…</p>
                  ) : preview && preview.items.length > 0 ? (
                    <div className="stack">
                      <div className="between wrap">
                        <h3>배수 제안 및 예상 생산량</h3>
                        {previewUsingFallback && (
                          <span className="prod-badge warn">로컬 미리보기 (서버 v11 연결 전)</span>
                        )}
                      </div>

                      <div className="prod-table" role="table" aria-label="배수 제안표">
                        <div className="prod-row prod-thead cols-preview" role="row">
                          <span role="columnheader">제품</span>
                          <span className="prod-cell r" role="columnheader">목표</span>
                          <span className="prod-cell r" role="columnheader">정확 배수</span>
                          <span role="columnheader">0.5배 · 정수 제안 선택</span>
                          <span className="prod-cell r" role="columnheader">예상 생산</span>
                          <span className="prod-cell r" role="columnheader">남는 개수</span>
                        </div>
                        {preview.items.map((item) => {
                          const draftIdx = draftItems.findIndex(
                            (d) => d.productId === item.productId,
                          )
                          return (
                            <div key={item.productId} className="prod-row cols-preview" role="row">
                              <div className="prod-cell" role="cell">
                                <strong>{productName(item.productId)}</strong>
                                <div className="small muted num">1배당 {item.unitsPerBatch}개</div>
                              </div>
                              <div className="prod-cell r num" role="cell">
                                <span className="prod-mlabel">목표</span>
                                {item.targetQuantity}개
                              </div>
                              <div className="prod-cell r num" role="cell">
                                <span className="prod-mlabel">정확 배수</span>
                                {item.exactScale}배
                              </div>
                              <div className="prod-cell" role="cell">
                                <div className="prod-sugs">
                                  {item.suggestions.map((s) => {
                                    const active = Math.abs(item.scale - s.scale) < 0.0001
                                    const surplus = s.quantity - item.targetQuantity
                                    return (
                                      <button
                                        key={s.scale}
                                        type="button"
                                        className={`prod-sug-btn${active ? ' active' : ''}`}
                                        onClick={() => {
                                          if (draftIdx >= 0) {
                                            updateDraftItem(draftIdx, { scale: s.scale })
                                          }
                                        }}
                                      >
                                        {s.scale}배 → {s.quantity}개 ({surplus >= 0 ? `+${surplus}` : surplus})
                                      </button>
                                    )
                                  })}
                                </div>
                              </div>
                              <div className="prod-cell r num" role="cell">
                                <span className="prod-mlabel">예상 생산</span>
                                <strong>{item.expectedQuantity}개</strong>
                              </div>
                              <div className="prod-cell r num" role="cell">
                                <span className="prod-mlabel">남는 개수</span>
                                <span className={item.surplus < 0 ? 'prod-short' : 'prod-ok'}>
                                  {item.surplus >= 0 ? `+${item.surplus}개` : `${item.surplus}개`}
                                </span>
                              </div>
                            </div>
                          )
                        })}
                      </div>

                      <h3>필요한 재료 (분류별)</h3>
                      <NeedsGroupedTable needs={preview.needs} ingredients={w.ingredients} />

                      {manager && (
                        <div className="prod-summary-strip num">
                          <span>
                            예상 재료비 <strong>{won(preview.cost)}</strong>
                          </span>
                          <span>
                            부족분 구매 예상액 <strong>{won(preview.amount)}</strong>
                          </span>
                        </div>
                      )}
                    </div>
                  ) : null}

                  {runFormError && (
                    <p role="alert" className="prod-error">
                      {runFormError}
                    </p>
                  )}

                  <div className="prod-actions">
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setCreatingRun(false)}
                    >
                      취소
                    </button>
                    <button type="submit" className="btn primary" disabled={busy}>
                      생산 기간 저장
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}

          {/* 생산 기간 행 단위 표 */}
          <section className="prod-card">
            <div className="prod-head">
              <h2 className="prod-title">
                <CalendarRange size={18} />
                생산 기간 목록
              </h2>
              <span className="prod-badge num">{runs.length}건</span>
            </div>

            {runs.length === 0 ? (
              <div className="prod-empty">
                등록된 생산 기간이 없어요. 상단의 ‘생산 기간 등록’으로 일정과 목표 수량을 추가해 보세요.
              </div>
            ) : (
              <div className="prod-table" role="table" aria-label="생산 기간 목록표">
                <div className="prod-row prod-thead cols-runs" role="row">
                  <span role="columnheader">기간</span>
                  <span role="columnheader">생산 이름</span>
                  <span role="columnheader">품목 · 수량</span>
                  <span role="columnheader">상태</span>
                  <span className="prod-cell r" role="columnheader">상세</span>
                </div>
                {runs.map((run) => (
                  <div key={run.id} className="prod-row cols-runs" role="row">
                    <div className="prod-cell num" role="cell">
                      <span className="prod-mlabel">기간</span>
                      <strong>{formatRunRange(run.startDate, run.endDate)}</strong>
                    </div>
                    <div className="prod-cell" role="cell">
                      <strong>{run.name}</strong>
                      {run.note && <div className="small muted">{run.note}</div>}
                    </div>
                    <div className="prod-cell small num" role="cell">
                      <span className="prod-mlabel">품목</span>
                      {run.items
                        .map(
                          (i) =>
                            `${productName(i.productId)} ${i.producedQuantity ?? i.expectedQuantity}개 (${i.scale}배)`,
                        )
                        .join(' · ')}
                    </div>
                    <div className="prod-cell" role="cell">
                      <span
                        className={`prod-badge ${
                          run.status === 'planned'
                            ? 'ok'
                            : run.status === 'cancelled'
                              ? 'danger'
                              : ''
                        }`}
                      >
                        {statusLabel[run.status] ?? run.status}
                      </span>
                    </div>
                    <div className="prod-cell r" role="cell">
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => setSelectedRunId(run.id)}
                      >
                        상세
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 기존 예정 batches: 이전 생산 일정 접이식 표 (완료·취소만) */}
          {legacyBatches.length > 0 && (
            <details className="prod-legacy">
              <summary>
                <span>이전 생산 일정 (기존 단건 생산 · {legacyBatches.length}건)</span>
                <span className="small muted">펼쳐서 완료·취소 처리</span>
              </summary>
              <div className="prod-legacy-body">
                <div className="prod-table" role="table" aria-label="이전 생산 일정표">
                  <div className="prod-row prod-thead cols-legacy" role="row">
                    <span role="columnheader">생산일</span>
                    <span role="columnheader">이름</span>
                    <span className="prod-cell r" role="columnheader">수량</span>
                    <span role="columnheader">상태</span>
                    <span className="prod-cell r" role="columnheader">처리</span>
                  </div>
                  {legacyBatches.map((b) => (
                    <div key={b.id} className="prod-row cols-legacy" role="row">
                      <div className="prod-cell num" role="cell">
                        <span className="prod-mlabel">생산일</span>
                        {b.date}
                      </div>
                      <div className="prod-cell" role="cell">
                        <strong>{b.name}</strong>
                      </div>
                      <div className="prod-cell r num" role="cell">
                        <span className="prod-mlabel">수량</span>
                        {b.quantity}개
                      </div>
                      <div className="prod-cell" role="cell">
                        <span className="prod-badge">{statusLabel[b.status] ?? b.status}</span>
                      </div>
                      <div className="prod-cell r" role="cell">
                        {b.status === 'planned' ? (
                          <div className="row wrap" style={{ justifyContent: 'flex-end', gap: '6px' }}>
                            <button
                              type="button"
                              className="btn small primary"
                              disabled={busy}
                              onClick={() => setLegacyAction({ batch: b, op: 'complete' })}
                            >
                              완료
                            </button>
                            <button
                              type="button"
                              className="btn small danger"
                              disabled={busy}
                              onClick={() => setLegacyAction({ batch: b, op: 'cancel' })}
                            >
                              취소
                            </button>
                          </div>
                        ) : (
                          <span className="small muted">—</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </details>
          )}
        </>
      )}

      {/* 탭 2: 판매 제품 */}
      {tab === 'products' && (
        <section className="prod-card">
          <div className="prod-head">
            <div>
              <h2 className="prod-title">
                <Package size={18} />
                판매 제품 목록
              </h2>
              <p className="small muted">
                레시피와 1배당 생산 개수를 설정하면 생산 기간 등록 시 목표 수량에 맞춰 배수가 자동 제안돼요.
              </p>
            </div>
            <span className="prod-badge num">{products.length}종</span>
          </div>

          {products.length === 0 ? (
            <div className="prod-empty">등록된 판매 제품이 없어요.</div>
          ) : (
            <div className="prod-table" role="table" aria-label="판매 제품 목록표">
              <div
                className={`prod-row prod-thead ${manager ? 'cols-products' : 'cols-products-staff'}`}
                role="row"
              >
                <span role="columnheader">제품명</span>
                <span role="columnheader">연결 레시피</span>
                <span className="prod-cell r" role="columnheader">1배당 개수</span>
                {manager && <span className="prod-cell r" role="columnheader">판매가</span>}
                <span role="columnheader">상태</span>
                {manager && <span className="prod-cell r" role="columnheader">수정</span>}
              </div>
              {products.map((pr) => {
                const configured = isConfiguredProduct(pr)
                const recName = recipeNameById(pr.recipeId)
                return (
                  <div
                    key={pr.id}
                    className={`prod-row ${manager ? 'cols-products' : 'cols-products-staff'}`}
                    role="row"
                  >
                    <div className="prod-cell" role="cell">
                      <strong>{pr.name}</strong>
                    </div>
                    <div className="prod-cell" role="cell">
                      <span className="prod-mlabel">레시피</span>
                      {recName ? recName : <span className="prod-badge warn">설정 필요</span>}
                    </div>
                    <div className="prod-cell r num" role="cell">
                      <span className="prod-mlabel">1배당 개수</span>
                      {pr.unitsPerBatch ? `${pr.unitsPerBatch}개` : <span className="prod-badge warn">설정 필요</span>}
                    </div>
                    {manager && (
                      <div className="prod-cell r num" role="cell">
                        <span className="prod-mlabel">판매가</span>
                        <strong>{won(pr.price)}</strong>
                      </div>
                    )}
                    <div className="prod-cell" role="cell">
                      <div className="row wrap" style={{ gap: '4px' }}>
                        <span className={`prod-badge ${pr.active ? 'ok' : ''}`}>
                          {pr.active ? '활성' : '비활성'}
                        </span>
                        {!configured && <span className="prod-badge warn">설정 필요</span>}
                      </div>
                    </div>
                    {manager && (
                      <div className="prod-cell r" role="cell">
                        <button
                          type="button"
                          className="btn small"
                          aria-label={`${pr.name} 수정`}
                          onClick={() => openProductModal(pr)}
                        >
                          <Pencil size={15} />
                          수정
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* 탭 3: 월별 현황 */}
      {tab === 'monthly' && (
        <section className="prod-card">
          <div className="prod-month-bar">
            <div className="row">
              <button
                type="button"
                className="icon-btn"
                aria-label="이전 달"
                onClick={() => setMonth((m) => shiftMonth(m, -1))}
              >
                <ChevronLeft />
              </button>
              <strong className="num">{formatMonth(month)}</strong>
              <button
                type="button"
                className="icon-btn"
                aria-label="다음 달"
                onClick={() => setMonth((m) => shiftMonth(m, 1))}
              >
                <ChevronRight />
              </button>
            </div>
            <button
              type="button"
              className="btn small"
              onClick={() => setMonth(state.today.slice(0, 7))}
            >
              이번 달
            </button>
          </div>

          {monthlyErr ? (
            <p className="prod-error">월별 생산 현황을 불러오지 못했어요.</p>
          ) : !monthly ? (
            <p className="muted">월별 현황을 불러오는 중…</p>
          ) : monthly.products.length === 0 ? (
            <div className="prod-empty">표시할 월별 생산 현황이 없어요.</div>
          ) : (
            <div className="prod-table" role="table" aria-label="월별 생산 현황표">
              <div className="prod-row prod-thead cols-monthly" role="row">
                <span role="columnheader">제품명</span>
                <span className="prod-cell r" role="columnheader">월 목표</span>
                <span className="prod-cell r" role="columnheader">예정 / 완료</span>
                <span className="prod-cell r" role="columnheader">재고</span>
                <span className="prod-cell r" role="columnheader">주문 / 미출고</span>
                <span className="prod-cell r" role="columnheader">판매 가능</span>
                <span className="prod-cell r" role="columnheader">목표</span>
              </div>
              {monthly.products.map((row) => (
                <div key={row.productId ?? row.name} className="prod-row cols-monthly" role="row">
                  <div className="prod-cell" role="cell">
                    <strong>{row.name}</strong>
                  </div>
                  <div className="prod-cell r num" role="cell">
                    <span className="prod-mlabel">월 목표</span>
                    {row.target}개
                  </div>
                  <div className="prod-cell r num" role="cell">
                    <span className="prod-mlabel">예정/완료</span>
                    {row.planned} / {row.completed}개
                  </div>
                  <div className="prod-cell r num" role="cell">
                    <span className="prod-mlabel">재고</span>
                    {row.stock}개
                  </div>
                  <div className="prod-cell r num" role="cell">
                    <span className="prod-mlabel">주문/미출고</span>
                    {row.ordered} / {row.open}개
                  </div>
                  <div className="prod-cell r num" role="cell">
                    <span className="prod-mlabel">판매 가능</span>
                    <span className={row.available < 0 ? 'prod-short' : 'prod-ok'}>
                      {row.available < 0 ? `부족 ${Math.abs(row.available)}개` : `${row.available}개`}
                    </span>
                  </div>
                  <div className="prod-cell r" role="cell">
                    {manager && row.productId ? (
                      <button
                        type="button"
                        className="btn small"
                        onClick={() =>
                          setTargetEdit({
                            productId: row.productId!,
                            name: row.name,
                            month,
                            quantity: String(row.target),
                          })
                        }
                      >
                        설정
                      </button>
                    ) : (
                      <span className="small muted">—</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 생산 기간 상세 / 완료 / 취소 모달 */}
      {selectedRun && (
        <Modal
          title={
            detailAction === 'complete'
              ? '생산 기간 완료'
              : detailAction === 'cancel'
                ? '생산 기간 취소'
                : `${selectedRun.name} 상세`
          }
          onClose={() => setSelectedRunId(null)}
        >
          <div className="stack">
            <div className="between wrap">
              <span className="num">
                <strong>{formatRunRange(selectedRun.startDate, selectedRun.endDate)}</strong>
              </span>
              <span className="prod-badge">{statusLabel[selectedRun.status] ?? selectedRun.status}</span>
            </div>
            {selectedRun.note && <p className="notice">{selectedRun.note}</p>}

            {detailAction === 'view' && (
              <>
                <div className="prod-table" role="table" aria-label="생산 품목 상세">
                  <div className="prod-row prod-thead" style={{ gridTemplateColumns: 'minmax(0,1.4fr) 72px 72px 84px' }} role="row">
                    <span>제품</span>
                    <span className="prod-cell r">목표</span>
                    <span className="prod-cell r">배수</span>
                    <span className="prod-cell r">
                      {selectedRun.status === 'completed' ? '실제 생산' : '예상 생산'}
                    </span>
                  </div>
                  {selectedRun.items.map((item) => (
                    <div
                      key={item.productId}
                      className="prod-row"
                      style={{ gridTemplateColumns: 'minmax(0,1.4fr) 72px 72px 84px' }}
                      role="row"
                    >
                      <strong>{productName(item.productId)}</strong>
                      <span className="prod-cell r num">{item.targetQuantity}개</span>
                      <span className="prod-cell r num">{item.scale}배</span>
                      <strong className="prod-cell r num">
                        {item.producedQuantity ?? item.expectedQuantity}개
                      </strong>
                    </div>
                  ))}
                </div>

                <h3>필요 재료 목록</h3>
                {detailLoading ? (
                  <p className="small muted">재료 목록을 불러오는 중…</p>
                ) : detailPreview ? (
                  <>
                    <NeedsGroupedTable needs={detailPreview.needs} ingredients={w.ingredients} />
                    {manager && (
                      <div className="prod-summary-strip num">
                        <span>
                          재료비 <strong>{won(detailPreview.cost)}</strong>
                        </span>
                        <span>
                          부족분 구매 예상액 <strong>{won(detailPreview.amount)}</strong>
                        </span>
                      </div>
                    )}
                  </>
                ) : null}

                <button
                  type="button"
                  className="btn block"
                  onClick={() => {
                    const s = selectedRun.startDate
                    const e = selectedRun.endDate
                    setSelectedRunId(null)
                    setRange(s, e)
                    go('shopping')
                  }}
                >
                  <ShoppingBasket size={17} />
                  장보기에서 보기 ({selectedRun.startDate.slice(5)} ~ {selectedRun.endDate.slice(5)})
                </button>

                {selectedRun.status === 'planned' && (
                  <div className="row">
                    <button
                      type="button"
                      className="btn danger block"
                      disabled={busy}
                      onClick={() => setDetailAction('cancel')}
                    >
                      <XCircle size={17} />
                      일정 취소
                    </button>
                    <button
                      type="button"
                      className="btn primary block"
                      disabled={busy}
                      onClick={() => setDetailAction('complete')}
                    >
                      <CheckCircle2 size={17} />
                      생산 완료
                    </button>
                  </div>
                )}
              </>
            )}

            {detailAction === 'complete' && (
              <div className="stack">
                <p className="notice">
                  제품별 실제 생산 개수를 확인해 주세요. 완료하면 한 번만 원재료를 차감하며 되돌릴 수 없어요.
                </p>
                {selectedRun.items.map((item) => (
                  <label className="field" key={item.productId}>
                    {productName(item.productId)} 실제 생산 개수 (예상 {item.expectedQuantity}개)
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      step={1}
                      value={producedInputs[item.productId] ?? String(item.expectedQuantity)}
                      onChange={(e) =>
                        setProducedInputs((prev) => ({
                          ...prev,
                          [item.productId]: e.target.value,
                        }))
                      }
                    />
                  </label>
                ))}
                <div className="row">
                  <button
                    type="button"
                    className="btn block"
                    disabled={busy}
                    onClick={() => setDetailAction('view')}
                  >
                    돌아가기
                  </button>
                  <button
                    type="button"
                    className="btn primary block"
                    disabled={busy}
                    onClick={() => void submitCompleteRun()}
                  >
                    완료 및 재고 차감
                  </button>
                </div>
              </div>
            )}

            {detailAction === 'cancel' && (
              <div className="stack">
                <p className="warning">
                  <AlertTriangle size={15} style={{ verticalAlign: 'text-bottom' }} /> 이 생산 기간을 취소하면 예약 소요량과 장보기 목록에서 제외돼요.
                </p>
                <div className="row">
                  <button
                    type="button"
                    className="btn block"
                    disabled={busy}
                    onClick={() => setDetailAction('view')}
                  >
                    돌아가기
                  </button>
                  <button
                    type="button"
                    className="btn danger block"
                    disabled={busy}
                    onClick={() => void submitCancelRun()}
                  >
                    취소 확정
                  </button>
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* 이전 생산 일정 완료/취소 확인 모달 (소비기한 입력 없음) */}
      {legacyAction && (
        <Modal
          title={legacyAction.op === 'complete' ? '이전 생산 완료' : '이전 생산 취소'}
          onClose={() => setLegacyAction(null)}
        >
          <div className="stack">
            <h3>
              {legacyAction.batch.name} · {legacyAction.batch.quantity}개 ({shortDate(legacyAction.batch.date)})
            </h3>
            <p className="warning">
              {legacyAction.op === 'complete'
                ? '필요한 원재료를 보유 재고에서 차감해요. 완료 후에는 되돌릴 수 없어요.'
                : '예정 사용량과 장보기 목록에서 제외합니다.'}
            </p>
            <div className="row">
              <button
                type="button"
                className="btn block"
                disabled={busy}
                onClick={() => setLegacyAction(null)}
              >
                돌아가기
              </button>
              <button
                type="button"
                className={`btn block ${legacyAction.op === 'complete' ? 'primary' : 'danger'}`}
                disabled={busy}
                onClick={async () => {
                  const ok = await mutate(
                    `/api/batches/${encodeURIComponent(legacyAction.batch.id)}/${legacyAction.op}`,
                    {},
                    legacyAction.op === 'complete'
                      ? '이전 생산을 완료하고 재고를 차감했어요.'
                      : '이전 생산을 취소했어요.',
                  )
                  if (ok) setLegacyAction(null)
                }}
              >
                {legacyAction.op === 'complete' ? '완료 및 차감' : '취소 확정'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* 판매 제품 추가/수정 모달 (제품명, 판매가, 레시피 선택, 1배당 생산 개수만) */}
      {prodModal && (
        <Modal
          title={prodModal.id ? '판매 제품 수정' : '판매 제품 등록'}
          onClose={() => setProdModal(null)}
        >
          <form className="stack" onSubmit={saveProduct}>
            <label className="field">
              제품명
              <input
                type="text"
                required
                maxLength={60}
                value={prodModal.name}
                onChange={(e) => setProdModal({ ...prodModal, name: e.target.value })}
              />
            </label>
            <label className="field">
              판매가 (원)
              <input
                type="number"
                required
                min={0}
                max={1000000000}
                step={1}
                value={prodModal.price}
                onChange={(e) => setProdModal({ ...prodModal, price: e.target.value })}
              />
            </label>
            <label className="field">
              연결 레시피 (최신 버전 적용)
              <select
                required
                value={prodModal.recipeId}
                onChange={(e) => setProdModal({ ...prodModal, recipeId: e.target.value })}
              >
                {newest.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} (v{r.version})
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              1배당 생산 개수 (개)
              <input
                type="number"
                required
                min={1}
                max={100000}
                step={1}
                placeholder="예: 12"
                value={prodModal.unitsPerBatch}
                onChange={(e) => setProdModal({ ...prodModal, unitsPerBatch: e.target.value })}
              />
            </label>
            <label className="row" style={{ minHeight: '44px', gap: '8px' }}>
              <input
                type="checkbox"
                checked={prodModal.active}
                onChange={(e) => setProdModal({ ...prodModal, active: e.target.checked })}
              />
              활성 제품 (생산 기간 등록에 표시)
            </label>
            {prodError && (
              <p role="alert" className="prod-error">
                {prodError}
              </p>
            )}
            <button type="submit" className="btn primary" disabled={busy}>
              제품 저장
            </button>
          </form>
        </Modal>
      )}

      {/* 월 생산 목표 모달 */}
      {targetEdit && (
        <Modal title="월 생산 목표 설정" onClose={() => setTargetEdit(null)}>
          <form className="stack" onSubmit={saveTarget}>
            <p className="notice">
              {targetEdit.name} · {formatMonth(targetEdit.month)}
            </p>
            <label className="field">
              월 목표 수량 (개)
              <input
                type="number"
                required
                min={0}
                max={100000}
                step={1}
                value={targetEdit.quantity}
                onChange={(e) => setTargetEdit({ ...targetEdit, quantity: e.target.value })}
              />
            </label>
            <button type="submit" className="btn primary" disabled={busy}>
              목표 저장
            </button>
          </form>
        </Modal>
      )}
    </div>
  )
}
