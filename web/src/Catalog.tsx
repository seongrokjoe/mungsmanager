import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ExternalLink,
  Pencil,
  Plus,
  ReceiptText,
  Tag,
  Trash2,
  TrendingUp,
} from 'lucide-react'
import type { Props } from './types'
import { DataList, Modal, grams, won, type ListColumn } from './ui'
import type {
  CatalogState,
  ConfirmedReceipt,
  PriceChange,
  ReceiptItem,
  ReceiptPreview,
  SupplierProduct,
} from './catalogTypes'
import {
  buildUnitPriceSeries,
  canConfirmReceiptPreview,
  computeChartCoords,
  formatHistoryDateTime,
  formatUnitPrice,
  isSafeExternalUrl,
  parseReceiptShippingFee,
  priceSourceLabel,
  receiptMatchLabel,
  sortCatalogProducts,
  unitPricePerGram,
  validateCatalogDraft,
  validateReceiptDraft,
  type ReceiptItemDraft,
} from './catalogMath'
import './catalog.css'

type CatalogTab = 'products' | 'receipts'

interface EditorForm {
  id: string
  ingredientId: string
  isDefault: boolean
  supplier: string
  name: string
  packGrams: string
  packPrice: string
  shippingFee: string
  freeShippingThreshold: string
  leadDays: string
  priority: string
  url: string
  soldOut: boolean
  active: boolean
}

const emptyReceiptRow = (): ReceiptItemDraft => ({
  name: '',
  quantity: '1',
  amount: '',
  expiresAt: '',
})

