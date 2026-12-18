import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  ArrowDownToLine,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  History,
  Layers,
  Package,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { Modal, grams } from './ui'
import {
  calcIngredientLotBreakdown,
  classifyExpiry,
  formatMovementDelta,
  formatMovementKind,
  formatShortAt,
  roundStock,
  shortLotId,
  validateCountInput,
  validateDiscardInput,
  validateReceiveInput,
} from './inventoryMath'
import {
  COUNT_REASONS,
  type CountReason,
  type InventoryProps,
  type InventoryState,
  type StockLot,
  type StockMovement,
} from './inventoryTypes'
import './inventory.css'

const numFmt = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 4 })

interface DiscardTarget {
  lot: StockLot
  ingredientName: string
  expiryLabel: string
  isExpired: boolean
}

export default function Inventory(props: InventoryProps) {
  const { mutate, busy } = props
  const state = props.state as InventoryState
  const { workshop, today } = state
  const ingredients = workshop.ingredients
  const lots = workshop.lots ?? []
  const expiring = state.expiring ?? []

  const [selectedIngredientId, setSelectedIngredientId] = useState<string>(
    () => ingredients[0]?.id ?? '',
  )
  const [formTab, setFormTab] = useState<'receive' | 'count'>('receive')

  // 입고 폼 상태
  const [receiveGrams, setReceiveGrams] = useState('')
  const [receiveExpiresAt, setReceiveExpiresAt] = useState('')
  const [receiveLotNote, setReceiveLotNote] = useState('')
  const [receiveNote, setReceiveNote] = useState('')
  const [receiveError, setReceiveError] = useState('')

  // 실사 폼 상태
  const [countGrams, setCountGrams] = useState('')
  const [countReason, setCountReason] = useState<CountReason>('손질 오차')
  const [countNote, setCountNote] = useState('')
  const [countError, setCountError] = useState('')

  // 폐기 확인 모달 상태
  const [discardTarget, setDiscardTarget] = useState<DiscardTarget | null>(null)
  const [discardGrams, setDiscardGrams] = useState('')
  const [discardReason, setDiscardReason] = useState('')
  const [discardNote, setDiscardNote] = useState('')
  const [discardError, setDiscardError] = useState('')

  // 재고 이동 이력 상태
  const [historyScope, setHistoryScope] = useState<'selected' | 'all'>('selected')
  const [history, setHistory] = useState<StockMovement[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [historyTick, setHistoryTick] = useState(0)

  // 재료 목록이 바뀌었을 때 유효한 선택 유지
  useEffect(() => {
    if (!ingredients.length) {
      setSelectedIngredientId('')
      return
    }
    if (!ingredients.some((i) => i.id === selectedIngredientId)) {
      setSelectedIngredientId(ingredients[0].id)
    }
  }, [ingredients, selectedIngredientId])

  const selectedIngredient = useMemo(
    () => ingredients.find((i) => i.id === selectedIngredientId),
    [ingredients, selectedIngredientId],
  )

  // 재료 전환 시 실사 기본값을 현재 보유량으로 맞춤
  useEffect(() => {
    if (selectedIngredient) {
      setCountGrams(String(selectedIngredient.stock))
      setCountError('')
      setReceiveError('')
    }
  }, [selectedIngredient?.id, selectedIngredient?.stock])

  // GET /api/stock/history 조회
  useEffect(() => {
    if (historyScope === 'selected' && !selectedIngredientId) {
      setHistory([])
      return
    }
    const controller = new AbortController()
    const params = new URLSearchParams({ limit: '100' })
    if (historyScope === 'selected' && selectedIngredientId) {
      params.set('ingredientId', selectedIngredientId)
    }
    setHistoryLoading(true)
    setHistoryError('')
    fetch(`/api/stock/history?${params.toString()}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null)
        if (!res.ok || !Array.isArray(data)) {
          throw new Error(data?.message ?? '재고 이동 이력을 불러오지 못했어요.')
        }
        setHistory(data as StockMovement[])
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setHistoryError(err instanceof Error ? err.message : '재고 이동 이력을 불러오지 못했어요.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setHistoryLoading(false)
      })

    return () => controller.abort()
  }, [historyScope, selectedIngredientId, state.revision, historyTick])

  const ingredientMap = useMemo(
    () => new Map(ingredients.map((i) => [i.id, i])),
    [ingredients],
  )

  const lotMap = useMemo(() => new Map(lots.map((l) => [l.id, l])), [lots])

  const expiringIngredientIds = useMemo(
    () => new Set(expiring.map((l) => l.ingredientId)),
    [expiring],
  )

  const summaryCounts = useMemo(() => {
    let expiredCount = 0
    let soonCount = 0
    for (const lot of expiring) {
      const info = classifyExpiry(today, lot.expiresAt)
      if (info.status === 'expired') expiredCount += 1
      else soonCount += 1
    }
    const activeLotsCount = lots.filter((l) => l.remaining > 0).length
    return { expiredCount, soonCount, activeLotsCount }
  }, [expiring, lots, today])

  const breakdown = useMemo(
    () => (selectedIngredient ? calcIngredientLotBreakdown(selectedIngredient, lots) : null),
    [selectedIngredient, lots],
  )

  const countDiffPreview = useMemo(() => {
    if (!selectedIngredient || countGrams.trim() === '') return null
    const parsed = Number(countGrams)
    if (!Number.isFinite(parsed) || parsed < 0) return null
    return roundStock(parsed - selectedIngredient.stock)
  }, [selectedIngredient, countGrams])

  function openDiscardModal(lot: StockLot) {
    const ing = ingredientMap.get(lot.ingredientId)
    const exp = classifyExpiry(today, lot.expiresAt)
    setDiscardTarget({
      lot,
      ingredientName: ing?.name ?? lot.ingredientId,
      expiryLabel: exp.label,
      isExpired: exp.status === 'expired',
    })
    setDiscardGrams(String(lot.remaining))
    setDiscardReason(exp.status === 'expired' ? '소비기한 경과' : 'LOT 폐기')
    setDiscardNote('')
    setDiscardError('')
  }

  async function handleDiscardSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!discardTarget) return
    const amount = Number(discardGrams)
    const err = validateDiscardInput(amount, discardTarget.lot.remaining)
    if (err) {
      setDiscardError(err)
      return
    }
    setDiscardError('')
    const ok = await mutate(
      '/api/stock',
      {
        ingredientId: discardTarget.lot.ingredientId,
        kind: 'discard',
        grams: amount,
        lotId: discardTarget.lot.id,
        reason: discardReason.trim() || 'LOT 폐기',
        note: discardNote.trim(),
      },
      `${discardTarget.ingredientName} ${grams(amount)} 폐기를 반영했어요.`,
    )
    if (ok) {
      setDiscardTarget(null)
    }
  }

  async function handleReceiveSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!selectedIngredient) return
    const amount = Number(receiveGrams)
    const err = validateReceiveInput(amount, receiveExpiresAt)
    if (err) {
      setReceiveError(err)
      return
    }
    setReceiveError('')
    const ok = await mutate(
      '/api/stock',
      {
        ingredientId: selectedIngredient.id,
        kind: 'receive',
        grams: amount,
        expiresAt: receiveExpiresAt.trim() || null,
        lotNote: receiveLotNote.trim(),
        note: receiveNote.trim(),
        reason: '입고',
      },
      `${selectedIngredient.name} ${grams(amount)} 입고를 등록했어요.`,
    )
    if (ok) {
      setReceiveGrams('')
      setReceiveExpiresAt('')
      setReceiveLotNote('')
      setReceiveNote('')
    }
  }

  async function handleCountSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!selectedIngredient) return
    const actual = Number(countGrams)
    const err = validateCountInput(actual, countReason, countNote)
    if (err) {
      setCountError(err)
      return
    }
    setCountError('')
    const ok = await mutate(
      '/api/stock',
      {
        ingredientId: selectedIngredient.id,
        kind: 'count',
        grams: actual,
        reason: countReason,
        note: countNote.trim(),
      },
      `${selectedIngredient.name} 실사 보유량을 ${grams(actual)}로 반영했어요.`,
    )
    if (ok) {
      setCountNote('')
    }
  }

  function resolveRelatedLabel(m: StockMovement): string {
    if (m.bookingId) {
      const b = workshop.bookings.find((x) => x.id === m.bookingId)
      const d = b ? workshop.dogs.find((x) => x.id === b.dogId) : undefined
      return b ? `수업 · ${d?.name ?? b.dogId} (${b.date.slice(5)} ${b.time})` : `수업 ${m.bookingId}`
    }
    if (m.batchId) {
      const batch = workshop.batches.find((x) => x.id === m.batchId)
      return batch ? `생산 · ${batch.name}` : `생산 ${m.batchId}`
    }
    if (m.purchaseId) {
      return `구매 요청`
    }
    return '–'
  }

  return (
    <div className="inv">
      {/* 상단 요약 스트립 */}
      <section className="inv-summary-grid" aria-label="재고 요약">
        <div className={'card inv-kpi ' + (summaryCounts.expiredCount > 0 ? 'is-danger' : '')}>
          <span className="inv-kpi-label">
            <AlertTriangle size={15} />
            소비기한 경과
          </span>
          <strong className="inv-kpi-value num">{summaryCounts.expiredCount}건</strong>
        </div>
        <div className="card inv-kpi">
          <span className="inv-kpi-label">
            <Clock size={15} />
            7일 이내 임박
          </span>
          <strong className="inv-kpi-value num">{summaryCounts.soonCount}건</strong>
        </div>
        <div className="card inv-kpi">
          <span className="inv-kpi-label">
            <Layers size={15} />
            활성 LOT
          </span>
          <strong className="inv-kpi-value num">{summaryCounts.activeLotsCount}개</strong>
        </div>
        <div className="card inv-kpi">
          <span className="inv-kpi-label">
            <Package size={15} />
            관리 재료
          </span>
          <strong className="inv-kpi-value num">{ingredients.length}종</strong>
        </div>
      </section>

      {/* 중단 2열: 좌측(소비기한 임박·경과 + 재료별 LOT 현황) / 우측(입고 등록 · 재고 실사) */}
      <div className="inv-main-grid">
        <div className="inv-col">
          {/* 1. 소비기한 임박 · 경과 LOT 목록 */}
          <section className="card inv-card" aria-label="소비기한 임박 및 경과 LOT">
            <div className="inv-head">
              <h2 className={'inv-title ' + (expiring.length > 0 ? 'warn' : '')}>
                <Clock size={19} />
                소비기한 임박 · 경과 LOT
              </h2>
              <span className="small muted num">오늘 기준 7일 이내 · {expiring.length}건</span>
            </div>

            {expiring.length === 0 ? (
              <div className="inv-empty-box row" style={{ justifyContent: 'center' }}>
                <CheckCircle2 size={17} />
                소비기한이 임박하거나 경과한 LOT이 없어요.
              </div>
            ) : (
              <div className="inv-expiring-list">
                {expiring.map((lot) => {
                  const ing = ingredientMap.get(lot.ingredientId)
                  const exp = classifyExpiry(today, lot.expiresAt)
                  return (
                    <div
                      key={lot.id}
                      className={
                        'inv-expiring-row ' +
                        (exp.status === 'expired'
                          ? 'is-expired'
                          : exp.status === 'today'
                            ? 'is-today'
                            : '')
                      }
                    >
                      <div className="inv-expiring-info">
                        <div className="inv-expiring-top">
                          <span className="inv-expiring-name">{ing?.name ?? lot.ingredientId}</span>
                          <span className={'inv-badge ' + exp.status}>{exp.label}</span>
                        </div>
                        <div className="inv-expiring-meta num">
                          <span>기한 {lot.expiresAt ?? '없음'}</span>
                          <span>입고 {lot.receivedAt}</span>
                          <span>{shortLotId(lot.id)}</span>
                          {lot.lotNote && <span>· {lot.lotNote}</span>}
                        </div>
                      </div>
                      <div className="inv-expiring-right">
                        <strong className="inv-expiring-grams num">{grams(lot.remaining)}</strong>
                        <button
                          type="button"
                          className="btn small danger"
                          disabled={busy}
                          onClick={() => openDiscardModal(lot)}
                        >
                          <Trash2 size={15} />
                          폐기
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          {/* 2. 재료별 LOT 현황 및 총량 대조 */}
          <section className="card inv-card" aria-label="재료별 LOT 현황">
            <div className="inv-head">
              <h2 className="inv-title">
                <Layers size={19} />
                재료별 LOT 현황
              </h2>
              {selectedIngredient && (
                <span className="small muted">선입선출(소비기한 빠른 순) 차감</span>
              )}
            </div>

            {ingredients.length === 0 ? (
              <p className="inv-empty-box">등록된 재료가 없어요.</p>
            ) : (
              <>
                <label className="field">
                  <span className="small muted">재료 선택</span>
                  <select
                    aria-label="LOT 확인할 재료 선택"
                    value={selectedIngredientId}
                    onChange={(e) => setSelectedIngredientId(e.target.value)}
                  >
                    {ingredients.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} · 총 {grams(i.stock)}
                        {expiringIngredientIds.has(i.id) ? ' (기한 확인)' : ''}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="inv-ing-chips" role="group" aria-label="재료 빠른 선택">
                  {ingredients.map((i) => (
                    <button
                      key={i.id}
                      type="button"
                      className={
                        'inv-ing-chip ' + (i.id === selectedIngredientId ? 'selected' : '')
                      }
                      onClick={() => setSelectedIngredientId(i.id)}
                    >
                      {expiringIngredientIds.has(i.id) && (
                        <span className="inv-ing-chip-dot" aria-label="임박 LOT 있음" />
                      )}
                      <span>{i.name}</span>
                    </button>
                  ))}
                </div>

                {selectedIngredient && breakdown && (
                  <>
                    {/* 총량 = LOT 잔량 합 + 미지정 잔량 시각화 */}
                    <div className="inv-equation-box" aria-label="보유량 구성 대조">
                      <div className="inv-equation-row num">
                        <div className="inv-eq-cell total">
                          <span>총 보유량</span>
                          <strong>{grams(breakdown.totalStock)}</strong>
                        </div>
                        <div className="inv-eq-cell">
                          <span>LOT 잔량 합 ({breakdown.activeLots.length}건)</span>
                          <strong>{grams(breakdown.lotSum)}</strong>
                        </div>
                        <div className="inv-eq-cell">
                          <span>미지정 잔량</span>
                          <strong>{grams(breakdown.unassigned)}</strong>
                        </div>
                      </div>

                      <div className="inv-eq-formula num">
                        <span>
                          총량 {grams(breakdown.totalStock)} = LOT {grams(breakdown.lotSum)} + 미지정{' '}
                          {grams(breakdown.unassigned)}
                        </span>
                        <span className="inv-badge">
                          {breakdown.matchesTotal ? '총량 일치' : '대조 확인 필요'}
                        </span>
                      </div>

                      <div
                        className="inv-bar-track"
                        role="img"
                        aria-label={`LOT ${breakdown.lotPercent}%, 미지정 ${breakdown.unassignedPercent}%`}
                      >
                        <div
                          className="inv-bar-lot"
                          style={{ width: `${breakdown.lotPercent}%` }}
                        />
                        <div
                          className="inv-bar-unassigned"
                          style={{ width: `${breakdown.unassignedPercent}%` }}
                        />
                      </div>

                      <div className="inv-bar-legend num">
                        <span className="inv-legend-item">
                          <i className="inv-legend-swatch lot" />
                          LOT {breakdown.lotPercent}%
                        </span>
                        <span className="inv-legend-item">
                          <i className="inv-legend-swatch unassigned" />
                          미지정 {breakdown.unassignedPercent}%
                        </span>
                      </div>

                      <div className="inv-ing-meta-strip num">
                        <span>보관: {selectedIngredient.storage || '미지정'}</span>
                        <span>· 안전재고 {grams(selectedIngredient.safety)}</span>
                        <span>· 입고 예정 {grams(selectedIngredient.incoming)}</span>
                        {typeof selectedIngredient.loss === 'number' && selectedIngredient.loss > 0 && (
                          <span>· 손질 손실률 {Math.round(selectedIngredient.loss * 100)}%</span>
                        )}
                      </div>
                    </div>

                    {/* 활성 LOT 목록 + 미지정 잔량 */}
                    <div className="inv-lot-list" aria-label={`${selectedIngredient.name} LOT 목록`}>
                      {breakdown.activeLots.map((lot, idx) => {
                        const exp = classifyExpiry(today, lot.expiresAt)
                        return (
                          <div
                            key={lot.id}
                            className={
                              'inv-lot-item ' + (exp.status === 'expired' ? 'is-expired' : '')
                            }
                          >
                            <div className="row" style={{ flex: '1 1 auto', minWidth: 0 }}>
                              <span className="inv-lot-order num" title="차감 순서">
                                {idx + 1}
                              </span>
                              <div className="inv-lot-body">
                                <div className="inv-lot-dates num">
                                  <span>
                                    {lot.expiresAt ? `기한 ${lot.expiresAt}` : '소비기한 없음'}
                                  </span>
                                  <span className={'inv-badge ' + exp.status}>{exp.label}</span>
                                </div>
                                <div className="inv-lot-note num">
                                  입고 {lot.receivedAt} · {shortLotId(lot.id)}
                                  {lot.lotNote ? ` · ${lot.lotNote}` : ''}
                                </div>
                              </div>
                            </div>
                            <div className="inv-lot-right">
                              <strong className="inv-lot-remaining num">
                                {grams(lot.remaining)}
                              </strong>
                              <button
                                type="button"
                                className="btn small danger"
                                disabled={busy}
                                onClick={() => openDiscardModal(lot)}
                              >
                                <Trash2 size={14} />
                                폐기
                              </button>
                            </div>
                          </div>
                        )
                      })}

                      {/* 미지정 잔량 행 */}
                      <div className="inv-lot-item is-unassigned">
                        <div className="row" style={{ flex: '1 1 auto', minWidth: 0 }}>
                          <span className="inv-lot-order" title="마지막 차감">
                            –
                          </span>
                          <div className="inv-lot-body">
                            <div className="inv-lot-dates">
                              <span>미지정 잔량</span>
                              <span className="inv-badge muted">LOT 이후 마지막 차감</span>
                            </div>
                            <div className="inv-lot-note">
                              기존 보유량 중 LOT이 지정되지 않은 잔량이에요.
                            </div>
                          </div>
                        </div>
                        <div className="inv-lot-right">
                          <strong className="inv-lot-remaining num">
                            {grams(breakdown.unassigned)}
                          </strong>
                        </div>
                      </div>
                    </div>

                    {breakdown.depletedLots.length > 0 && (
                      <details className="inv-depleted-details">
                        <summary className="num">
                          소진된 LOT {breakdown.depletedLots.length}건 보기
                        </summary>
                        <div className="inv-lot-list">
                          {breakdown.depletedLots.map((lot) => (
                            <div key={lot.id} className="inv-lot-item is-depleted">
                              <div className="inv-lot-body">
                                <div className="inv-lot-dates num">
                                  <span>
                                    {lot.expiresAt ? `기한 ${lot.expiresAt}` : '소비기한 없음'}
                                  </span>
                                  <span className="inv-badge muted">소진됨</span>
                                </div>
                                <div className="inv-lot-note num">
                                  입고 {lot.receivedAt} · {shortLotId(lot.id)}
                                  {lot.lotNote ? ` · ${lot.lotNote}` : ''}
                                </div>
                              </div>
                              <strong className="inv-lot-remaining num">0g</strong>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </>
                )}
              </>
            )}
          </section>
        </div>

        {/* 우측 열: 3. 입고 등록 · 재고 실사 */}
        <div className="inv-col">
          <section className="card inv-card" aria-label="입고 등록 및 재고 실사">
            <div className="inv-head">
              <h2 className="inv-title">
                {formTab === 'receive' ? (
                  <ArrowDownToLine size={19} />
                ) : (
                  <ClipboardCheck size={19} />
                )}
                {formTab === 'receive' ? '입고 LOT 등록' : '재고 실사'}
              </h2>
            </div>

            <div className="inv-tabs" role="tablist" aria-label="재고 작업 선택">
              <button
                type="button"
                role="tab"
                aria-selected={formTab === 'receive'}
                className={'inv-tab-btn ' + (formTab === 'receive' ? 'active' : '')}
                onClick={() => setFormTab('receive')}
              >
                <ArrowDownToLine size={16} />
                입고 등록
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={formTab === 'count'}
                className={'inv-tab-btn ' + (formTab === 'count' ? 'active' : '')}
                onClick={() => setFormTab('count')}
              >
                <ClipboardCheck size={16} />
                재고 실사
              </button>
            </div>

            {!selectedIngredient ? (
              <p className="inv-empty-box">먼저 재료를 선택해 주세요.</p>
            ) : formTab === 'receive' ? (
              <form className="inv-form" onSubmit={handleReceiveSubmit}>
                <label className="field">
                  재료
                  <select
                    aria-label="입고 재료"
                    value={selectedIngredientId}
                    onChange={(e) => setSelectedIngredientId(e.target.value)}
                  >
                    {ingredients.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} (현재 {grams(i.stock)})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  입고량 (g)
                  <input
                    type="number"
                    aria-label="입고량(g)"
                    required
                    min="0.1"
                    max="100000000"
                    step="any"
                    inputMode="decimal"
                    placeholder="예: 500"
                    value={receiveGrams}
                    onChange={(e) => {
                      setReceiveGrams(e.target.value)
                      setReceiveError('')
                    }}
                  />
                </label>

                <label className="field">
                  소비기한 (선택)
                  <input
                    type="date"
                    aria-label="소비기한"
                    value={receiveExpiresAt}
                    onChange={(e) => {
                      setReceiveExpiresAt(e.target.value)
                      setReceiveError('')
                    }}
                  />
                </label>

                <label className="field">
                  LOT 메모 (선택)
                  <input
                    type="text"
                    aria-label="LOT 메모"
                    maxLength={1000}
                    placeholder="예: 12월 1차 냉동 입고분, 진공포장"
                    value={receiveLotNote}
                    onChange={(e) => setReceiveLotNote(e.target.value)}
                  />
                </label>

                <label className="field">
                  처리 메모 (선택)
                  <input
                    type="text"
                    aria-label="입고 처리 메모"
                    maxLength={1000}
                    placeholder="이력에 남길 추가 메모"
                    value={receiveNote}
                    onChange={(e) => setReceiveNote(e.target.value)}
                  />
                </label>

                {receiveError && (
                  <div className="inv-alert" role="alert">
                    <AlertTriangle size={17} />
                    <span>{receiveError}</span>
                  </div>
                )}

                <button type="submit" className="btn primary" disabled={busy}>
                  <ArrowDownToLine size={18} />
                  입고 등록
                </button>
              </form>
            ) : (
              <form className="inv-form" onSubmit={handleCountSubmit}>
                <label className="field">
                  재료
                  <select
                    aria-label="실사 재료"
                    value={selectedIngredientId}
                    onChange={(e) => setSelectedIngredientId(e.target.value)}
                  >
                    {ingredients.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} (장부 {grams(i.stock)})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  실제 보유량 (g)
                  <input
                    type="number"
                    aria-label="실제 보유량(g)"
                    required
                    min="0"
                    max="100000000"
                    step="any"
                    inputMode="decimal"
                    value={countGrams}
                    onChange={(e) => {
                      setCountGrams(e.target.value)
                      setCountError('')
                    }}
                  />
                </label>

                <div className="inv-diff-preview num">
                  <span className="muted">장부 {grams(selectedIngredient.stock)} 대비 차이</span>
                  {countDiffPreview === null ? (
                    <span className="inv-diff-zero">–</span>
                  ) : countDiffPreview > 0 ? (
                    <span className="inv-diff-pos">
                      +{numFmt.format(countDiffPreview)}g (신규 LOT 추가)
                    </span>
                  ) : countDiffPreview < 0 ? (
                    <span className="inv-diff-neg">
                      -{numFmt.format(Math.abs(countDiffPreview))}g (선입선출 차감)
                    </span>
                  ) : (
                    <span className="inv-diff-zero">차이 없음 (확인 이력 기록)</span>
                  )}
                </div>

                <div className="field">
                  <span>실사 사유</span>
                  <div className="inv-reason-grid" role="radiogroup" aria-label="실사 사유 선택">
                    {COUNT_REASONS.map((reason) => (
                      <button
                        key={reason}
                        type="button"
                        role="radio"
                        aria-checked={countReason === reason}
                        className={'inv-reason-btn ' + (countReason === reason ? 'selected' : '')}
                        onClick={() => {
                          setCountReason(reason)
                          setCountError('')
                        }}
                      >
                        {reason}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="field">
                  {countReason === '기타' ? '메모 (기타 사유 선택 시 필수)' : '메모 (선택)'}
                  <textarea
                    aria-label="실사 메모"
                    rows={2}
                    maxLength={1000}
                    required={countReason === '기타'}
                    placeholder={
                      countReason === '기타'
                        ? '기타 사유를 구체적으로 입력해 주세요.'
                        : '확인 내용이나 특이사항을 남길 수 있어요.'
                    }
                    value={countNote}
                    onChange={(e) => {
                      setCountNote(e.target.value)
                      setCountError('')
                    }}
                  />
                </label>

                {countError && (
                  <div className="inv-alert" role="alert">
                    <AlertTriangle size={17} />
                    <span>{countError}</span>
                  </div>
                )}

                <button type="submit" className="btn primary" disabled={busy}>
                  <ClipboardCheck size={18} />
                  실사 반영
                </button>
              </form>
            )}
          </section>
        </div>
      </div>

      {/* 4. 재고 이동 이력 (GET /api/stock/history) */}
      <section className="card inv-card" aria-label="재고 이동 이력">
        <div className="inv-head">
          <h2 className="inv-title">
            <History size={19} />
            재고 이동 이력
          </h2>
          <div className="inv-history-controls">
            <div className="inv-scope-tabs" role="tablist" aria-label="이력 조회 범위">
              <button
                type="button"
                role="tab"
                aria-selected={historyScope === 'selected'}
                className={'inv-scope-btn ' + (historyScope === 'selected' ? 'active' : '')}
                onClick={() => setHistoryScope('selected')}
              >
                {selectedIngredient ? selectedIngredient.name : '선택 재료'}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={historyScope === 'all'}
                className={'inv-scope-btn ' + (historyScope === 'all' ? 'active' : '')}
                onClick={() => setHistoryScope('all')}
              >
                전체 재료
              </button>
            </div>
            <button
              type="button"
              className="icon-btn"
              aria-label="이동 이력 새로고침"
              disabled={historyLoading}
              onClick={() => setHistoryTick((n) => n + 1)}
            >
              <RefreshCw size={17} className={historyLoading ? 'spin' : ''} />
            </button>
          </div>
        </div>

        {historyError && (
          <div className="inv-alert" role="alert">
            <AlertTriangle size={17} />
            <span>{historyError}</span>
          </div>
        )}

        {historyLoading && history.length === 0 ? (
          <p className="inv-empty-box">재고 이동 이력을 불러오는 중…</p>
        ) : history.length === 0 ? (
          <p className="inv-empty-box">기록된 재고 이동 이력이 없어요.</p>
        ) : (
          <div className="inv-history-table" role="table" aria-label="재고 이동 이력 목록">
            <div className="inv-history-row inv-history-head" role="row">
              <span role="columnheader">시각</span>
              <span role="columnheader">재료 · 종류</span>
              <span role="columnheader" className="inv-history-delta">
                증감
              </span>
              <span role="columnheader">LOT</span>
              <span role="columnheader">작업자</span>
              <span role="columnheader">사유 · 메모</span>
              <span role="columnheader">관련 일정</span>
            </div>
            {history.map((m, idx) => {
              const ing = ingredientMap.get(m.ingredientId)
              const lot = m.lotId ? lotMap.get(m.lotId) : undefined
              const deltaClass =
                m.delta > 0 ? 'inv-diff-pos' : m.delta < 0 ? 'inv-diff-neg' : 'inv-diff-zero'
              return (
                <div key={`${m.at}-${m.ingredientId}-${m.lotId ?? 'none'}-${idx}`} className="inv-history-row" role="row">
                  <div className="num muted" role="cell">
                    <span className="inv-history-cell-label">시각</span>
                    {formatShortAt(m.at)}
                  </div>
                  <div role="cell">
                    <span className="inv-history-cell-label">재료 · 종류</span>
                    <div className="row wrap" style={{ gap: 'var(--i-xs)' }}>
                      {historyScope === 'all' && <strong>{ing?.name ?? m.ingredientId}</strong>}
                      <span
                        className={
                          'inv-badge ' +
                          (m.kind === 'discard'
                            ? 'soon'
                            : m.kind === 'receive'
                              ? ''
                              : 'muted')
                        }
                      >
                        {formatMovementKind(m.kind)}
                      </span>
                    </div>
                  </div>
                  <div className={'inv-history-delta num ' + deltaClass} role="cell">
                    <span className="inv-history-cell-label">증감</span>
                    {formatMovementDelta(m.delta, (v) => numFmt.format(v))}
                  </div>
                  <div className="num" role="cell">
                    <span className="inv-history-cell-label">LOT</span>
                    <div>{shortLotId(m.lotId)}</div>
                    {lot?.expiresAt && (
                      <div className="small muted">기한 {lot.expiresAt.slice(5)}</div>
                    )}
                  </div>
                  <div role="cell">
                    <span className="inv-history-cell-label">작업자</span>
                    {m.actor}
                  </div>
                  <div className="inv-history-wide" role="cell">
                    <span className="inv-history-cell-label">사유 · 메모</span>
                    <span>
                      {m.reason || '–'}
                      {m.note ? ` · ${m.note}` : ''}
                    </span>
                  </div>
                  <div className="inv-history-wide muted" role="cell">
                    <span className="inv-history-cell-label">관련 일정</span>
                    {resolveRelatedLabel(m)}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* LOT 폐기 확인 모달 */}
      {discardTarget && (
        <Modal title="LOT 폐기 확인" onClose={() => setDiscardTarget(null)}>
          <form className="inv-form" onSubmit={handleDiscardSubmit}>
            <div className="inv-discard-summary num">
              <strong>
                {discardTarget.ingredientName} · {shortLotId(discardTarget.lot.id)}
              </strong>
              <span>
                입고일 {discardTarget.lot.receivedAt} ·{' '}
                {discardTarget.lot.expiresAt
                  ? `소비기한 ${discardTarget.lot.expiresAt} (${discardTarget.expiryLabel})`
                  : '소비기한 없음'}
              </span>
              <span>현재 LOT 잔량: {grams(discardTarget.lot.remaining)}</span>
              {discardTarget.lot.lotNote && <span>LOT 메모: {discardTarget.lot.lotNote}</span>}
            </div>

            <label className="field">
              <div className="between">
                <span>폐기량 (g)</span>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => setDiscardGrams(String(discardTarget.lot.remaining))}
                >
                  전량 ({grams(discardTarget.lot.remaining)})
                </button>
              </div>
              <input
                type="number"
                aria-label="폐기량(g)"
                required
                min="0.1"
                max={discardTarget.lot.remaining}
                step="any"
                inputMode="decimal"
                value={discardGrams}
                onChange={(e) => {
                  setDiscardGrams(e.target.value)
                  setDiscardError('')
                }}
              />
            </label>

            <label className="field">
              폐기 사유
              <input
                type="text"
                aria-label="폐기 사유"
                maxLength={100}
                value={discardReason}
                onChange={(e) => setDiscardReason(e.target.value)}
              />
            </label>

            <label className="field">
              메모 (선택)
              <input
                type="text"
                aria-label="폐기 메모"
                maxLength={1000}
                placeholder="폐기 사유 상세"
                value={discardNote}
                onChange={(e) => setDiscardNote(e.target.value)}
              />
            </label>

            {discardError && (
              <div className="inv-alert" role="alert">
                <AlertTriangle size={17} />
                <span>{discardError}</span>
              </div>
            )}

            <p className="small muted">
              폐기 확정 시 선택한 LOT 잔량과 전체 보유량에서 즉시 차감되며 이동 이력에 남습니다.
            </p>

            <div className="row">
              <button
                type="button"
                className="btn block"
                disabled={busy}
                onClick={() => setDiscardTarget(null)}
              >
                취소
              </button>
              <button type="submit" className="btn danger block" disabled={busy}>
                <Trash2 size={17} />
                폐기 확정
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
