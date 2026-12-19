import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowDownToLine, ArrowLeft, ClipboardCheck, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { DataList, Modal, Period, grams, won, type ListColumn } from './ui'
import type { Ingredient, IngredientCategory, Props, Recipe, Workshop } from './types'
import { categoryLabels, categoryOf, categoryOrder, groupByCategory } from './categories'
import {
  buildInventoryForecast,
  groupForecastRows,
  stockStatusLabels,
  stockStatusOrder,
  type InventoryForecastRow,
} from './inventoryForecast'
import Assistant from './Assistant'
import DogProfile from './DogProfile'
import Orders from './Orders'
import './management.css'

export default function Management(p: Props) {
  return <div className="mg stack">{
    p.page === 'stock' ? <Inventory {...p} /> :
    p.page === 'recipes' ? <Recipes {...p} /> :
    p.page === 'dogs' ? <DogProfile {...p} /> :
    p.page === 'orders' ? <Orders {...p} /> :
    p.page === 'audit' ? <Audit revision={p.state.revision} /> : <Assistant {...p} />
  }</div>
}

function SearchBar({ filter, setFilter, hint, children }: { filter: string; setFilter: (v: string) => void; hint: string; children?: ReactNode }) {
  return <div className="row wrap">
    <label className="mg-filter"><Search size={18} /><input type="search" aria-label={hint} placeholder={hint} value={filter} onChange={e => setFilter(e.target.value)} /></label>
    {children}
  </div>
}
function TextField({ label, value = '', name, optional = false }: { label: string; name: string; value?: string; optional?: boolean }) {
  return <label className="field">{label}<input name={name} required={!optional} defaultValue={value} maxLength={60} /></label>
}
function Quantity({ label, name, value, min = 0, max, step = '0.001' }: { label: string; name: string; value?: number; min?: number; max?: number; step?: string }) {
  return <label className="field">{label}<input name={name} inputMode={step === '1' ? 'numeric' : 'decimal'} step={step} min={min} max={max} required type="number" defaultValue={value} /></label>
}
const toPct = (ratio: number) => Number((ratio * 100).toFixed(2))
const fromPct = (pct: number) => Number((pct / 100).toFixed(4))
const pct1 = (part: number, total: number) => total > 0 ? `${((part / total) * 100).toFixed(1)}%` : '0.0%'
function field(data: FormData, key: string) { return String(data.get(key) ?? '').trim() }
function current(w: Workshop) {
  return w.recipes.filter(r => !w.recipes.some(n => n.id === r.id && n.version > r.version))
}
const stockLabels = { receive: '입고', count: '재고 실사', discard: '폐기', incoming: '입고 예정' }
type StockKind = keyof typeof stockLabels