function UnitPriceChart({ history, ingredientName }: { history: PriceChange[]; ingredientName: string }) {
  const series = useMemo(() => buildUnitPriceSeries(history), [history])
  const width = 560
  const height = 210
  const padX = 56
  const padY = 26
  const { coords, min, max } = useMemo(
    () => computeChartCoords(series, width, height, padX, padY),
    [series],
  )

  if (coords.length === 0) {
    return (
      <div className="cat-empty">
        아직 가격 변동 이력이 없어요. 상품 가격이나 포장 중량을 수정하거나 영수증을 등록하면 g당 단가 변화가 여기에 표시됩니다.
      </div>
    )
  }

  const polylinePoints = coords.map((c) => `${c.x},${c.y}`).join(' ')
  const midVal = (min + max) / 2
  const plotBottom = height - padY
  const plotMid = padY + (height - padY * 2) / 2
  const xStep = Math.max(1, Math.ceil(coords.length / 6))

  return (
    <div className="cat-chart-wrap">
      <svg
        className="cat-chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${ingredientName} g당 단가 추이 꺾은선 차트`}
      >
        <line x1={padX} y1={padY} x2={width - padX} y2={padY} className="cat-chart-grid" />
        <line x1={padX} y1={plotMid} x2={width - padX} y2={plotMid} className="cat-chart-grid" />
        <line x1={padX} y1={plotBottom} x2={width - padX} y2={plotBottom} className="cat-chart-axis" />

        <text x={padX - 6} y={padY + 4} textAnchor="end" className="cat-chart-label">
          {formatUnitPrice(max)}
        </text>
        <text x={padX - 6} y={plotMid + 4} textAnchor="end" className="cat-chart-label">
          {formatUnitPrice(midVal)}
        </text>
        <text x={padX - 6} y={plotBottom + 4} textAnchor="end" className="cat-chart-label">
          {formatUnitPrice(min)}
        </text>

        <polyline points={polylinePoints} className="cat-chart-line" />

        {coords.map((c, idx) => {
          const isFirst = idx === 0
          const isLast = idx === coords.length - 1
          const showX = isFirst || isLast || idx % xStep === 0
          const showVal = coords.length <= 6 || isFirst || isLast
          const labelY = c.y < padY + 18 ? c.y + 18 : c.y - 10
          return (
            <g key={`${c.point.at}-${idx}`}>
              <circle
                cx={c.x}
                cy={c.y}
                r={isLast ? 4.5 : 3.5}
                className={`cat-chart-dot${isLast ? ' latest' : ''}`}
              >
                <title>
                  {`${c.point.label} · ${c.point.supplier} ${c.point.productName} · ${formatUnitPrice(c.point.unitPrice)} (${priceSourceLabel(c.point.source)})`}
                </title>
              </circle>
              {showVal && (
                <text x={c.x} y={labelY} textAnchor="middle" className="cat-chart-val">
                  {formatUnitPrice(c.point.unitPrice)}
                </text>
              )}
              {showX && (
                <text x={c.x} y={height - 6} textAnchor="middle" className="cat-chart-label">
                  {c.point.label}
                </text>
              )}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

export default function Catalog(props: Props) {
  const state = props.state as CatalogState
  const canManage = props.session.role !== 'staff'
  const ingredients = state.workshop.ingredients
  const catalog = state.workshop.catalog ?? []
  const confirmedReceipts: ConfirmedReceipt[] = useMemo(
    () =>
      [...(state.workshop.receipts ?? [])].sort((a, b) =>
        b.confirmedAt.localeCompare(a.confirmedAt),
      ),
    [state.workshop.receipts],
  )

  const [tab, setTab] = useState<CatalogTab>('products')
  const [selectedIngredientId, setSelectedIngredientId] = useState<string>(
    () => ingredients[0]?.id ?? '',
  )
  const [history, setHistory] = useState<PriceChange[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')

  const [editor, setEditor] = useState<EditorForm | null>(null)
  const [editorError, setEditorError] = useState('')
  const [detailProductId, setDetailProductId] = useState<string | null>(null)
  const [detailReceiptId, setDetailReceiptId] = useState<string | null>(null)

  // 영수증 등록 상태
  const [receiptSupplier, setReceiptSupplier] = useState('')
  const [receiptDate, setReceiptDate] = useState(state.today)
  const [receiptShippingFee, setReceiptShippingFee] = useState('')
  const [receiptRows, setReceiptRows] = useState<ReceiptItemDraft[]>([emptyReceiptRow()])
  const [preview, setPreview] = useState<ReceiptPreview | null>(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [receiptError, setReceiptError] = useState('')

  useEffect(() => {
    if (!ingredients.some((i) => i.id === selectedIngredientId)) {
      setSelectedIngredientId(ingredients[0]?.id ?? '')
    }
  }, [ingredients, selectedIngredientId])

  useEffect(() => {
    if (!canManage || !selectedIngredientId) return
    let active = true
    setHistoryLoading(true)
    setHistoryError('')
    fetch(`/api/catalog/history?ingredientId=${encodeURIComponent(selectedIngredientId)}`, {
      cache: 'no-store',
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null)
        if (!res.ok || !Array.isArray(data)) {
          throw new Error(data?.message ?? '단가 이력을 불러오지 못했어요.')
        }
        return data as PriceChange[]
      })
      .then((rows) => {
        if (!active) return
        setHistory(rows)
      })
      .catch((err: unknown) => {
        if (!active) return
        setHistory([])
        setHistoryError(err instanceof Error ? err.message : '단가 이력을 불러오지 못했어요.')
      })
      .finally(() => {
        if (active) setHistoryLoading(false)
      })
    return () => {
      active = false
    }
  }, [canManage, selectedIngredientId, state.revision])

  const selectedIngredient = ingredients.find((i) => i.id === selectedIngredientId)
  const productsByIngredient = useMemo(() => {
    const map = new Map<string, SupplierProduct[]>()
    for (const p of catalog) {
      const list = map.get(p.ingredientId) ?? []
      list.push(p)
      map.set(p.ingredientId, list)
    }
    return map
  }, [catalog])

  const selectedProducts = useMemo(
    () => sortCatalogProducts(productsByIngredient.get(selectedIngredientId) ?? []),
    [productsByIngredient, selectedIngredientId],
  )
  const detailProduct = detailProductId ? catalog.find((p) => p.id === detailProductId) ?? null : null
  const detailReceipt = detailReceiptId ? confirmedReceipts.find((r) => r.id === detailReceiptId) ?? null : null

  const productColumns: ListColumn<SupplierProduct>[] = useMemo(() => [
    {
      key: 'name',
      label: '상품명 · 구매처',
      width: 'minmax(0, 1.8fr)',
      mobileRole: 'primary',
      sortValue: (p) => p.name,
      render: (p) => (
        <>
          <span className="dl-title">{p.name}</span>
          <span className="dl-sub"> · {p.supplier || '구매처 미지정'}</span>
        </>
      ),
    },
    {
      key: 'pack',
      label: '포장 · 가격',
      width: '132px',
      align: 'right',
      mobileRole: 'secondary',
      sortValue: (p) => p.packPrice,
      render: (p) => <span className="dl-sub">{grams(p.packGrams)} · {won(p.packPrice)}</span>,
    },
    {
      key: 'unit',
      label: 'g당 단가',
      width: '96px',
      align: 'right',
      mobileRole: 'right',
      sortValue: (p) => unitPricePerGram(p.packPrice, p.packGrams),
      render: (p) => <b className="dl-accent-text">{formatUnitPrice(unitPricePerGram(p.packPrice, p.packGrams))}</b>,
    },
    {
      key: 'shipping',
      label: '배송',
      width: '108px',
      align: 'right',
      mobileRole: 'hide',
      sortValue: (p) => p.shippingFee,
      render: (p) => (
        <span className="dl-sub">
          {p.shippingFee > 0 ? won(p.shippingFee) : '무료'} · {p.leadDays === 0 ? '당일' : `${p.leadDays}일`}
        </span>
      ),
    },
    {
      key: 'status',
      label: '상태',
      width: '88px',
      align: 'center',
      mobileRole: 'rightSub',
      sortValue: (p) => (p.soldOut ? 2 : !p.active ? 3 : p.priority),
      render: (p) => {
        if (p.soldOut) return <span className="dl-status danger">품절</span>
        if (!p.active) return <span className="dl-status muted">비활성</span>
        if (p.isDefault) return <span className="dl-status">기본 · {p.priority}순위</span>
        return <span className="dl-status">{p.priority}순위</span>
      },
    },
  ], [])

  const receiptColumns: ListColumn<ConfirmedReceipt>[] = useMemo(() => [
    {
      key: 'date',
      label: '구매일',
      width: '104px',
      mobileRole: 'secondary',
      sortValue: (r) => r.date,
      render: (r) => <span className="dl-sub">{r.date}</span>,
    },
    {
      key: 'supplier',
      label: '구매처',
      width: 'minmax(0, 1.5fr)',
      mobileRole: 'primary',
      sortValue: (r) => r.supplier,
      render: (r) => <span className="dl-title">{r.supplier}</span>,
    },
    {
      key: 'count',
      label: '품목',
      width: '74px',
      align: 'right',
      mobileRole: 'meta',
      sortValue: (r) => r.lines.length,
      render: (r) => <span className="dl-sub">{r.lines.length}건</span>,
    },
    {
      key: 'total',
      label: '합계 금액',
      width: '124px',
      align: 'right',
      mobileRole: 'right',
      sortValue: (r) => r.lines.reduce((s, l) => s + l.item.amount, 0) + (r.shippingFee ?? 0),
      render: (r) => {
        const itemsSum = r.lines.reduce((s, l) => s + l.item.amount, 0)
        const ship = r.shippingFee ?? 0
        return (
          <span>
            <b>{won(itemsSum + ship)}</b>
            {ship > 0 && <span className="dl-sub"> (배송 {won(ship)})</span>}
          </span>
        )
      },
    },
    {
      key: 'actor',
      label: '등록',
      width: '126px',
      align: 'right',
      mobileRole: 'rightSub',
      render: (r) => <span className="dl-sub">{r.actor} · {formatHistoryDateTime(r.confirmedAt)}</span>,
    },
  ], [])

  const supplierNames = useMemo(() => {
    const set = new Set<string>()
    for (const p of catalog) {
      if (p.supplier.trim()) set.add(p.supplier.trim())
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'ko'))
  }, [catalog])

  const supplierActiveProductNames = useMemo(() => {
    const target = receiptSupplier.trim()
    if (!target) return []
    return catalog
      .filter((p) => p.active && p.supplier === target)
      .map((p) => p.name)
  }, [catalog, receiptSupplier])

  const ingredientName = (id: string | null) =>
    id ? (ingredients.find((i) => i.id === id)?.name ?? id) : '미연결'

  if (!canManage) {
    return (
      <section className="cat">
        <div className="cat-guard">
          <h2>대표·관리자 전용 화면이에요</h2>
          <p className="muted">
            구매처 상품 가격, 단가 이력, 영수증 등록은 대표 또는 관리자 계정에서만 이용할 수 있어요.
          </p>
          <button className="btn primary" onClick={() => props.go('shopping')}>
            장보기로 이동
          </button>
        </div>
      </section>
    )
  }

  function openAddModal() {
    const ing = selectedIngredient ?? ingredients[0]
    if (!ing) return
    const existing = productsByIngredient.get(ing.id) ?? []
    const nextPriority = existing.reduce((max, p) => Math.max(max, p.priority), 0) + 1
    setEditorError('')
    setEditor({
      id: '',
      ingredientId: ing.id,
      isDefault: false,
      supplier: ing.supplier || '',
      name: `${ing.name} 대체 상품`,
      packGrams: String(ing.packGrams || 1000),
      packPrice: String(Math.round(ing.packPrice || 0)),
      shippingFee: '3000',
      freeShippingThreshold: '50000',
      leadDays: '1',
      priority: String(nextPriority),
      url: '',
      soldOut: false,
      active: true,
    })
  }

  function openEditModal(product: SupplierProduct) {
    setEditorError('')
    setEditor({
      id: product.id,
      ingredientId: product.ingredientId,
      isDefault: Boolean(product.isDefault),
      supplier: product.supplier,
      name: product.name,
      packGrams: String(product.packGrams),
      packPrice: String(Math.round(product.packPrice)),
      shippingFee: String(Math.round(product.shippingFee)),
      freeShippingThreshold: String(Math.round(product.freeShippingThreshold)),
      leadDays: String(product.leadDays),
      priority: String(product.priority),
      url: product.url ?? '',
      soldOut: product.soldOut,
      active: product.active,
    })
  }

  async function saveEditor(e: React.FormEvent) {
    e.preventDefault()
    if (!editor) return
    const packGrams = Number(editor.packGrams)
    const packPrice = Number(editor.packPrice)
    const shippingFee = Number(editor.shippingFee)
    const freeShippingThreshold = Number(editor.freeShippingThreshold)
    const leadDays = Number(editor.leadDays)
    const priority = Number(editor.priority)

    const err = validateCatalogDraft({
      isDefault: editor.isDefault,
      supplier: editor.supplier,
      name: editor.name,
      packGrams,
      packPrice,
      shippingFee,
      freeShippingThreshold,
      leadDays,
      priority,
      url: editor.url,
    })
    if (err) {
      setEditorError(err)
      return
    }
    setEditorError('')
    const ok = await props.mutate(
      '/api/catalog',
      {
        product: {
          id: editor.id,
          ingredientId: editor.ingredientId,
          supplier: editor.supplier.trim(),
          name: editor.name.trim(),
          packGrams,
          packPrice,
          url: editor.url.trim(),
          leadDays,
          priority,
          shippingFee,
          freeShippingThreshold,
          soldOut: editor.soldOut,
          active: editor.active,
        },
        source: 'manual',
      },
      editor.id ? '상품 정보를 수정했어요.' : '구매처 상품을 추가했어요.',
    )
    if (ok) {
      setSelectedIngredientId(editor.ingredientId)
      setEditor(null)
    }
  }

  async function toggleSoldOut(product: SupplierProduct) {
    const nextSoldOut = !product.soldOut
    await props.mutate(
      '/api/catalog',
      {
        product: {
          id: product.id,
          ingredientId: product.ingredientId,
          supplier: product.supplier,
          name: product.name,
          packGrams: product.packGrams,
          packPrice: product.packPrice,
          url: product.url ?? '',
          leadDays: product.leadDays,
          priority: product.priority,
          shippingFee: product.shippingFee,
          freeShippingThreshold: product.freeShippingThreshold,
          soldOut: nextSoldOut,
          active: product.active,
        },
        source: 'manual',
      },
      nextSoldOut ? '품절로 표시했어요.' : '품절을 해제했어요.',
    )
  }

  function updateReceiptRow(index: number, patch: Partial<ReceiptItemDraft>) {
    setReceiptRows((rows) =>
      rows.map((row, idx) => (idx === index ? { ...row, ...patch } : row)),
    )
    if (!('expiresAt' in patch) || Object.keys(patch).length > 1) {
      setPreview(null)
    }
  }

  function buildReceiptPayload(): { supplier: string; date: string; shippingFee: number; items: ReceiptItem[] } {
    return {
      supplier: receiptSupplier.trim(),
      date: receiptDate.trim(),
      shippingFee: parseReceiptShippingFee(receiptShippingFee),
      items: receiptRows.map((row) => ({
        name: row.name.trim(),
        quantity: Number(row.quantity),
        amount: Number(row.amount),
        expiresAt: row.expiresAt.trim() ? row.expiresAt.trim() : null,
      })),
    }
  }

  async function requestReceiptPreview(e: React.FormEvent) {
    e.preventDefault()
    const validationErr = validateReceiptDraft(receiptSupplier, receiptDate, receiptRows, receiptShippingFee)
    if (validationErr) {
      setReceiptError(validationErr)
      setPreview(null)
      return
    }
    setReceiptError('')
    setPreviewBusy(true)
    try {
      const res = await fetch('/api/receipts/preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Mungs-Role': props.session.role,
        },
        body: JSON.stringify({ receipt: buildReceiptPayload() }),
        cache: 'no-store',
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data) {
        throw new Error(data?.message ?? '영수증 미리보기에 실패했어요.')
      }
      setPreview(data as ReceiptPreview)
    } catch (err: unknown) {
      setPreview(null)
      setReceiptError(err instanceof Error ? err.message : '영수증 미리보기에 실패했어요.')
    } finally {
      setPreviewBusy(false)
    }
  }

  async function confirmReceipt() {
    if (!preview) return
    if (preview.revision !== state.revision) {
      setReceiptError('데이터가 변경되었어요. 영수증 미리보기를 다시 조회해 주세요.')
      return
    }
    const validationErr = validateReceiptDraft(receiptSupplier, receiptDate, receiptRows, receiptShippingFee)
    if (validationErr) {
      setReceiptError(validationErr)
      return
    }
    setReceiptError('')
    const ok = await props.mutate(
      '/api/receipts/confirm',
      {
        previewId: preview.previewId,
        receipt: buildReceiptPayload(),
      },
      '영수증을 확인하고 LOT 입고와 단가 이력을 반영했어요.',
    )
    if (ok) {
      setPreview(null)
      setReceiptShippingFee('')
      setReceiptRows([emptyReceiptRow()])
    }
  }

  const editorUnitPrice = editor
    ? unitPricePerGram(Number(editor.packPrice), Number(editor.packGrams))
    : 0
  const previewStale = preview !== null && preview.revision !== state.revision
  const confirmReady = canConfirmReceiptPreview(preview) && !previewStale

  return (
    <div className="cat">
      <div className="segments cat-tabs" role="tablist" aria-label="구매처·가격 탭">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'products'}
          className={`cat-tab${tab === 'products' ? ' active' : ''}`}
          onClick={() => setTab('products')}
        >
          <Tag size={17} />
          구매처 상품 · 단가 이력
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'receipts'}
          className={`cat-tab${tab === 'receipts' ? ' active' : ''}`}
          onClick={() => setTab('receipts')}
        >
          <ReceiptText size={17} />
          영수증 등록
        </button>
      </div>

      {tab === 'products' ? (
        <>
          <section className="cat-card">
            <div className="cat-head">
              <div>
                <h2 className="cat-title">
                  <Tag size={18} />
                  재료별 구매처 상품
                </h2>
                <p className="cat-sub">
                  우선순위·배송 소요일·품절 여부를 관리하면 장보기 추천 구매처와 배송비가 자동 계산돼요.
                </p>
              </div>
              <button
                type="button"
                className="btn primary"
                disabled={props.busy || ingredients.length === 0}
                onClick={openAddModal}
              >
                <Plus size={18} />
                상품 추가
              </button>
            </div>

            <div className="cat-picker">
              <div className="cat-picker-bar">
                <label className="field cat-picker-select">
                  재료 선택
                  <select
                    value={selectedIngredientId}
                    onChange={(e) => setSelectedIngredientId(e.target.value)}
                  >
                    {ingredients.map((ing) => (
                      <option key={ing.id} value={ing.id}>
                        {ing.name} ({(productsByIngredient.get(ing.id) ?? []).length}개 상품)
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="cat-chips" role="group" aria-label="재료 빠른 선택">
                {ingredients.map((ing) => {
                  const list = productsByIngredient.get(ing.id) ?? []
                  const activeAvailable = list.some((p) => p.active && !p.soldOut)
                  return (
                    <button
                      key={ing.id}
                      type="button"
                      className={`cat-chip${ing.id === selectedIngredientId ? ' active' : ''}`}
                      onClick={() => setSelectedIngredientId(ing.id)}
                    >
                      {!activeAvailable && <span className="cat-chip-dot" aria-label="구매 가능 상품 없음" />}
                      <span>{ing.name}</span>
                      <span className="cat-chip-count num">{list.length}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {selectedProducts.length === 0 ? (
              <div className="cat-empty">
                등록된 구매처 상품이 없어요. 상단의 ‘상품 추가’ 버튼으로 구매처 상품을 등록해 주세요.
              </div>
            ) : (
              <DataList
                plain
                ariaLabel="구매처 상품 목록"
                columns={productColumns}
                items={selectedProducts}
                rowKey={(p) => p.id}
                rowClassName={(p) => (p.soldOut ? 'dl-tone-danger' : !p.active ? 'dl-tone-muted' : undefined)}
                onRowClick={(p) => setDetailProductId(p.id)}
              />
            )}
          </section>

          <section className="cat-card">
            <div className="cat-head">
              <div>
                <h2 className="cat-title">
                  <TrendingUp size={18} />
                  {selectedIngredient ? `${selectedIngredient.name} g당 단가 이력` : 'g당 단가 이력'}
                </h2>
                <p className="cat-sub">
                  상품 가격·포장 중량 수정과 영수증 확정 시점의 단가 변화를 추이와 표로 확인해요.
                </p>
              </div>
              <span className="cat-badge num">{history.length}건</span>
            </div>

            {historyError && (
              <p role="alert" className="cat-error">
                {historyError}
              </p>
            )}

            {historyLoading ? (
              <p className="muted">단가 이력을 불러오는 중…</p>
            ) : (
              <>
                <UnitPriceChart
                  history={history}
                  ingredientName={selectedIngredient?.name ?? '선택 재료'}
                />

                {history.length > 0 && (
                  <div className="cat-hist-table" role="table" aria-label="단가 변동 이력 표">
                    <div className="cat-hist-row cat-hist-head" role="row">
                      <span role="columnheader">변경 시각</span>
                      <span role="columnheader">구매처 · 상품명</span>
                      <span role="columnheader">포장가 변화</span>
                      <span role="columnheader">g당 단가 변화</span>
                      <span role="columnheader">출처</span>
                    </div>
                    {history.map((h, idx) => {
                      const diff = h.newUnitPrice - h.oldUnitPrice
                      const deltaClass =
                        diff > 0 ? 'cat-delta-up' : diff < 0 ? 'cat-delta-down' : ''
                      return (
                        <div className="cat-hist-row" role="row" key={`${h.at}-${h.productId}-${idx}`}>
                          <div className="cat-hist-cell num">
                            <span className="cat-hist-mobile-label">시각</span>
                            {formatHistoryDateTime(h.at)}
                          </div>
                          <div className="cat-hist-cell">
                            <span className="cat-hist-mobile-label">상품</span>
                            <strong>{h.supplier || '구매처 미지정'}</strong> · {h.name}
                          </div>
                          <div className="cat-hist-cell num">
                            <span className="cat-hist-mobile-label">포장가</span>
                            {won(h.oldPrice)} → <strong>{won(h.newPrice)}</strong>
                            {h.oldPackGrams !== h.newPackGrams && (
                              <span className="muted">
                                {' '}
                                ({grams(h.oldPackGrams)}→{grams(h.newPackGrams)})
                              </span>
                            )}
                          </div>
                          <div className="cat-hist-cell num">
                            <span className="cat-hist-mobile-label">g당 단가</span>
                            {formatUnitPrice(h.oldUnitPrice)} →{' '}
                            <span className={deltaClass}>{formatUnitPrice(h.newUnitPrice)}</span>
                          </div>
                          <div className="cat-hist-cell">
                            <span className="cat-hist-mobile-label">출처</span>
                            <span className="cat-badge">{priceSourceLabel(h.source)}</span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </>
            )}
          </section>
        </>
      ) : (
        <>
          <section className="cat-card">
            <div className="cat-head">
              <div>
                <h2 className="cat-title">
                  <ReceiptText size={18} />
                  영수증 등록
                </h2>
                <p className="cat-sub">
                  구매처와 영수증 품목을 입력해 미리보기로 매칭을 확인한 뒤, 한 번에 LOT 입고와 단가를 반영해요.
                </p>
              </div>
            </div>

            <div className="cat-ocr-note">
              <Camera size={16} />
              <span>사진 인식은 준비 중이에요. 지금은 영수증 품목과 합계 금액을 직접 입력해 등록할 수 있어요.</span>
            </div>

            <form className="stack" onSubmit={requestReceiptPreview}>
              <div className="cat-form-grid cols-3">
                <label className="field">
                  구매처
                  <input
                    list="cat-receipt-suppliers"
                    required
                    placeholder="예: Mungs 축산"
                    value={receiptSupplier}
                    onChange={(e) => {
                      setReceiptSupplier(e.target.value)
                      setPreview(null)
                    }}
                  />
                  <datalist id="cat-receipt-suppliers">
                    {supplierNames.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </label>
                <label className="field">
                  구매일
                  <input
                    type="date"
                    required
                    value={receiptDate}
                    onChange={(e) => {
                      setReceiptDate(e.target.value)
                      setPreview(null)
                    }}
                  />
                </label>
                <label className="field">
                  배송비 (원, 선택)
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={10000000}
                    step={1}
                    placeholder="0"
                    value={receiptShippingFee}
                    onChange={(e) => {
                      setReceiptShippingFee(e.target.value)
                      setPreview(null)
                    }}
                  />
                </label>
              </div>

              <div className="cat-receipt-rows">
                {receiptRows.map((row, idx) => (
                  <div className="cat-receipt-row" key={idx}>
                    <label className="field cat-r-name">
                      품목명 #{idx + 1}
                      <input
                        list="cat-receipt-products"
                        required
                        placeholder="예: 닭가슴살"
                        value={row.name}
                        onChange={(e) => updateReceiptRow(idx, { name: e.target.value })}
                      />
                    </label>
                    <label className="field">
                      수량(팩)
                      <input
                        type="number"
                        min={1}
                        step={1}
                        required
                        value={row.quantity}
                        onChange={(e) => updateReceiptRow(idx, { quantity: e.target.value })}
                      />
                    </label>
                    <label className="field">
                      합계 금액(원)
                      <input
                        type="number"
                        min={0}
                        step={1}
                        required
                        placeholder="20000"
                        value={row.amount}
                        onChange={(e) => updateReceiptRow(idx, { amount: e.target.value })}
                      />
                    </label>
                    <label className="field cat-r-exp">
                      소비기한(선택)
                      <input
                        type="date"
                        value={row.expiresAt}
                        onChange={(e) => updateReceiptRow(idx, { expiresAt: e.target.value })}
                      />
                    </label>
                    <button
                      type="button"
                      className="cat-receipt-remove"
                      aria-label={`${idx + 1}번째 품목 삭제`}
                      disabled={receiptRows.length <= 1}
                      onClick={() => {
                        setReceiptRows((rows) => rows.filter((_, i) => i !== idx))
                        setPreview(null)
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
                <datalist id="cat-receipt-products">
                  {supplierActiveProductNames.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
              </div>

              {(() => {
                const draftItemsSum = receiptRows.reduce((s, r) => {
                  const n = Number(r.amount)
                  return s + (Number.isFinite(n) && n > 0 ? n : 0)
                }, 0)
                const draftShip = parseReceiptShippingFee(receiptShippingFee)
                const safeShip = Number.isFinite(draftShip) && draftShip > 0 ? draftShip : 0
                return (
                  <div className="cat-unit-preview num">
                    <span>
                      품목 소계 {won(draftItemsSum)}
                      {safeShip > 0 ? ` + 배송비 ${won(safeShip)}` : ''}
                    </span>
                    <strong>총 {won(draftItemsSum + safeShip)}</strong>
                  </div>
                )
              })()}

              {receiptError && (
                <p role="alert" className="cat-error">
                  {receiptError}
                </p>
              )}

              <div className="cat-receipt-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setReceiptRows((rows) => [...rows, emptyReceiptRow()])
                    setPreview(null)
                  }}
                >
                  <Plus size={17} />
                  품목 줄 추가
                </button>
                <button
                  type="submit"
                  className="btn primary"
                  disabled={previewBusy || props.busy}
                >
                  {previewBusy ? '미리보기 조회 중…' : '미리보기 조회'}
                </button>
              </div>
            </form>

            {preview && (
              <div className="stack">
                <div className="cat-head">
                  <div>
                    <h3 className="cat-title">
                      <CheckCircle2 size={17} />
                      영수증 미리보기 결과
                    </h3>
                    <p className="cat-sub num">
                      {preview.supplier} · {preview.date} · {preview.lines.length}개 품목
                      {(() => {
                        const itemsSum = preview.lines.reduce((s, l) => s + l.item.amount, 0)
                        const ship = preview.shippingFee ?? 0
                        return ` · 합계 ${won(itemsSum + ship)}${ship > 0 ? ` (품목 ${won(itemsSum)} + 배송비 ${won(ship)})` : ''}`
                      })()}
                    </p>
                  </div>
                  <span className={`cat-badge${confirmReady ? ' ok' : ' warn'}`}>
                    {preview.alreadyConfirmed
                      ? '중복 영수증'
                      : confirmReady
                        ? '입고 가능'
                        : '확인 필요'}
                  </span>
                </div>

                {preview.alreadyConfirmed && (
                  <p role="alert" className="cat-error">
                    이미 등록된 영수증이에요. 같은 구매처·날짜·품목 구성으로 중복 입고할 수 없어요.
                  </p>
                )}

                {previewStale && (
                  <p role="alert" className="cat-warn-box">
                    다른 작업으로 공방 데이터가 바뀌었어요. ‘미리보기 조회’를 다시 눌러 주세요.
                  </p>
                )}

                <div className="cat-preview-list">
                  {preview.lines.map((line, idx) => {
                    const matched = line.productId !== null
                    const statusClass = matched
                      ? 'matched'
                      : line.match === 'ambiguous'
                        ? 'ambiguous'
                        : 'unmatched'
                    const badgeClass = matched
                      ? 'ok'
                      : line.match === 'ambiguous'
                        ? 'warn'
                        : 'danger'
                    return (
                      <div className={`cat-preview-item ${statusClass}`} key={idx}>
                        <div className="cat-preview-top">
                          <div>
                            <strong>{line.item.name}</strong>{' '}
                            <span className="muted num">
                              {line.item.quantity}팩 · 합계 {won(line.item.amount)}
                            </span>
                          </div>
                          <span className={`cat-badge ${badgeClass}`}>
                            {receiptMatchLabel(line.match)}
                          </span>
                        </div>
                        {matched ? (
                          <>
                            <div className="cat-preview-meta num">
                              <span>
                                연결 상품: <strong>{line.productName}</strong> ({ingredientName(line.ingredientId)})
                              </span>
                              <span>입고량: <strong>{grams(line.grams)}</strong></span>
                              <span>반영 포장가: <strong>{won(line.packPrice)}</strong>/팩</span>
                            </div>
                            <label className="field cat-preview-exp">
                              LOT 소비기한(선택)
                              <input
                                type="date"
                                value={receiptRows[idx]?.expiresAt ?? ''}
                                onChange={(e) =>
                                  updateReceiptRow(idx, { expiresAt: e.target.value })
                                }
                              />
                            </label>
                          </>
                        ) : (
                          <p className="small muted">
                            <AlertTriangle size={14} style={{ verticalAlign: 'text-bottom' }} />{' '}
                            {line.match === 'ambiguous'
                              ? '같은 구매처에 이름이 겹치는 활성 상품이 여러 개예요. 카탈로그 상품명과 정확히 맞춰 입력해 주세요.'
                              : '같은 구매처의 활성 상품 중 일치하는 항목이 없어요. 구매처 이름이나 품목명을 확인해 주세요.'}
                          </p>
                        )}
                      </div>
                    )
                  })}
                </div>

                <div className="cat-receipt-actions">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setPreview(null)}
                  >
                    미리보기 닫기
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!confirmReady || props.busy}
                    onClick={confirmReceipt}
                  >
                    영수증 확인 · 입고 및 단가 반영
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="cat-card">
            <div className="cat-head">
              <div>
                <h2 className="cat-title">
                  <CheckCircle2 size={18} />
                  등록된 영수증 이력
                </h2>
                <p className="cat-sub">
                  확인된 영수증은 재료 LOT 입고와 g당 단가 이력에 자동 반영돼요.
                </p>
              </div>
              <span className="cat-badge num">{confirmedReceipts.length}건</span>
            </div>

            {confirmedReceipts.length === 0 ? (
              <div className="cat-empty">아직 등록된 영수증이 없어요.</div>
            ) : (
              <DataList
                plain
                ariaLabel="등록된 영수증 이력"
                columns={receiptColumns}
                items={confirmedReceipts}
                rowKey={(r) => r.id}
                onRowClick={(r) => setDetailReceiptId(r.id)}
              />
            )}
          </section>
        </>
      )}

      {detailProduct && !editor && (() => {
        const p = detailProduct
        const unit = unitPricePerGram(p.packPrice, p.packGrams)
        const safeUrl = isSafeExternalUrl(p.url)
        return (
          <Modal title={p.name} onClose={() => setDetailProductId(null)}>
            <div className="stack">
              <div className="between wrap">
                <span className="small muted">{p.supplier || '구매처 미지정'}</span>
                <div className="cat-badges">
                  {p.isDefault && <span className="cat-badge ok">기본 상품</span>}
                  {p.soldOut && <span className="cat-badge danger">품절</span>}
                  {!p.active && <span className="cat-badge muted">비활성</span>}
                  {!p.soldOut && p.active && (
                    <span className="cat-badge">우선 {p.priority}순위</span>
                  )}
                </div>
              </div>

              <div className="cat-specs">
                <div className="cat-spec">
                  <span className="cat-spec-label">포장 중량</span>
                  <span className="cat-spec-val num">{grams(p.packGrams)}</span>
                </div>
                <div className="cat-spec">
                  <span className="cat-spec-label">포장 가격</span>
                  <span className="cat-spec-val num">{won(p.packPrice)}</span>
                </div>
                <div className="cat-spec">
                  <span className="cat-spec-label">g당 단가</span>
                  <span className="cat-spec-val accent num">{formatUnitPrice(unit)}</span>
                </div>
                <div className="cat-spec">
                  <span className="cat-spec-label">배송비</span>
                  <span className="cat-spec-val num">
                    {p.shippingFee > 0 ? won(p.shippingFee) : '무료'}
                  </span>
                </div>
                <div className="cat-spec">
                  <span className="cat-spec-label">무료배송 기준</span>
                  <span className="cat-spec-val num">
                    {p.freeShippingThreshold > 0 ? `${won(p.freeShippingThreshold)} 이상` : '없음'}
                  </span>
                </div>
                <div className="cat-spec">
                  <span className="cat-spec-label">배송 소요일</span>
                  <span className="cat-spec-val num">
                    {p.leadDays === 0 ? '당일' : `${p.leadDays}일`}
                  </span>
                </div>
              </div>

              {p.url && (
                <div className="cat-url-box">
                  <span className="cat-url-text">{p.url}</span>
                  {safeUrl && (
                    <a
                      href={p.url.trim()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="cat-url-link"
                    >
                      새 창 열기
                      <ExternalLink size={14} />
                    </a>
                  )}
                </div>
              )}

              <div className="row wrap">
                <button
                  type="button"
                  className="btn block"
                  disabled={props.busy}
                  onClick={() => {
                    setDetailProductId(null)
                    openEditModal(p)
                  }}
                >
                  <Pencil size={15} />
                  수정
                </button>
                <button
                  type="button"
                  className={`btn block${p.soldOut ? '' : ' danger'}`}
                  disabled={props.busy}
                  onClick={async () => {
                    await toggleSoldOut(p)
                  }}
                >
                  {p.soldOut ? '품절 해제' : '품절 처리'}
                </button>
              </div>
            </div>
          </Modal>
        )
      })()}

      {detailReceipt && (
        <Modal
          title={`${detailReceipt.supplier} · ${detailReceipt.date}`}
          onClose={() => setDetailReceiptId(null)}
        >
          <div className="stack">
            {(() => {
              const itemsSum = detailReceipt.lines.reduce((s, l) => s + l.item.amount, 0)
              const ship = detailReceipt.shippingFee ?? 0
              return (
                <div className="between wrap small muted tabular">
                  <span>{detailReceipt.actor} 등록 ({formatHistoryDateTime(detailReceipt.confirmedAt)})</span>
                  <b>
                    합계 {won(itemsSum + ship)}
                    {ship > 0 ? ` (배송비 ${won(ship)} 포함)` : ''}
                  </b>
                </div>
              )
            })()}
            <ul className="mg-list">
              {detailReceipt.lines.map((l, idx) => (
                <li key={idx}>
                  <span>
                    <b>{l.productName ?? l.item.name}</b>
                    {l.lotId && <><br /><small className="muted">LOT {l.lotId}</small></>}
                  </span>
                  <span className="tabular">
                    <b>+{grams(l.grams)}</b>
                    <br />
                    <small className="muted">{won(l.packPrice)}/팩</small>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </Modal>
      )}

      {editor && (
        <Modal
          title={editor.id ? '구매처 상품 수정' : '구매처 상품 추가'}
          onClose={() => setEditor(null)}
        >
          <form className="stack" onSubmit={saveEditor}>
            <label className="field">
              재료
              <select
                value={editor.ingredientId}
                disabled={Boolean(editor.id)}
                onChange={(e) => setEditor({ ...editor, ingredientId: e.target.value })}
              >
                {ingredients.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="cat-form-grid cols-2">
              <label className="field">
                구매처
                <input
                  list="cat-modal-suppliers"
                  required={!editor.isDefault}
                  value={editor.supplier}
                  onChange={(e) => setEditor({ ...editor, supplier: e.target.value })}
                />
                <datalist id="cat-modal-suppliers">
                  {supplierNames.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </label>
              <label className="field">
                상품명
                <input
                  required
                  value={editor.name}
                  onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                />
              </label>
            </div>

            <div className="cat-form-grid cols-2">
              <label className="field">
                포장 중량 (g)
                <input
                  type="number"
                  min={1}
                  step="any"
                  required
                  value={editor.packGrams}
                  onChange={(e) => setEditor({ ...editor, packGrams: e.target.value })}
                />
              </label>
              <label className="field">
                포장 가격 (원)
                <input
                  type="number"
                  min={0}
                  step={1}
                  required
                  value={editor.packPrice}
                  onChange={(e) => setEditor({ ...editor, packPrice: e.target.value })}
                />
              </label>
            </div>

            <div className="cat-unit-preview num">
              <span>예상 g당 단가</span>
              <strong>{formatUnitPrice(editorUnitPrice)}</strong>
            </div>

            <div className="cat-form-grid cols-2">
              <label className="field">
                배송비 (원)
                <input
                  type="number"
                  min={0}
                  step={1}
                  required
                  value={editor.shippingFee}
                  onChange={(e) => setEditor({ ...editor, shippingFee: e.target.value })}
                />
              </label>
              <label className="field">
                무료배송 기준 (원, 0=없음)
                <input
                  type="number"
                  min={0}
                  step={1}
                  required
                  value={editor.freeShippingThreshold}
                  onChange={(e) =>
                    setEditor({ ...editor, freeShippingThreshold: e.target.value })
                  }
                />
              </label>
            </div>

            <div className="cat-form-grid cols-2">
              <label className="field">
                배송 소요일 (일)
                <input
                  type="number"
                  min={0}
                  step={1}
                  required
                  value={editor.leadDays}
                  onChange={(e) => setEditor({ ...editor, leadDays: e.target.value })}
                />
              </label>
              <label className="field">
                우선순위 (1이 최우선)
                <input
                  type="number"
                  min={1}
                  step={1}
                  required
                  value={editor.priority}
                  onChange={(e) => setEditor({ ...editor, priority: e.target.value })}
                />
              </label>
            </div>

            <label className="field">
              상품 주소 URL (선택)
              <input
                type="text"
                placeholder="https://..."
                value={editor.url}
                onChange={(e) => setEditor({ ...editor, url: e.target.value })}
              />
              <small className="muted">
                텍스트로 저장되며 앱 안에서 자동으로 열리지 않아요. 필요할 때만 직접 눌러 새 창에서 열 수 있어요.
              </small>
            </label>

            <div className="cat-checks">
              <label className="cat-check">
                <input
                  type="checkbox"
                  checked={editor.soldOut}
                  onChange={(e) => setEditor({ ...editor, soldOut: e.target.checked })}
                />
                품절 상태
              </label>
              <label className="cat-check">
                <input
                  type="checkbox"
                  checked={editor.active}
                  onChange={(e) => setEditor({ ...editor, active: e.target.checked })}
                />
                활성 상품
              </label>
            </div>

            {editorError && (
              <p role="alert" className="cat-error">
                {editorError}
              </p>
            )}

            <button type="submit" className="btn primary" disabled={props.busy}>
              {editor.id ? '변경 저장' : '상품 등록'}
            </button>
          </form>
        </Modal>
      )}
    </div>
  )
}
