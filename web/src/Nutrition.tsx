import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Database,
  Info,
  Save,
  Search,
  Trash2,
  Utensils,
} from 'lucide-react'
import type { Page, Props } from './types'
import { groupByCategory } from './categories'
import { DataList, Modal, grams, type ListColumn } from './ui'
import type {
  NutritionIngredientRecord,
  NutritionReport,
  NutritionState,
} from './nutritionTypes'
import {
  NUTRIENT_ROWS,
  basisLabel,
  buildIngredientNutritionPayload,
  calcMacroSumGrams,
  calcMineralSumMg,
  createNutritionDraft,
  formatCaPRatio,
  formatNutrientValue,
  formatPercent,
  groupRecipesById,
  validateNutritionDraft,
  validateQueryMeasure,
  type NutritionDraft,
} from './nutritionMath'
import './nutrition.css'

type NutritionTab = 'recipe' | 'ingredients'

const QUICK_SCALES = ['0.5', '1', '1.5', '2'] as const
const QUICK_FEEDS = ['', '50', '100', '150'] as const

function NutritionReportView({
  report,
  onEditMissing,
  compact = false,
}: {
  report: NutritionReport
  onEditMissing?: (ingredientId: string) => void
  compact?: boolean
}) {
  const isPartial = report.coveragePercent < 100
  const hasAny = report.total !== null
  const feedHeader = report.feedGrams !== null ? `급여량 (${grams(report.feedGrams)})` : '급여량 기준'

  return (
    <div className="stack">
      <div className="nutr-flow num">
        <span>
          손질 전 원재료 <strong>{grams(report.rawGrams)}</strong>
        </span>
        <span>→</span>
        <span>
          투입 순중량 <strong>{grams(report.inputGrams)}</strong>
        </span>
        <span>→</span>
        <span>
          완성 예상 <strong>{grams(report.cookedGrams)}</strong>
        </span>
        {report.menus.length === 1 && (
          <span className="muted">
            (배수 {report.menus[0].scale}배 · 수율 {Math.round(report.menus[0].yield * 100)}%)
          </span>
        )}
      </div>

      {isPartial && (
        <div className="nutr-coverage-alert" role="alert">
          <AlertTriangle size={19} />
          <div>
            <strong>
              영양 정보 커버리지 {formatPercent(report.coveragePercent)} — 과소 추정 경고
            </strong>
            <p>
              영양값이 빠진 재료({report.missingIngredients.length}종)가 있어 전체 합계와 완성품 환산값이 실제보다 낮게 추정됩니다. 건물 기준 비율과 칼슘:인 비율은 누락 재료가 있을 때 계산하지 않아요.
            </p>
          </div>
        </div>
      )}

      <div className="figure-strip nutr-kpis">
        <div className="nutr-kpi">
          <span className="figure-label">건물 기준 조단백 (DM)</span>
          <span className="figure-value num">{formatPercent(report.proteinDmPercent)}</span>
          <span className="figure-note">투입 건물 중량 기준</span>
        </div>
        <div className="nutr-kpi">
          <span className="figure-label">건물 기준 조지방 (DM)</span>
          <span className="figure-value num">{formatPercent(report.fatDmPercent)}</span>
          <span className="figure-note">투입 건물 중량 기준</span>
        </div>
        <div className="nutr-kpi">
          <span className="figure-label">칼슘 : 인 비율</span>
          <span className="figure-value num">{formatCaPRatio(report.calciumPhosphorusRatio)}</span>
          <span className="figure-note">Ca mg ÷ P mg</span>
        </div>
        <div className={`nutr-kpi ${isPartial ? 'warn' : 'ok'}`}>
          <span className="figure-label">영양 커버리지</span>
          <span className="figure-value num">{formatPercent(report.coveragePercent)}</span>
          <span className="figure-note">
            {isPartial ? `누락 ${report.missingIngredients.length}종` : '모든 재료 등록됨'}
          </span>
        </div>
      </div>

      {!hasAny ? (
        <div className="nutr-empty">
          포함된 재료에 등록된 영양 정보가 없어 성분 수치를 계산할 수 없어요.
        </div>
      ) : (
        <div className="nutr-table" role="table" aria-label="영양 성분 분석표">
          <div className="nutr-trow nutr-thead" role="row">
            <span role="columnheader">영양 성분</span>
            <span className="nutr-tcell align-r" role="columnheader">
              전체 합계 ({grams(report.inputGrams)})
            </span>
            <span className="nutr-tcell align-r" role="columnheader">
              완성 100g당
            </span>
            <span className="nutr-tcell align-r" role="columnheader">
              {feedHeader}
            </span>
          </div>
          {NUTRIENT_ROWS.map((meta) => (
            <div className="nutr-trow" role="row" key={meta.key}>
              <div className="nutr-tcell nutr-tname" role="cell">
                {meta.label}
              </div>
              <div className="nutr-tcell align-r num" role="cell">
                <span className="nutr-tcell-label">전체 합계</span>
                <strong>{formatNutrientValue(report.total?.[meta.key], meta.unit)}</strong>
              </div>
              <div className="nutr-tcell align-r num" role="cell">
                <span className="nutr-tcell-label">완성 100g당</span>
                {formatNutrientValue(report.per100g?.[meta.key], meta.unit)}
              </div>
              <div className="nutr-tcell align-r num" role="cell">
                <span className="nutr-tcell-label">{feedHeader}</span>
                {report.feedGrams !== null
                  ? formatNutrientValue(report.perFeed?.[meta.key], meta.unit)
                  : '미입력'}
              </div>
            </div>
          ))}
        </div>
      )}

      {report.missingIngredients.length > 0 && (
        <div className="nutr-missing-box">
          <div className="nutr-limits-head">
            <AlertTriangle size={16} />
            <span>영양 정보 누락 재료 ({report.missingIngredients.length}종)</span>
          </div>
          <div className="nutr-missing-list">
            {report.missingIngredients.map((m) => (
              <div className="nutr-missing-item" key={m.ingredientId}>
                <span className="num">
                  <strong>{m.name}</strong> · 투입 {grams(m.inputGrams)} (전체 중량의{' '}
                  {formatPercent(m.weightPercent)})
                </span>
                {onEditMissing && (
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => onEditMissing(m.ingredientId)}
                  >
                    영양값 입력
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {!compact && report.ingredients.length > 0 && (
        <div className="stack">
          <h3>포함 재료 및 출처</h3>
          <DataList
            plain
            ariaLabel="포함 재료 및 영양 출처"
            items={report.ingredients}
            rowKey={(line) => line.ingredientId}
            rowClassName={(line) => (line.nutrition ? undefined : 'dl-tone-warn')}
            onRowClick={onEditMissing ? (line) => onEditMissing(line.ingredientId) : undefined}
            columns={[
              {
                key: 'name',
                label: '재료',
                width: 'minmax(0, 1.3fr)',
                mobileRole: 'primary',
                render: (line) => <span className="dl-title">{line.name}</span>,
              },
              {
                key: 'grams',
                label: '투입 중량',
                width: '132px',
                align: 'right',
                mobileRole: 'right',
                render: (line) => (
                  <span>
                    <b>{grams(line.inputGrams)}</b>
                    {line.rawGrams !== line.inputGrams && (
                      <span className="dl-sub"> (원 {grams(line.rawGrams)})</span>
                    )}
                  </span>
                ),
              },
              {
                key: 'source',
                label: '출처 · 기준',
                width: 'minmax(0, 1.8fr)',
                mobileRole: 'secondary',
                render: (line) => (
                  <span className="dl-sub">
                    {line.nutrition
                      ? `${line.nutrition.source} · ${basisLabel(line.nutrition.basis)}`
                      : '영양값 미등록'}
                  </span>
                ),
              },
              {
                key: 'status',
                label: '상태',
                width: '80px',
                align: 'center',
                mobileRole: 'rightSub',
                render: (line) => (
                  <span className={`dl-status ${line.nutrition ? '' : 'warn'}`}>
                    {line.nutrition ? '등록됨' : '미등록'}
                  </span>
                ),
              },
            ]}
          />
        </div>
      )}

      <div className="nutr-limits" role="note" aria-label="계산 기준 및 한계">
        <div className="nutr-limits-head">
          <Info size={16} />
          <span>계산 기준 및 한계 (참고용 · 권장 식단 판정 아님)</span>
        </div>
        <ul>
          {report.limitations.map((text, idx) => (
            <li key={idx}>{text}</li>
          ))}
        </ul>
      </div>
    </div>
  )
}

export function NutritionSummary({
  bookingId,
  revision,
  go,
}: {
  bookingId: string
  revision: number
  go?: (page: Page) => void
}) {
  const [open, setOpen] = useState(false)
  const [feedText, setFeedText] = useState('')
  const [report, setReport] = useState<NutritionReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const feedParsed = useMemo(
    () => validateQueryMeasure(feedText, '급여량', true),
    [feedText],
  )

  useEffect(() => {
    setReport(null)
    setError('')
  }, [bookingId])

  useEffect(() => {
    if (!open || !bookingId) return
    if (feedParsed.error) {
      setError(feedParsed.error)
      return
    }
    let active = true
    setLoading(true)
    setError('')
    const qs = feedParsed.value !== null ? `?feed=${encodeURIComponent(String(feedParsed.value))}` : ''
    fetch(`/api/bookings/${encodeURIComponent(bookingId)}/nutrition${qs}`, {
      cache: 'no-store',
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null)
        if (!res.ok || !data) {
          throw new Error(data?.message ?? '예약 영양 요약을 불러오지 못했어요.')
        }
        return data as NutritionReport
      })
      .then((data) => {
        if (active) setReport(data)
      })
      .catch((err: unknown) => {
        if (active) {
          setReport(null)
          setError(err instanceof Error ? err.message : '예약 영양 요약을 불러오지 못했어요.')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [open, bookingId, revision, feedParsed.value, feedParsed.error])

  return (
    <section className="card nutr-summary nutr-summary-card" aria-label="예약 영양 요약">
      <button
        type="button"
        className="nutr-summary-toggle"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="nutr-summary-toggle-left">
          <Activity size={18} />
          <strong>예약 영양 요약 (저장된 배수 기준)</strong>
          <span className="nutr-badge">권장 식단 판정 아님</span>
        </span>
        {open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
      </button>

      {open && (
        <div className="nutr-summary-body">
          <div className="nutr-summary-feed">
            <label className="field">
              확인할 급여량 g (직접 입력 · 권장 급여량 계산 없음)
              <input
                type="number"
                min={0.001}
                step="any"
                placeholder="예: 50"
                value={feedText}
                onChange={(e) => setFeedText(e.target.value)}
              />
            </label>
            {go && (
              <button
                type="button"
                className="btn small"
                onClick={() => go('nutrition')}
              >
                영양 분석 열기
              </button>
            )}
          </div>

          {error && (
            <p role="alert" className="nutr-error">
              {error}
            </p>
          )}

          {loading ? (
            <p className="muted">예약 기준 영양 분석을 불러오는 중…</p>
          ) : report ? (
            <NutritionReportView report={report} compact />
          ) : null}
        </div>
      )}
    </section>
  )
}

export default function Nutrition(props: Props) {
  const state = props.state as NutritionState
  const canManage = props.session.role !== 'staff'
  const ingredients = state.workshop.ingredients
  const recipeGroups = useMemo(
    () => groupRecipesById(state.workshop.recipes),
    [state.workshop.recipes],
  )

  const [tab, setTab] = useState<NutritionTab>('recipe')
  const [selectedRecipeId, setSelectedRecipeId] = useState<string>(
    () => recipeGroups[0]?.id ?? '',
  )
  const [selectedVersion, setSelectedVersion] = useState<number>(
    () => recipeGroups[0]?.versions[0]?.version ?? 1,
  )
  const [scaleText, setScaleText] = useState('1')
  const [feedText, setFeedText] = useState('100')
  const [report, setReport] = useState<NutritionReport | null>(null)
  const [reportLoading, setReportLoading] = useState(false)
  const [reportError, setReportError] = useState('')

  // 재료 영양값 탭 상태 (대표·관리자 전용)
  const [editingIngId, setEditingIngId] = useState<string | null>(null)
  const [ingQuery, setIngQuery] = useState('')
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [draft, setDraft] = useState<NutritionDraft>(() => createNutritionDraft(undefined))
  const [editorError, setEditorError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (!canManage && tab === 'ingredients') {
      setTab('recipe')
    }
  }, [canManage, tab])

  useEffect(() => {
    const group = recipeGroups.find((g) => g.id === selectedRecipeId) ?? recipeGroups[0]
    if (!group) return
    if (group.id !== selectedRecipeId) {
      setSelectedRecipeId(group.id)
      setSelectedVersion(group.versions[0].version)
    } else if (!group.versions.some((v) => v.version === selectedVersion)) {
      setSelectedVersion(group.versions[0].version)
    }
  }, [recipeGroups, selectedRecipeId, selectedVersion])

  const selectedIng: NutritionIngredientRecord | undefined = useMemo(
    () => (editingIngId ? ingredients.find((i) => i.id === editingIngId) : undefined),
    [ingredients, editingIngId],
  )

  useEffect(() => {
    if (!selectedIng) return
    setDraft(createNutritionDraft(selectedIng.nutrition))
    setEditorError('')
    setConfirmDelete(false)
  }, [editingIngId, selectedIng?.nutrition])

  const filteredIngGroups = useMemo(() => {
    const q = ingQuery.trim().toLowerCase()
    const list = ingredients.filter((ing) => {
      if (onlyMissing && ing.nutrition) return false
      if (q && !ing.name.toLowerCase().includes(q) && !(ing.nutrition?.source ?? '').toLowerCase().includes(q)) {
        return false
      }
      return true
    })
    return groupByCategory(list, (i) => i).map((g) => ({
      key: g.category,
      label: g.label,
      items: g.items,
    }))
  }, [ingredients, ingQuery, onlyMissing])

  const ingColumns: ListColumn<NutritionIngredientRecord>[] = useMemo(() => [
    {
      key: 'name',
      label: '재료',
      width: 'minmax(0, 1.5fr)',
      mobileRole: 'primary',
      sortValue: (i) => i.name,
      render: (i) => (
        <>
          <span className="dl-title">{i.name}</span>
          {i.nutrition && <span className="dl-sub"> · {i.nutrition.source}</span>}
        </>
      ),
    },
    {
      key: 'basis',
      label: '기준',
      width: '84px',
      align: 'center',
      mobileRole: 'secondary',
      sortValue: (i) => i.nutrition?.basis ?? 'zzz',
      render: (i) => (
        <span className="dl-sub">
          {i.nutrition ? basisLabel(i.nutrition.basis) : '미등록'}
        </span>
      ),
    },
    {
      key: 'kcal',
      label: '열량 (100g)',
      width: '96px',
      align: 'right',
      mobileRole: 'right',
      sortValue: (i) => i.nutrition?.per100g.energyKcal ?? -1,
      render: (i) => (
        <b>{i.nutrition ? `${i.nutrition.per100g.energyKcal}kcal` : '–'}</b>
      ),
    },
    {
      key: 'macros',
      label: '단백 / 지방',
      width: '116px',
      align: 'right',
      mobileRole: 'meta',
      render: (i) => (
        <span className="dl-sub">
          {i.nutrition ? `단 ${i.nutrition.per100g.proteinG}g · 지 ${i.nutrition.per100g.fatG}g` : '–'}
        </span>
      ),
    },
    {
      key: 'status',
      label: '상태',
      width: '84px',
      align: 'center',
      mobileRole: 'rightSub',
      sortValue: (i) => (i.nutrition ? 1 : 0),
      render: (i) => (
        <span className={`dl-status ${i.nutrition ? '' : 'warn'}`}>
          {i.nutrition ? '등록됨' : '미등록'}
        </span>
      ),
    },
  ], [])

  const scaleParsed = useMemo(
    () => validateQueryMeasure(scaleText, '배수', false),
    [scaleText],
  )
  const feedParsed = useMemo(
    () => validateQueryMeasure(feedText, '급여량', true),
    [feedText],
  )

  useEffect(() => {
    if (!selectedRecipeId) return
    if (scaleParsed.error || feedParsed.error || scaleParsed.value === null) {
      setReportError(scaleParsed.error ?? feedParsed.error ?? '')
      return
    }
    let active = true
    setReportLoading(true)
    setReportError('')
    const params = new URLSearchParams({
      version: String(selectedVersion),
      scale: String(scaleParsed.value),
    })
    if (feedParsed.value !== null) {
      params.set('feed', String(feedParsed.value))
    }
    fetch(
      `/api/recipes/${encodeURIComponent(selectedRecipeId)}/nutrition?${params.toString()}`,
      { cache: 'no-store' },
    )
      .then(async (res) => {
        const data = await res.json().catch(() => null)
        if (!res.ok || !data) {
          throw new Error(data?.message ?? '레시피 영양 정보를 불러오지 못했어요.')
        }
        return data as NutritionReport
      })
      .then((data) => {
        if (active) setReport(data)
      })
      .catch((err: unknown) => {
        if (active) {
          setReport(null)
          setReportError(
            err instanceof Error ? err.message : '레시피 영양 정보를 불러오지 못했어요.',
          )
        }
      })
      .finally(() => {
        if (active) setReportLoading(false)
      })
    return () => {
      active = false
    }
  }, [
    selectedRecipeId,
    selectedVersion,
    scaleParsed.value,
    scaleParsed.error,
    feedParsed.value,
    feedParsed.error,
    state.revision,
  ])

  const selectedGroup = recipeGroups.find((g) => g.id === selectedRecipeId)
  const registeredCount = useMemo(
    () => ingredients.filter((i) => Boolean(i.nutrition)).length,
    [ingredients],
  )

  const macroSum = useMemo(() => calcMacroSumGrams(draft), [draft])
  const mineralSum = useMemo(() => calcMineralSumMg(draft), [draft])
  const ashVal = Number(draft.ashG.trim())
  const maxMineralMg =
    draft.ashG.trim() !== '' && Number.isFinite(ashVal) && ashVal >= 0
      ? Math.round(ashVal * 1000 * 1000) / 1000
      : 0

  async function saveIngredientNutrition(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedIng) return
    const result = validateNutritionDraft(draft)
    if (result.error || !result.value) {
      setEditorError(result.error ?? '영양 정보를 확인해 주세요.')
      return
    }
    setEditorError('')
    const ok = await props.mutate(
      '/api/ingredients',
      { ingredient: buildIngredientNutritionPayload(selectedIng, result.value) },
      `${selectedIng.name} 영양 정보를 저장했어요.`,
    )
    if (ok) {
      setConfirmDelete(false)
      setEditingIngId(null)
    }
  }

  async function deleteIngredientNutrition() {
    if (!selectedIng) return
    setEditorError('')
    const ok = await props.mutate(
      '/api/ingredients',
      { ingredient: buildIngredientNutritionPayload(selectedIng, null) },
      `${selectedIng.name} 영양 정보를 삭제했어요.`,
    )
    if (ok) {
      setConfirmDelete(false)
      setEditingIngId(null)
    }
  }

  function jumpToIngredientEditor(ingredientId: string) {
    if (!canManage) return
    setEditingIngId(ingredientId)
    setTab('ingredients')
  }

  return (
    <div className="nutr">
      {canManage && (
        <div className="segments nutr-tabs" role="tablist" aria-label="영양 분석 탭">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'recipe'}
            className={`nutr-tab${tab === 'recipe' ? ' active' : ''}`}
            onClick={() => setTab('recipe')}
          >
            <Utensils size={17} />
            레시피 영양
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'ingredients'}
            className={`nutr-tab${tab === 'ingredients' ? ' active' : ''}`}
            onClick={() => setTab('ingredients')}
          >
            <Database size={17} />
            재료 영양값 ({registeredCount}/{ingredients.length})
          </button>
        </div>
      )}

      {tab === 'recipe' ? (
        <section className="nutr-card">
          <div className="nutr-head">
            <div>
              <h2 className="nutr-title">
                <Activity size={18} />
                레시피 영양 분석
              </h2>
              <p className="nutr-sub">
                레시피·버전·배수와 확인할 급여량(g)을 선택해 전체 합계와 100g당·급여량 기준 성분을 확인해요.
              </p>
            </div>
            <span className="nutr-badge">권장 식단 판정 아님</span>
          </div>

          {recipeGroups.length === 0 ? (
            <div className="nutr-empty">등록된 레시피가 없어요.</div>
          ) : (
            <>
              <div className="nutr-controls">
                <label className="field">
                  레시피
                  <select
                    value={selectedRecipeId}
                    onChange={(e) => {
                      const nextId = e.target.value
                      setSelectedRecipeId(nextId)
                      const g = recipeGroups.find((x) => x.id === nextId)
                      if (g && g.versions[0]) setSelectedVersion(g.versions[0].version)
                    }}
                  >
                    {recipeGroups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.latestName}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  버전
                  <select
                    value={String(selectedVersion)}
                    onChange={(e) => setSelectedVersion(Number(e.target.value))}
                  >
                    {(selectedGroup?.versions ?? []).map((v) => (
                      <option key={v.version} value={v.version}>
                        v{v.version} ({v.name})
                      </option>
                    ))}
                  </select>
                </label>

                <div className="stack" style={{ gap: 'var(--space-1)' }}>
                  <label className="field">
                    배수
                    <input
                      type="number"
                      min={0.001}
                      step="any"
                      value={scaleText}
                      onChange={(e) => setScaleText(e.target.value)}
                    />
                  </label>
                  <div className="nutr-quick-row">
                    {QUICK_SCALES.map((s) => (
                      <button
                        key={s}
                        type="button"
                        className={`nutr-chip num${scaleText === s ? ' active' : ''}`}
                        onClick={() => setScaleText(s)}
                      >
                        {s}배
                      </button>
                    ))}
                  </div>
                </div>

                <div className="stack" style={{ gap: 'var(--space-1)' }}>
                  <label className="field">
                    급여량 g (선택)
                    <input
                      type="number"
                      min={0.001}
                      step="any"
                      placeholder="예: 100"
                      value={feedText}
                      onChange={(e) => setFeedText(e.target.value)}
                    />
                  </label>
                  <div className="nutr-quick-row">
                    {QUICK_FEEDS.map((f) => (
                      <button
                        key={f || 'none'}
                        type="button"
                        className={`nutr-chip num${feedText === f ? ' active' : ''}`}
                        onClick={() => setFeedText(f)}
                      >
                        {f ? `${f}g` : '미지정'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {reportError && (
                <p role="alert" className="nutr-error">
                  {reportError}
                </p>
              )}

              {reportLoading ? (
                <p className="muted">영양 성분을 계산하는 중…</p>
              ) : report ? (
                <NutritionReportView
                  report={report}
                  onEditMissing={canManage ? jumpToIngredientEditor : undefined}
                />
              ) : null}
            </>
          )}
        </section>
      ) : (
        <section className="nutr-card">
          <div className="nutr-head">
            <div>
              <h2 className="nutr-title">
                <Database size={18} />
                재료별 100g당 영양값 관리
              </h2>
              <p className="nutr-sub">
                재료를 누르면 출처, 기준 상태(생·조리)와 9개 성분을 입력하거나 삭제할 수 있어요.
              </p>
            </div>
            <span className="nutr-badge ok num">
              등록 {registeredCount} / {ingredients.length}종
            </span>
          </div>

          <div className="row wrap">
            <label className="mg-filter">
              <Search size={18} />
              <input
                type="search"
                aria-label="재료 또는 출처 검색"
                placeholder="재료명 또는 출처 검색"
                value={ingQuery}
                onChange={(e) => setIngQuery(e.target.value)}
              />
            </label>
            <button
              type="button"
              className={`filter-chip${onlyMissing ? ' active' : ''}`}
              aria-pressed={onlyMissing}
              onClick={() => setOnlyMissing((v) => !v)}
            >
              미등록만
            </button>
          </div>

          <DataList
            plain
            ariaLabel="재료 영양값 목록"
            columns={ingColumns}
            groups={filteredIngGroups}
            rowKey={(i) => i.id}
            rowClassName={(i) => (i.nutrition ? undefined : 'dl-tone-warn')}
            onRowClick={(i) => setEditingIngId(i.id)}
            empty="조건에 맞는 재료가 없어요."
          />

          {selectedIng && (
            <Modal
              wide
              title={`${selectedIng.name} · 100g당 영양값`}
              onClose={() => setEditingIngId(null)}
            >
              <form className="stack" onSubmit={saveIngredientNutrition}>
                <div className="between wrap">
                  <p className="nutr-sub">
                    {selectedIng.nutrition
                      ? `현재 등록됨 · 출처: ${selectedIng.nutrition.source} · ${basisLabel(selectedIng.nutrition.basis)}`
                      : '현재 미등록 상태예요. 일부 성분이 없으면 0으로 채우지 말고 미등록 상태로 두세요.'}
                  </p>
                  <span className={`nutr-badge ${selectedIng.nutrition ? 'ok' : 'warn'}`}>
                    {selectedIng.nutrition ? '등록됨' : '미등록'}
                  </span>
                </div>

                <div className="nutr-editor-grid cols-2">
                  <label className="field">
                    출처 (1~200자)
                    <input
                      type="text"
                      required
                      maxLength={200}
                      placeholder="예: 국가표준식품성분표 10판"
                      value={draft.source}
                      onChange={(e) => setDraft({ ...draft, source: e.target.value })}
                    />
                  </label>

                  <div className="field">
                    <span>기준 상태 (레시피 투입 시점)</span>
                    <div className="nutr-basis-group" role="group" aria-label="기준 상태">
                      <button
                        type="button"
                        className={`nutr-basis-btn${draft.basis === 'raw' ? ' active' : ''}`}
                        onClick={() => setDraft({ ...draft, basis: 'raw' })}
                      >
                        생재료 (raw)
                      </button>
                      <button
                        type="button"
                        className={`nutr-basis-btn${draft.basis === 'cooked' ? ' active' : ''}`}
                        onClick={() => setDraft({ ...draft, basis: 'cooked' })}
                      >
                        조리됨 (cooked)
                      </button>
                    </div>
                  </div>
                </div>

                <div className="nutr-editor-grid cols-3">
                  {NUTRIENT_ROWS.map((meta) => (
                    <label className="field" key={meta.key}>
                      {meta.label} ({meta.unit}/100g)
                      <input
                        type="number"
                        min={0}
                        max={meta.key === 'energyKcal' ? 900 : undefined}
                        step="any"
                        required
                        value={draft[meta.key]}
                        onChange={(e) =>
                          setDraft({ ...draft, [meta.key]: e.target.value })
                        }
                      />
                    </label>
                  ))}
                </div>

                <div className="nutr-meter-row num">
                  <span>
                    6대 성분 합계 (수분~회분):{' '}
                    <strong className={macroSum > 100 ? 'nutr-meter-over' : ''}>
                      {macroSum}g / 100g
                    </strong>
                  </span>
                  <span>
                    칼슘 + 인 합계:{' '}
                    <strong className={mineralSum > maxMineralMg ? 'nutr-meter-over' : ''}>
                      {mineralSum}mg / 회분 한도 {maxMineralMg}mg
                    </strong>
                  </span>
                </div>

                {editorError && (
                  <p role="alert" className="nutr-error">
                    {editorError}
                  </p>
                )}

                <div className="nutr-actions">
                  {selectedIng.nutrition ? (
                    confirmDelete ? (
                      <div className="row wrap">
                        <button
                          type="button"
                          className="btn danger"
                          disabled={props.busy}
                          onClick={deleteIngredientNutrition}
                        >
                          <Trash2 size={16} />
                          정말 삭제 (미등록으로 변경)
                        </button>
                        <button
                          type="button"
                          className="btn"
                          disabled={props.busy}
                          onClick={() => setConfirmDelete(false)}
                        >
                          취소
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn danger"
                        disabled={props.busy}
                        onClick={() => setConfirmDelete(true)}
                      >
                        <Trash2 size={16} />
                        영양값 삭제
                      </button>
                    )
                  ) : (
                    <span className="small muted">9개 성분을 모두 입력해야 저장할 수 있어요.</span>
                  )}

                  <button type="submit" className="btn primary" disabled={props.busy}>
                    <Save size={16} />
                    영양값 저장
                  </button>
                </div>
              </form>
            </Modal>
          )}
        </section>
      )}
    </div>
  )
}