function Inventory(p: Props) {
  const [filter, setFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<IngredientCategory | 'all'>('all')
  const [onlyShort, setOnlyShort] = useState(false)
  const [edit, setEdit] = useState<Ingredient>()
  const [active, setActive] = useState<Ingredient>()
  const [kind, setKind] = useState<StockKind>('receive')
  const [flashedId, setFlashedId] = useState<string>()

  const flashIngredient = (id: string) => {
    setFlashedId(id)
    window.setTimeout(() => setFlashedId(prev => prev === id ? undefined : prev), 900)
  }

  const { ingredients } = p.state.workshop
  const manager = p.session.role !== 'staff'
  const linked = edit && (p.state.workshop.recipes.some(r => r.parts.some(i => i.ingredientId === edit.id))
    || p.state.workshop.dogs.some(d => d.avoid.includes(edit.id)))

  const forecast = useMemo(
    () => buildInventoryForecast(ingredients, p.state.plan.needs),
    [ingredients, p.state.plan.needs],
  )

  const q = filter.trim().toLowerCase()
  const filteredRows = useMemo(
    () => forecast.rows.filter(r => {
      if (categoryFilter !== 'all' && r.category !== categoryFilter) return false
      if (onlyShort && r.status === 'ok') return false
      if (q && !(r.ingredient.name + ' ' + r.ingredient.supplier).toLowerCase().includes(q)) return false
      return true
    }),
    [forecast.rows, categoryFilter, onlyShort, q],
  )

  const groups = useMemo(
    () => groupForecastRows(filteredRows).map(g => ({
      key: g.category,
      label: g.label,
      items: g.rows,
    })),
    [filteredRows],
  )

  const columns: ListColumn<InventoryForecastRow>[] = useMemo(() => [
    {
      key: 'name',
      label: '재료',
      width: 'minmax(0, 1.55fr)',
      mobileRole: 'primary',
      sortValue: r => r.ingredient.name,
      render: r => (
        <div>
          <span className="dl-title">{r.ingredient.name}</span>
          <span className="dl-sub"> · {r.ingredient.storage}{r.ingredient.supplier ? ` · ${r.ingredient.supplier}` : ''}</span>
        </div>
      ),
    },
    {
      key: 'stock',
      label: '보유',
      width: '96px',
      align: 'right',
      mobileRole: 'right',
      sortValue: r => r.ingredient.stock,
      render: r => (
        <b className={r.status === 'shortage' ? 'dl-danger-text' : ''}>
          {grams(r.ingredient.stock)}
        </b>
      ),
    },
    {
      key: 'required',
      label: '기간 소요',
      width: '96px',
      align: 'right',
      mobileRole: 'secondary',
      sortValue: r => r.required,
      render: r => (
        <span className={r.status === 'shortage' ? 'dl-danger-text' : ''}>
          {r.required > 0 ? grams(r.required) : '–'}
        </span>
      ),
    },
    {
      key: 'incoming',
      label: '입고 예정',
      width: '94px',
      align: 'right',
      mobileRole: 'hide',
      sortValue: r => r.ingredient.incoming,
      render: r => <span>{r.ingredient.incoming > 0 ? grams(r.ingredient.incoming) : '–'}</span>,
    },
    {
      key: 'safety',
      label: '안전재고',
      width: '90px',
      align: 'right',
      mobileRole: 'hide',
      sortValue: r => r.ingredient.safety,
      render: r => <span className="dl-sub">{grams(r.ingredient.safety)}</span>,
    },
    {
      key: 'status',
      label: '상태',
      width: '88px',
      align: 'center',
      mobileRole: 'rightSub',
      sortValue: r => stockStatusOrder[r.status],
      render: r => (
        <span className={'dl-status ' + (r.status === 'shortage' ? 'danger' : r.status === 'low' ? 'warn' : '')}>
          {stockStatusLabels[r.status]}
        </span>
      ),
    },
  ], [])

  const openStock = (i: Ingredient, k: StockKind = 'receive') => {
    setActive(i)
    setKind(k)
  }

  const activeRow = active ? forecast.rows.find(r => r.ingredient.id === active.id) : undefined

  return <>
    <Period from={p.from} to={p.to} today={p.state.today} setRange={p.setRange} />

    <div className="figure-strip">
      <div className="figure-cell">
        <span className="figure-label">부족 (보유 &lt; 소요)</span>
        <span className={'figure-value' + (forecast.shortageCount > 0 ? ' vermilion' : '')}>{forecast.shortageCount}종</span>
        <span className="figure-note">즉시 확인 필요</span>
      </div>
      <div className="figure-cell">
        <span className="figure-label">부족 예상</span>
        <span className={'figure-value' + (forecast.lowCount > 0 ? ' amber' : '')}>{forecast.lowCount}종</span>
        <span className="figure-note">안전재고 포함 기준</span>
      </div>
      <div className="figure-cell">
        <span className="figure-label">여유</span>
        <span className="figure-value verdigris">{Math.max(0, ingredients.length - forecast.shortageCount - forecast.lowCount)}종</span>
        <span className="figure-note">전체 {ingredients.length}종 중</span>
      </div>
      <div className="figure-cell">
        <span className="figure-label">조회 기간</span>
        <span className="figure-value" style={{ fontSize: '19px' }}>{p.from === p.to ? p.from.slice(5).replace('-', '.') : `${p.from.slice(5).replace('-', '.')} – ${p.to.slice(5).replace('-', '.')}`}</span>
        <span className="figure-note">선택 기간 소요 기준</span>
      </div>
    </div>

    <SearchBar filter={filter} setFilter={setFilter} hint="재료 또는 구매처 검색">
      {manager && (
        <button
          className="btn primary"
          onClick={() => setEdit({
            id: '',
            name: '',
            stock: 0,
            safety: 0,
            incoming: 0,
            packGrams: 1000,
            packPrice: 0,
            storage: '냉장',
            supplier: '',
            loss: 0,
            category: categoryFilter === 'all' ? 'other' : categoryFilter,
          })}
        >
          <Plus size={17} />재료 등록
        </button>
      )}
    </SearchBar>

    <div className="mg-filter-row" role="group" aria-label="재고 필터">
      <button
        type="button"
        className={'filter-chip' + (onlyShort ? ' active' : '')}
        aria-pressed={onlyShort}
        onClick={() => setOnlyShort(v => !v)}
      >
        부족·부족 예상만
      </button>
      <button
        type="button"
        className={'filter-chip' + (categoryFilter === 'all' ? ' active' : '')}
        aria-pressed={categoryFilter === 'all'}
        onClick={() => setCategoryFilter('all')}
      >
        전체
      </button>
      {categoryOrder.map(cat => (
        <button
          key={cat}
          type="button"
          className={'filter-chip' + (categoryFilter === cat ? ' active' : '')}
          aria-pressed={categoryFilter === cat}
          onClick={() => setCategoryFilter(cat)}
        >
          {categoryLabels[cat]}
        </button>
      ))}
    </div>

    <DataList
      ariaLabel="분류별 재고 목록"
      columns={columns}
      groups={groups}
      rowKey={r => r.ingredient.id}
      rowClassName={r => {
        const tone = r.status === 'shortage' ? 'dl-tone-danger' : r.status === 'low' ? 'dl-tone-warn' : ''
        const fl = flashedId === r.ingredient.id ? 'dl-flash' : ''
        return [tone, fl].filter(Boolean).join(' ') || undefined
      }}
      onRowClick={r => openStock(r.ingredient, 'receive')}
      empty="조건에 맞는 재료가 없어요."
      footer={
        <>
          <span>표시 합계 ({filteredRows.length}종)</span>
          <span className="tabular">
            보유 {grams(filteredRows.reduce((s, r) => s + r.ingredient.stock, 0))} · 소요 {grams(filteredRows.reduce((s, r) => s + r.required, 0))}
          </span>
        </>
      }
      renderMobile={r => (
        <div className="dl-mobile">
          <div className="dl-m-left">
            <div className="dl-m-primary">{r.ingredient.name}</div>
            <div className="dl-m-secondary">
              <span>소요 {r.required > 0 ? grams(r.required) : '–'}</span>
              <span className="dl-m-sep">·</span>
              <span>입고 {r.ingredient.incoming > 0 ? grams(r.ingredient.incoming) : '–'}</span>
              <span className="dl-m-sep">·</span>
              <span>안전 {grams(r.ingredient.safety)}</span>
            </div>
          </div>
          <div className="dl-m-right">
            <div className={'dl-m-right-main' + (r.status === 'shortage' ? ' dl-danger-text' : '')}>
              {grams(r.ingredient.stock)}
            </div>
            <div className="dl-m-right-sub">
              <span className={'dl-status ' + (r.status === 'shortage' ? 'danger' : r.status === 'low' ? 'warn' : '')}>
                {stockStatusLabels[r.status]}
              </span>
            </div>
          </div>
        </div>
      )}
    />

    {active && <Modal title={active.name + ' · ' + grams(active.stock) + ' 보유'} onClose={() => setActive(undefined)}>
      <div className="stack">
        <div className="between wrap">
          <div className="mg-line">
            <span className="pill demo">{categoryLabels[categoryOf(active)]}</span>
            <span className="pill demo">{active.storage}</span>
            {activeRow && (
              <span className={'pill ' + (activeRow.status === 'shortage' ? 'warn' : activeRow.status === 'low' ? 'caution' : '')}>
                {stockStatusLabels[activeRow.status]}
              </span>
            )}
          </div>
          {manager && (
            <button
              type="button"
              className="btn small"
              onClick={() => {
                const target = active
                setActive(undefined)
                setEdit(target)
              }}
            >
              <Pencil size={15} />재료 정보 수정
            </button>
          )}
        </div>

        <div className="mg-data">
          <div><span>보유</span><b className={activeRow?.status === 'shortage' ? 'mg-low' : ''}>{grams(active.stock)}</b></div>
          <div><span>기간 소요</span><b>{grams(activeRow?.required ?? 0)}</b></div>
          <div><span>입고 예정</span><b>{grams(active.incoming)}</b></div>
        </div>

        <p className="small muted tabular">
          안전재고 {grams(active.safety)}
          {(active.loss ?? 0) > 0 && ` · 손실률 ${toPct(active.loss!)}%`}
          {active.supplier ? ` · ${active.supplier}` : ''}
          <br />
          한 팩 {grams(active.packGrams)}{manager && ' · ' + won(active.packPrice)}
        </p>

        <div className="row">
          <button
            type="button"
            className={'btn block' + (kind === 'receive' ? ' primary' : '')}
            onClick={() => setKind('receive')}
          >
            <ArrowDownToLine size={16} />입고
          </button>
          <button
            type="button"
            className={'btn block' + (kind === 'count' ? ' primary' : '')}
            onClick={() => setKind('count')}
          >
            <ClipboardCheck size={16} />재고 조정
          </button>
        </div>

        <form className="stack" onSubmit={async e => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          if (await p.mutate('/api/stock', { ingredientId: active.id, kind, grams: Number(f.get('grams')), note: field(f, 'note') }, stockLabels[kind] + ' 내역을 저장했어요.')) {
            flashIngredient(active.id)
            setActive(undefined)
          }
        }}>
          <label className="field">처리 유형
            <select value={kind} onChange={e => setKind(e.target.value as StockKind)}>
              {Object.entries(stockLabels).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
            </select>
          </label>
          <Quantity
            key={kind}
            name="grams"
            label={{ receive: '추가 입고량 (g)', discard: '폐기할 양 (g)', incoming: '전체 입고 예정량 (g)', count: '실제 남은 총량 (g)' }[kind]}
            value={{ receive: active.packGrams, discard: undefined, incoming: active.incoming, count: active.stock }[kind]}
            min={['count', 'incoming'].includes(kind) ? 0 : 0.001}
          />
          {kind === 'receive' && <p className="small muted">한 팩 {grams(active.packGrams)}입니다. 입고 예정 {grams(active.incoming)}에서 받은 만큼 줄어들어요.</p>}
          <TextField name="note" label="사유 또는 메모" optional />
          <button className="btn primary" disabled={p.busy}>{stockLabels[kind]} 저장</button>
        </form>
      </div>
    </Modal>}

    {edit && <Modal title={edit.id ? '재료 정보 수정' : '재료 등록'} onClose={() => setEdit(undefined)}>
      <form className="stack" onSubmit={async e => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const ingredient = {
          ...edit,
          name: field(f, 'name'),
          category: (field(f, 'category') || 'other') as IngredientCategory,
          supplier: field(f, 'supplier'),
          storage: field(f, 'storage'),
          safety: Number(f.get('safety')),
          stock: edit.id ? edit.stock : Number(f.get('stock')),
          packPrice: Number(f.get('packPrice')),
          packGrams: Number(f.get('packGrams')),
          loss: fromPct(Number(f.get('lossPercent'))),
        }
        if (await p.mutate('/api/ingredients', { ingredient }, '재료 정보를 저장했어요.')) {
          if (edit.id) flashIngredient(edit.id)
          setEdit(undefined)
        }
      }}>
        {linked ? <label className="field">재료명<input name="name" readOnly value={edit.name} />
          <small className="muted">레시피나 식이 주의에 연결된 이름은 유지해요.</small></label>
          : <TextField label="재료명" name="name" value={edit.name} />}
        <div className="mg-fields">
          <label className="field">재료 분류
            <select name="category" defaultValue={categoryOf(edit)}>
              {categoryOrder.map(c => <option key={c} value={c}>{categoryLabels[c]}</option>)}
            </select>
          </label>
          <label className="field">보관 방법
            <select name="storage" defaultValue={edit.storage}>
              {['냉장', '냉동', '실온'].map(s => <option key={s}>{s}</option>)}
            </select>
          </label>
          <Quantity label="안전재고 (g)" name="safety" value={edit.safety} />
          <Quantity name="packGrams" label="한 팩 중량 (g)" min={1} value={edit.packGrams} />
          <Quantity name="packPrice" label="한 팩 가격 (원)" step="1" min={1} value={edit.packPrice || undefined} />
          <Quantity name="lossPercent" label="손질 손실률 (%)" min={0} max={90} step="0.1" value={toPct(edit.loss ?? 0)} />
        </div>
        <p className="small muted">손실률은 0~90% 범위로 입력해요. 예: 20%면 순중량 400g 기준 원재료 500g으로 계산해요.</p>
        <TextField label="구매처" name="supplier" value={edit.supplier} />
        {!edit.id && <Quantity name="stock" label="현재 보유량 (g)" value={edit.stock} />}
        <button className="btn primary" disabled={p.busy}>재료 저장</button>
      </form>
    </Modal>}
  </>
}

type Entry = { revision: number; actor: string; at: string; action: string }
const actions: Record<string, string> = {
  purchases: '구매 요청',
  bookings: '예약',
  batches: '생산',
  ingredients: '재료',
  recipes: '레시피',
  stock: '재고',
  dogs: '강아지 프로필',
  owners: '보호자',
  products: '판매 제품',
  production: '생산 계획',
  tasks: '업무',
  daynotes: '날짜 메모',
}

function Audit({ revision }: { revision: number }) {
  const [rows, set] = useState<Entry[]>()
  const [error, fail] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/audit', { signal: controller.signal }).then(r => { if (!r.ok) throw Error(); return r.json() }).then(set)
      .catch(() => { if (!controller.signal.aborted) fail(true) })
    return () => controller.abort()
  }, [revision])
  return <section className="stack">
    <div className="ledger-head">
      <h2>최근 변경 내역</h2>
      {rows && <span className="small muted tabular">{rows.length}건</span>}
    </div>
    {error ? <p className="warning">변경 내역을 불러오지 못했어요.</p> : !rows ? <p>불러오는 중…</p> : !rows.length ? <p className="muted">저장한 변경 사항이 아직 없어요.</p> :
      <ul className="mg-list">{rows.map(row => {
        const [group, , op] = row.action.split('/')
        return <li key={row.revision}>
          <span><b>{actions[group] ?? group} {op === 'cancel' ? '취소' : op === 'complete' ? '완료' : op === 'approve' ? '승인' : op === 'delete' ? '삭제' : '저장'}</b><br /><small className="muted">{row.actor} · #{row.revision}</small></span>
          <span className="muted small">{new Date(row.at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'short' })}</span>
        </li>
      })}</ul>}
  </section>
}

interface RecipePartRow {
  ingredientId: string
  name: string
  grams: number
  ratio: string
  category: IngredientCategory
}

function RecipePartsTable({ recipe, w }: { recipe: Recipe; w: Workshop }) {
  const totalGrams = recipe.parts.reduce((sum, part) => sum + part.grams, 0)
  const rows: RecipePartRow[] = recipe.parts.map(part => {
    const ing = w.ingredients.find(i => i.id === part.ingredientId)
    return {
      ingredientId: part.ingredientId,
      name: ing?.name ?? part.ingredientId,
      grams: part.grams,
      ratio: pct1(part.grams, totalGrams),
      category: categoryOf(ing),
    }
  })
  const groups = groupByCategory(rows, r => ({ category: r.category })).map(g => ({
    key: g.category,
    label: g.label,
    items: g.items,
  }))
  const cols: ListColumn<RecipePartRow>[] = [
    {
      key: 'name',
      label: '재료',
      width: 'minmax(0, 1.8fr)',
      mobileRole: 'primary',
      render: r => <span className="dl-title">{r.name}</span>,
    },
    {
      key: 'grams',
      label: '중량',
      width: '96px',
      align: 'right',
      mobileRole: 'right',
      render: r => <b>{grams(r.grams)}</b>,
    },
    {
      key: 'ratio',
      label: '비율',
      width: '74px',
      align: 'right',
      mobileRole: 'rightSub',
      render: r => <span className="dl-sub">{r.ratio}</span>,
    },
  ]
  return <DataList
    plain
    ariaLabel={`${recipe.name} 재료 구성`}
    columns={cols}
    groups={groups}
    rowKey={r => r.ingredientId}
    empty="등록된 재료가 없어요."
    footer={
      <>
        <span>투입 합계 ({recipe.parts.length}종)</span>
        <span className="tabular">{grams(totalGrams)} · 100%</span>
      </>
    }
  />
}

function Recipes(p: Props) {
  const [filter, setFilter] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [edit, setEdit] = useState<Recipe>()
  const w = p.state.workshop
  const manager = p.session.role !== 'staff'
  const ingName = (id: string) => w.ingredients.find(i => i.id === id)?.name ?? ''

  const allLatest = useMemo(() => current(w), [w])
  const q = filter.trim().toLowerCase()
  const items = useMemo(
    () => allLatest.filter(r =>
      !q
      || r.name.toLowerCase().includes(q)
      || r.parts.some(part => ingName(part.ingredientId).toLowerCase().includes(q)),
    ),
    [allLatest, q, w.ingredients],
  )

  const expectedWeight = (r: Recipe) => {
    const key = r.id + '@' + r.version
    if (p.state.recipeWeights && key in p.state.recipeWeights) return p.state.recipeWeights[key]
    return r.parts.reduce((sum, part) => sum + part.grams, 0) * (r.yield ?? 1)
  }

  const recipeCost = (r: Recipe) => p.state.recipeCosts[r.id + '@' + r.version] ?? 0

  const selectedRecipe = selectedId ? allLatest.find(r => r.id === selectedId) : undefined
  // 데스크톱에서는 선택 전에도 첫 번째 레시피를 우측 패널에 표시, 모바일은 selectedId가 있을 때만 상세 표시
  const desktopDetail = selectedRecipe ?? items[0]

  const recipeColumns: ListColumn<Recipe>[] = useMemo(() => {
    const cols: ListColumn<Recipe>[] = [
      {
        key: 'name',
        label: '레시피',
        width: 'minmax(0, 1.6fr)',
        mobileRole: 'primary',
        sortValue: r => r.name,
        render: r => <span className="dl-title">{r.name}</span>,
      },
      {
        key: 'version',
        label: '버전',
        width: '56px',
        align: 'center',
        mobileRole: 'secondary',
        sortValue: r => r.version,
        render: r => <span className="dl-sub">v{r.version}</span>,
      },
      {
        key: 'parts',
        label: '재료',
        width: '68px',
        align: 'right',
        mobileRole: 'meta',
        sortValue: r => r.parts.length,
        render: r => <span className="dl-sub">{r.parts.length}종</span>,
      },
      {
        key: 'weight',
        label: '1배 완성',
        width: '92px',
        align: 'right',
        mobileRole: 'right',
        sortValue: r => expectedWeight(r),
        render: r => <b>{grams(expectedWeight(r))}</b>,
      },
    ]
    if (manager) {
      cols.push({
        key: 'cost',
        label: '재료비',
        width: '92px',
        align: 'right',
        mobileRole: 'rightSub',
        sortValue: r => recipeCost(r),
        render: r => <span className="dl-sub">{won(recipeCost(r))}</span>,
      })
    }
    return cols
  }, [manager, p.state.recipeWeights, p.state.recipeCosts])

  const renderDetailCard = (r: Recipe, showBack: boolean) => {
    const inputSum = r.parts.reduce((sum, part) => sum + part.grams, 0)
    const oldVersions = w.recipes.filter(old => old.id === r.id && old.version !== r.version).reverse()
    return (
      <section className="card stack rcp-detail-card">
        {showBack && (
          <button
            type="button"
            className="btn small rcp-back-btn"
            onClick={() => setSelectedId(null)}
          >
            <ArrowLeft size={16} />레시피 목록으로
          </button>
        )}
        <div className="between wrap">
          <div className="mg-line">
            <h2>{r.name}</h2>
            <span className="pill demo">v{r.version}</span>
            {(r.yield ?? 1) !== 1 && <span className="pill demo">수율 {toPct(r.yield!)}%</span>}
          </div>
          {manager && (
            <button
              type="button"
              className="btn small"
              aria-label={r.name + ' 수정'}
              onClick={() => setEdit({ ...r, parts: r.parts.map(x => ({ ...x })) })}
            >
              <Pencil size={15} />수정
            </button>
          )}
        </div>

        <div className="mg-data">
          <div><span>재료 수</span><b>{r.parts.length}종</b></div>
          <div><span>투입 / 1배 완성</span><b>{grams(inputSum)} → {grams(expectedWeight(r))}</b></div>
          {manager && <div><span>1배 재료비</span><b>{won(recipeCost(r))}</b></div>}
        </div>

        <RecipePartsTable recipe={r} w={w} />

        {r.method && (
          <div className="rcp-method">
            <span className="small muted">조리 방법</span>
            <p className="mg-preserve small">{r.method}</p>
          </div>
        )}

        {oldVersions.length > 0 && (
          <details className="mg-details">
            <summary>이전 버전 보기 ({oldVersions.length})</summary>
            <div className="stack" style={{ marginTop: '8px' }}>
              {oldVersions.map(old => (
                <div className="stack mg-details" key={old.version}>
                  <div className="between wrap small">
                    <b>v{old.version} · {old.name}</b>
                    <span className="muted tabular">
                      완성 예상 {grams(expectedWeight(old))}
                      {(old.yield ?? 1) !== 1 ? ` · 수율 ${toPct(old.yield!)}%` : ''}
                    </span>
                  </div>
                  <RecipePartsTable recipe={old} w={w} />
                  {old.method && <p className="mg-preserve small muted">{old.method}</p>}
                </div>
              ))}
            </div>
          </details>
        )}
      </section>
    )
  }

  return <>
    <div className={'rcp-layout' + (selectedRecipe ? ' has-mobile-detail' : '')}>
      <div className="rcp-master stack">
        <SearchBar filter={filter} setFilter={setFilter} hint="레시피 또는 재료 검색">
          {manager && w.ingredients.length > 0 && (
            <button
              className="btn primary"
              onClick={() => setEdit({
                id: '',
                name: '',
                version: 1,
                method: '',
                yield: 1,
                parts: [{ ingredientId: w.ingredients[0].id, grams: 100 }],
              })}
            >
              <Plus size={17} />레시피 등록
            </button>
          )}
        </SearchBar>

        <DataList
          ariaLabel="레시피 목록"
          columns={recipeColumns}
          items={items}
          rowKey={r => r.id}
          rowClassName={r => desktopDetail?.id === r.id ? 'dl-selected' : undefined}
          onRowClick={r => setSelectedId(r.id)}
          empty="조건에 맞는 레시피가 없어요."
        />
      </div>

      <div className="rcp-detail">
        {desktopDetail ? (
          renderDetailCard(desktopDetail, Boolean(selectedRecipe))
        ) : (
          <section className="card">
            <p className="empty">왼쪽 목록에서 레시피를 선택해 주세요.</p>
          </section>
        )}
      </div>
    </div>

    {edit && (
      <RecipeEditorModal
        recipe={edit}
        workshop={w}
        busy={p.busy}
        onClose={() => setEdit(undefined)}
        onSave={async (payload) => {
          if (await p.mutate('/api/recipes', { recipe: payload }, '레시피를 저장했어요.')) {
            setEdit(undefined)
          }
        }}
      />
    )}
  </>
}

function RecipeEditorModal({
  recipe,
  workshop: w,
  busy,
  onClose,
  onSave,
}: {
  recipe: Recipe
  workshop: Workshop
  busy: boolean
  onClose: () => void
  onSave: (recipe: Recipe) => Promise<void>
}) {
  const [name, setName] = useState(recipe.name)
  const [yieldPct, setYieldPct] = useState(String(toPct(recipe.yield ?? 1)))
  const [method, setMethod] = useState(recipe.method)
  const [parts, setParts] = useState(() => recipe.parts.map(pt => ({ ingredientId: pt.ingredientId, gramsText: String(pt.grams) })))
  const [addCat, setAddCat] = useState<IngredientCategory | 'all'>('all')
  const [addQuery, setAddQuery] = useState('')
  const [addIngId, setAddIngId] = useState('')

  const usedIds = useMemo(() => new Set(parts.map(pt => pt.ingredientId)), [parts])

  const availableToAdd = useMemo(() => {
    const q = addQuery.trim().toLowerCase()
    return w.ingredients.filter(ing => {
      if (usedIds.has(ing.id)) return false
      if (addCat !== 'all' && categoryOf(ing) !== addCat) return false
      if (q && !ing.name.toLowerCase().includes(q)) return false
      return true
    })
  }, [w.ingredients, usedIds, addCat, addQuery])

  const groupedAvailable = useMemo(
    () => groupByCategory(availableToAdd, ing => ing),
    [availableToAdd],
  )

  const selectedAddId = availableToAdd.some(i => i.id === addIngId)
    ? addIngId
    : (availableToAdd[0]?.id ?? '')

  const totalGrams = parts.reduce((sum, pt) => {
    const n = Number(pt.gramsText)
    return sum + (Number.isFinite(n) && n > 0 ? n : 0)
  }, 0)
  const yieldNum = Number(yieldPct)
  const expected = Number.isFinite(yieldNum) ? totalGrams * (yieldNum / 100) : totalGrams

  const addIngredient = () => {
    if (!selectedAddId) return
    setParts(prev => [...prev, { ingredientId: selectedAddId, gramsText: '100' }])
    setAddQuery('')
  }

  return (
    <Modal wide title={recipe.id ? '새 버전 만들기' : '레시피 등록'} onClose={onClose}>
      <form
        className="stack"
        onSubmit={async e => {
          e.preventDefault()
          await onSave({
            ...recipe,
            name: name.trim(),
            method: method.trim(),
            yield: fromPct(Number(yieldPct)),
            parts: parts.map(pt => ({ ingredientId: pt.ingredientId, grams: Number(pt.gramsText) })),
          })
        }}
      >
        {recipe.id && <p className="notice">기존 수업과 생산 계획은 원래 레시피를 유지해요.</p>}

        <div className="mg-fields">
          <label className="field">
            레시피명
            <input required maxLength={60} value={name} onChange={e => setName(e.target.value)} />
          </label>
          <label className="field">
            조리 수율 (%)
            <input
              type="number"
              inputMode="decimal"
              min={10}
              max={200}
              step="0.1"
              required
              value={yieldPct}
              onChange={e => setYieldPct(e.target.value)}
            />
          </label>
        </div>
        <p className="small muted">수율은 10~200% 범위로 입력해요. 기본값 100%이며 완성 예상 중량 계산에만 사용해요.</p>

        {/* 재료 추가 바: 분류 선택 + 검색 + 분류별 optgroup 선택 */}
        <div className="rcp-add-box stack">
          <div className="between wrap">
            <b>재료 추가</b>
            <span className="small muted tabular">추가 가능 {availableToAdd.length}종</span>
          </div>
          <div className="rcp-add-filters">
            <select
              aria-label="추가할 재료 분류"
              value={addCat}
              onChange={e => setAddCat(e.target.value as IngredientCategory | 'all')}
            >
              <option value="all">전체 분류</option>
              {categoryOrder.map(c => <option key={c} value={c}>{categoryLabels[c]}</option>)}
            </select>
            <input
              type="search"
              aria-label="추가할 재료 검색"
              placeholder="재료명 검색"
              value={addQuery}
              onChange={e => setAddQuery(e.target.value)}
            />
          </div>
          <div className="rcp-add-pick">
            <select
              aria-label="추가할 재료 선택"
              value={selectedAddId}
              disabled={availableToAdd.length === 0}
              onChange={e => setAddIngId(e.target.value)}
            >
              {availableToAdd.length === 0 ? (
                <option value="">추가할 수 있는 재료가 없어요</option>
              ) : (
                groupedAvailable.map(g => (
                  <optgroup key={g.category} label={g.label}>
                    {g.items.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </optgroup>
                ))
              )}
            </select>
            <button
              type="button"
              className="btn"
              disabled={!selectedAddId}
              onClick={addIngredient}
            >
              <Plus size={16} />추가
            </button>
          </div>
        </div>

        {/* 표 형태 재료 편집 목록 (30종 이상 대응) */}
        <div className="rcp-edit-table" role="table" aria-label="1배 기준 재료 목록">
          <div className="rcp-edit-head" role="row">
            <span role="columnheader">재료 (분류별)</span>
            <span role="columnheader" className="align-right">중량 (g)</span>
            <span role="columnheader" className="align-right">비율</span>
            <span role="columnheader" className="align-center">삭제</span>
          </div>
          <div className="rcp-edit-body">
            {parts.map((part, idx) => {
              const selectable = w.ingredients.filter(
                i => i.id === part.ingredientId || !usedIds.has(i.id),
              )
              const groupedSelectable = groupByCategory(selectable, i => i)
              const currentIng = w.ingredients.find(i => i.id === part.ingredientId)
              return (
                <div className="rcp-edit-row" role="row" key={part.ingredientId}>
                  <select
                    value={part.ingredientId}
                    aria-label={`재료 ${idx + 1}`}
                    onChange={e => {
                      const nextId = e.target.value
                      setParts(prev => prev.map((x, i) => i === idx ? { ...x, ingredientId: nextId } : x))
                    }}
                  >
                    {groupedSelectable.map(g => (
                      <optgroup key={g.category} label={g.label}>
                        {g.items.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
                      </optgroup>
                    ))}
                  </select>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.001"
                    min="0.001"
                    required
                    aria-label={`${currentIng?.name ?? '재료'} 중량`}
                    value={part.gramsText}
                    onChange={e => {
                      const val = e.target.value
                      setParts(prev => prev.map((x, i) => i === idx ? { ...x, gramsText: val } : x))
                    }}
                  />
                  <span className="rcp-edit-ratio tabular">{pct1(Number(part.gramsText) || 0, totalGrams)}</span>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="재료 빼기"
                    disabled={parts.length === 1}
                    onClick={() => setParts(prev => prev.filter((_, i) => i !== idx))}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              )
            })}
          </div>
          <div className="rcp-edit-foot between wrap tabular">
            <span>총 {parts.length}종 · 투입 {grams(totalGrams)}</span>
            <strong>1배 완성 예상 {grams(Math.round(expected * 100) / 100)}</strong>
          </div>
        </div>

        <label className="field">
          조리 방법
          <textarea rows={3} maxLength={1000} value={method} onChange={e => setMethod(e.target.value)} />
        </label>
        <button className="btn primary" disabled={busy}>{recipe.id ? '새 버전 저장' : '레시피 저장'}</button>
      </form>
    </Modal>
  )
}
