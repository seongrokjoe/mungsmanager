import { useMemo, useState } from 'react'
import { AlertTriangle, ArrowRight, CheckCircle2, ChevronDown, ClipboardCopy, Printer, ShoppingBasket, Store, Truck } from 'lucide-react'
import type { Batch, Booking, Part, ProductionRun, Props, Sheet, Status, Workshop } from './types'
import type { CatalogPlan, PurchaseLine } from './catalogTypes'
import { categoryLabels, categoryOf, groupByCategory } from './categories'
import { DataList, Modal, Period, grams, shortDate, won, type ListColumn } from './ui'
import { menuText, recipeFor, statusText } from './Bookings'
import PurchaseQueue from './PurchaseQueue'

export function Planning(props: Props) {
  return <div className="stack planning">
    <Period {...props} today={props.state.today} />
    <div className="print-heading">Mungs · {props.page === 'prep' ? '수업 준비표' : '장보기 목록'} · {props.from} – {props.to}</div>
    {props.page === 'prep' ? <Prep {...props} /> : <Shopping {...props} />}
  </div>
}

const ingredient = (w: Workshop, id: string) => w.ingredients.find(i => i.id === id)
const ingredientName = (w: Workshop, id: string) => ingredient(w, id)?.name ?? id

interface ShoppingRow {
  key: string
  line: PurchaseLine
  ingName: string
  categoryLabel: string
  shortage: number
  subtotal: number
  required?: number
  safety: number
  stock: number
  incoming: number
}

function Shopping(props: Props) {
  const { state: { plan, workshop: w, earlier }, from, to, session, go, toast, setRange } = props
  const [manual, show] = useState(false)
  const [detail, setDetail] = useState<ShoppingRow>()
  const prices = session.role !== 'staff'
  const v7Plan = plan as CatalogPlan
  const needByIngredient = useMemo(() => new Map(plan.needs.map(n => [n.ingredientId, n])), [plan.needs])

  const purchaseLines: PurchaseLine[] = v7Plan.purchaseLines ?? plan.needs.filter(n => n.packs > 0).map(n => {
    const i = ingredient(w, n.ingredientId)
    return {
      ingredientId: n.ingredientId,
      supplier: i?.supplier ?? '',
      name: i?.name ?? n.ingredientId,
      packGrams: i?.packGrams ?? 1000,
      packPrice: i?.packPrice ?? 0,
      packs: n.packs,
      subtotal: n.amount,
    }
  })

  const supplierTotals = prices ? (v7Plan.supplierTotals ?? []) : []
  const supplierTotalMap = new Map(supplierTotals.map(t => [t.supplier || '구매처 미지정', t]))
  const unavailable = v7Plan.unavailable ?? []
  const supplierName = (s: string) => s || '구매처 미지정'
  const stores = [...new Set(purchaseLines.map(l => supplierName(l.supplier)))]

  const groups = stores.map(name => ({
    name,
    items: purchaseLines.filter(l => supplierName(l.supplier) === name).map((l): ShoppingRow => {
      const i = ingredient(w, l.ingredientId)
      const need = needByIngredient.get(l.ingredientId)
      return {
        key: l.productId ?? l.ingredientId,
        line: l,
        ingName: i?.name ?? l.ingredientId,
        categoryLabel: categoryLabels[categoryOf(i)],
        shortage: need?.shortage ?? 0,
        subtotal: l.subtotal ?? l.packPrice * l.packs,
        required: need?.required,
        safety: i?.safety ?? 0,
        stock: i?.stock ?? 0,
        incoming: i?.incoming ?? 0,
      }
    }),
    total: supplierTotalMap.get(name),
  }))

  const shoppingColumns: ListColumn<ShoppingRow>[] = useMemo(() => {
    const cols: ListColumn<ShoppingRow>[] = [
      {
        key: 'name',
        label: '재료',
        width: 'minmax(0, 1.6fr)',
        mobileRole: 'primary',
        sortValue: r => r.ingName,
        render: r => (
          <>
            <span className="dl-title">{r.ingName}</span>
            {r.line.name && r.line.name !== r.ingName && (
              <span className="dl-sub"> · {r.line.name}</span>
            )}
          </>
        ),
      },
      {
        key: 'category',
        label: '분류',
        width: '92px',
        mobileRole: 'secondary',
        sortValue: r => r.categoryLabel,
        render: r => <span className="dl-sub">{r.categoryLabel}</span>,
      },
      {
        key: 'shortage',
        label: '부족량',
        width: '96px',
        align: 'right',
        mobileRole: 'meta',
        sortValue: r => r.shortage,
        render: r => (
          <span className="dl-danger-text">{r.shortage > 0 ? `부족 ${grams(r.shortage)}` : '–'}</span>
        ),
      },
      {
        key: 'packs',
        label: '팩×수량',
        width: '126px',
        align: 'right',
        mobileRole: 'right',
        sortValue: r => r.line.packs,
        render: r => (
          <strong>{grams(r.line.packGrams)} × {r.line.packs}팩</strong>
        ),
      },
    ]
    if (prices) {
      cols.push({
        key: 'amount',
        label: '금액',
        width: '104px',
        align: 'right',
        mobileRole: 'rightSub',
        sortValue: r => r.subtotal,
        render: r => <b>{won(r.subtotal)}</b>,
      })
    }
    return cols
  }, [prices])

  const text = [
    'Mungs 장보기 · ' + from + (from === to ? '' : ' ~ ' + to),
    ...groups.flatMap(g => [
      '[' + g.name + ']' + (prices && g.total ? ' (' + g.total.reason + ')' : ''),
      ...g.items.map(r => {
        const itemLabel = r.line.name && r.line.name !== r.ingName ? `${r.ingName} (${r.line.name})` : r.ingName
        return itemLabel + ' ' + grams(r.line.packGrams) + ' × ' + r.line.packs + '팩' + (prices ? ' · ' + won(r.subtotal) : '')
      }),
      ...(prices && g.total ? ['  소계 ' + won(g.total.subtotal) + ' · 배송비 ' + (g.total.shippingFee > 0 ? won(g.total.shippingFee) : '무료') + ' → ' + won(g.total.amount)] : []),
    ]),
    ...(unavailable.length ? ['[구매 불가]', ...unavailable.map(u => ingredientName(w, u.ingredientId) + ' · ' + u.reason)] : []),
    ...(prices && purchaseLines.length ? ['구매 예상액 ' + won(plan.amount) + ' (배송비 포함)'] : []),
  ].join('\n')

  async function copy() {
    try { await navigator.clipboard.writeText(text); toast('목록을 복사했어요.') }
    catch { show(true) }
  }

  return <>
    {earlier && <div className="warning stack">
      <b>아래 목록에 앞선 미완료 일정 {earlier.count}건은 빠져 있어요.</b>
      <p>앞선 일정 포함 시 {earlier.shortages.length
        ? earlier.shortages.map(s => ingredientName(w, s.ingredientId) + ' ' + grams(s.grams)).join(', ') + ' 부족'
        : '추가 구매가 필요 없어요.'}</p>
      <button className="btn no-print" onClick={() => setRange(earlier.from, to)}>{shortDate(earlier.from)}부터 합산하기</button>
    </div>}

    <div className="figure-strip">
      <div className="figure-cell">
        <span className="figure-label">구매 필요 품목</span>
        <span className="figure-value">{purchaseLines.length}종</span>
        <span className="figure-note">{unavailable.length > 0 ? `구매 불가 ${unavailable.length}종 포함` : `${stores.length}개 구매처`}</span>
      </div>
      <div className="figure-cell">
        <span className="figure-label">{prices ? '예상 결제액' : '구매처'}</span>
        <span className="figure-value">{prices ? won(plan.amount) : `${stores.length}곳`}</span>
        <span className="figure-note">{prices ? '배송비 포함 · 실제 결제 없음' : '실제 주문 미진행'}</span>
      </div>
      <div className="figure-cell">
        <span className="figure-label">총 포장 수량</span>
        <span className="figure-value">{purchaseLines.reduce((sum, l) => sum + l.packs, 0)}팩</span>
        <span className="figure-note">안전재고 포함 올림</span>
      </div>
      <div className="figure-cell">
        <span className="figure-label">조회 기간</span>
        <span className="figure-value" style={{ fontSize: '19px' }}>{from === to ? shortDate(from) : `${from.slice(5).replace('-', '.')} – ${to.slice(5).replace('-', '.')}`}</span>
        <span className="figure-note">예정 수업·생산 합산</span>
      </div>
    </div>

    {!!(purchaseLines.length || unavailable.length) && <div className="between wrap no-print">
      <p className="small muted">선택 기간의 예정 수업과 생산에 안전재고를 더하고 보유량 및 입고 예정량을 뺐어요. {prices ? '구매처별 배송비와 무료배송 조건을 반영한 예상 결제액이며 실제 주문은 진행되지 않아요.' : '실제 주문은 진행되지 않아요.'}</p>
      <div className="row">
        <button className="btn primary" onClick={copy}><ClipboardCopy size={16} />목록 복사</button>
        <button className="icon-btn desktop-print" onClick={() => window.print()} aria-label="장보기 인쇄"><Printer size={18} /></button>
      </div>
    </div>}

    {!(purchaseLines.length || unavailable.length) && (
      <p className="small muted">선택 기간의 예정 수업과 생산에 안전재고를 더하고 보유량 및 입고 예정량을 뺐어요.</p>
    )}

    {unavailable.length > 0 && <section className="card stack" aria-label="품절 또는 구매 불가 재료">
      <div className="between wrap">
        <h2 className="row" style={{ color: 'var(--clay)' }}><AlertTriangle size={19} />구매 불가 재료 {unavailable.length}종</h2>
        {prices && <button className="btn small no-print" onClick={() => go('catalog')}>구매처·가격에서 확인<ArrowRight size={15} /></button>}
      </div>
      <DataList
        plain
        ariaLabel="구매 불가 재료 목록"
        items={unavailable}
        rowKey={u => u.ingredientId}
        rowClassName={() => 'dl-tone-danger'}
        columns={[
          {
            key: 'name',
            label: '재료',
            width: 'minmax(0, 1.2fr)',
            mobileRole: 'primary',
            render: u => <span className="dl-title">{ingredientName(w, u.ingredientId)}</span>,
          },
          {
            key: 'reason',
            label: '사유',
            width: 'minmax(0, 2fr)',
            mobileRole: 'secondary',
            render: u => <span className="dl-sub">{u.reason}</span>,
          },
          {
            key: 'shortage',
            label: '부족량',
            width: '100px',
            align: 'right',
            mobileRole: 'right',
            render: u => {
              const need = needByIngredient.get(u.ingredientId)
              return <span className="dl-danger-text">{need ? grams(need.shortage) + ' 부족' : '–'}</span>
            },
          },
        ]}
      />
    </section>}

    {!purchaseLines.length && !unavailable.length && <p className="card row"><CheckCircle2 />추가로 구매할 재료가 없어요.</p>}

    <div className="stack">
      {groups.map(group => <section className="stack shopping-group" key={group.name}>
        <div className="ledger-head">
          <h2 className="row store"><Store size={17} />{group.name}<span className="small muted">({group.items.length}종)</span></h2>
          {prices && group.total && <div className="row wrap">
            <span className={'pill ' + (group.total.shippingFee === 0 ? '' : 'warn')}>
              <Truck size={13} />{group.total.shippingFee === 0 ? '무료배송' : `배송비 ${won(group.total.shippingFee)}`}
            </span>
            <strong className="tabular">{won(group.total.amount)}</strong>
          </div>}
        </div>
        {prices && group.total && (
          <p className="small muted tabular" style={{ marginTop: '-6px' }}>
            상품 소계 {won(group.total.subtotal)} · {group.total.reason}
          </p>
        )}
        <DataList
          plain
          ariaLabel={`${group.name} 장보기 품목`}
          items={group.items}
          columns={shoppingColumns}
          rowKey={r => r.key}
          onRowClick={r => setDetail(r)}
          footer={
            <>
              <span>{group.name} 소계 ({group.items.length}종)</span>
              <span className="tabular">
                {prices && group.total
                  ? won(group.total.amount)
                  : `${group.items.reduce((s, r) => s + r.line.packs, 0)}팩`}
              </span>
            </>
          }
        />
      </section>)}
    </div>

    <PurchaseQueue {...props} />

    <div className="row wrap no-print">
      <button className="btn" onClick={() => go('stock')}>재고 관리에서 입고하기<ArrowRight size={17} /></button>
      {prices && <button className="btn" onClick={() => go('catalog')}>구매처·가격 관리</button>}
      <button className="btn" onClick={() => go('prep')}>준비표 확인</button>
    </div>

    {detail && <Modal title={detail.ingName} onClose={() => setDetail(undefined)}>
      <div className="stack">
        <div className="between wrap">
          <span className="pill demo">{detail.categoryLabel}</span>
          <span className="small muted">{supplierName(detail.line.supplier)}</span>
        </div>
        {detail.line.name && detail.line.name !== detail.ingName && (
          <p className="small muted">선택 상품: {detail.line.name}</p>
        )}
        <div className="mg-data">
          <div><span>부족량</span><b className="mg-low">{grams(detail.shortage)}</b></div>
          <div><span>구매 단위</span><b>{grams(detail.line.packGrams)} × {detail.line.packs}팩</b></div>
          {prices && <div><span>예상 금액</span><b>{won(detail.subtotal)}</b></div>}
        </div>
        <ul className="mg-list">
          {detail.required !== undefined && <li><span>기간 필요량</span><b>{grams(detail.required)}</b></li>}
          <li><span>안전재고</span><b>{grams(detail.safety)}</b></li>
          <li><span>현재 보유량</span><b>{grams(detail.stock)}</b></li>
          <li><span>입고 예정량</span><b>{grams(detail.incoming)}</b></li>
          {detail.line.leadDays && detail.line.leadDays > 0 && <li><span>배송 소요일</span><b>약 {detail.line.leadDays}일</b></li>}
        </ul>
        {detail.line.reason && <p className="notice small">{detail.line.reason}</p>}
      </div>
    </Modal>}

    {manual && <Modal title="장보기 목록" onClose={() => show(false)}><div className="stack">
      <p>아래 내용을 길게 눌러 복사하세요.</p><textarea rows={10} readOnly value={text} onFocus={e => e.target.select()} />
    </div></Modal>}
  </>
}

const rawFmt = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 })
const rawGrams = (value: number) => rawFmt.format(value) + 'g'

function Parts({ parts, rawParts, w }: { parts: Part[]; rawParts?: Part[] | null; w: Workshop }) {
  return <div className="weights">{parts.map(p => {
    const raw = rawParts?.find(r => r.ingredientId === p.ingredientId)?.grams
    const diff = raw !== undefined && Math.abs(raw - p.grams) > 0.0001
    return <div className="between" key={p.ingredientId}>
      <span>{ingredientName(w, p.ingredientId)}</span>
      <span className="weight-val"><b>{grams(p.grams)}</b>{diff && <small className="raw-sub">원재료 {rawGrams(raw)}</small>}</span>
    </div>
  })}</div>
}

interface SheetEntry {
  sheet: Sheet
  kind: 'booking' | 'batch' | 'run'
  booking?: Booking
  batch?: Batch
  run?: ProductionRun
  title: string
  dateText: string
  sortDate: string
  menuSummary: string
  status: Status
  note: string
}

function formatRunDateRange(run: ProductionRun) {
  if (run.startDate === run.endDate) return shortDate(run.startDate)
  return `${run.startDate.slice(5).replace('-', '.')} – ${run.endDate.slice(5).replace('-', '.')}`
}

function buildRunSummary(w: Workshop, run: ProductionRun) {
  const products = w.products ?? []
  return run.items.map(item => {
    const pr = products.find(x => x.id === item.productId)
    const rec = w.recipes.find(r => r.id === item.recipeId && r.version === item.version)
    const label = pr?.name ?? rec?.name ?? item.productId
    return `${label} ${item.scale}배 (${item.expectedQuantity}개)`
  }).join(', ')
}

function SheetDetailContent({ entry, w, prices }: { entry: SheetEntry; w: Workshop; prices: boolean }) {
  const { sheet: s, booking, batch, run } = entry
  return <div className="stack">
    <div className="between wrap">
      <span className="muted small tabular">{entry.dateText}{booking ? ` · ${booking.staff}` : ''}</span>
      <span className={'pill ' + (entry.status === 'cancelled' ? 'demo' : '')}>
        {booking ? '수업' : '생산'} {statusText[entry.status]}
      </span>
    </div>
    {!!s.warnings.length && <p className="warning">식이 주의 · {s.warnings.join(', ')} 포함</p>}
    {entry.note && <p className="notice">{entry.note}</p>}
    <p className="small">{entry.menuSummary}</p>
    <Parts parts={s.parts} rawParts={s.rawParts} w={w} />
    {s.byMenu && (booking || batch) && (booking ?? batch)!.menus.map((m, index) => {
      const recipe = recipeFor(w, m)
      return <details key={`${m.recipeId}-${index}`}>
        <summary className="between">{recipe?.name ?? m.recipeId} · {m.scale}배{batch ? ' × ' + batch.quantity + '개 총량' : ''}<ChevronDown size={18} /></summary>
        <Parts parts={s.byMenu![index]} rawParts={s.rawByMenu?.[index]} w={w} />
        {recipe?.method && <p className="muted small">{recipe.method}</p>}
      </details>
    })}
    {s.byMenu && run && run.items.map((item, index) => {
      const recipe = w.recipes.find(r => r.id === item.recipeId && r.version === item.version)
      const partList = s.byMenu?.[index]
      if (!partList) return null
      return <details key={`${item.productId}-${index}`}>
        <summary className="between">{recipe?.name ?? item.recipeId} · {item.scale}배 ({item.expectedQuantity}개)<ChevronDown size={18} /></summary>
        <Parts parts={partList} rawParts={s.rawByMenu?.[index]} w={w} />
        {recipe?.method && <p className="muted small">{recipe.method}</p>}
      </details>
    })}
    {prices && <div className="between"><span className="muted">재료비</span><b className="tabular">{won(s.cost)}</b></div>}
  </div>
}

interface PrepNeedRow {
  ingredientId: string
  name: string
  loss: number
  clsNet: number
  prodNet: number
  totalNet: number
  clsRaw: number
  prodRaw: number
  totalRaw: number
  diff: boolean
  clsDiff: boolean
  prodDiff: boolean
  category: ReturnType<typeof categoryOf>
}

function Prep({ state: { workshop: w, plan }, go, session }: Props) {
  const [view, choose] = useState<'all' | 'bookings' | 'batches'>('all')
  const [selectedSheetId, setSelectedSheetId] = useState<string>()
  const prices = session.role !== 'staff'
  const runs = w.productionRuns ?? []

  const bookingSheets = useMemo((): SheetEntry[] => {
    const out: SheetEntry[] = []
    for (const s of plan.sheets) {
      const booking = w.bookings.find(b => b.id === s.id)
      if (!booking) continue
      const dog = w.dogs.find(d => d.id === booking.dogId)
      out.push({
        sheet: s,
        kind: 'booking',
        booking,
        title: dog ? `${dog.name} · ${dog.owner}님` : booking.dogId,
        dateText: `${shortDate(booking.date)} ${booking.time}`,
        sortDate: `${booking.date} ${booking.time}`,
        menuSummary: menuText(w, booking.menus),
        status: booking.status,
        note: booking.note,
      })
    }
    return out.sort((a, b) => a.sortDate.localeCompare(b.sortDate))
  }, [plan.sheets, w])

  const productionSheets = useMemo((): SheetEntry[] => {
    const out: SheetEntry[] = []
    for (const s of plan.sheets) {
      const run = runs.find(r => r.id === s.id)
      if (run) {
        out.push({
          sheet: s,
          kind: 'run',
          run,
          title: run.name,
          dateText: formatRunDateRange(run),
          sortDate: run.startDate,
          menuSummary: buildRunSummary(w, run),
          status: run.status,
          note: run.note,
        })
        continue
      }
      const batch = w.batches.find(b => b.id === s.id)
      if (batch) {
        out.push({
          sheet: s,
          kind: 'batch',
          batch,
          title: `${batch.name} · ${batch.quantity}개`,
          dateText: shortDate(batch.date),
          sortDate: batch.date,
          menuSummary: `${menuText(w, batch.menus)} × ${batch.quantity}개`,
          status: batch.status,
          note: '',
        })
      }
    }
    return out.sort((a, b) => a.sortDate.localeCompare(b.sortDate))
  }, [plan.sheets, w, runs])

  const activeEntries = view === 'bookings' ? bookingSheets : productionSheets
  const selectedEntry = selectedSheetId
    ? [...bookingSheets, ...productionSheets].find(e => e.sheet.id === selectedSheetId)
    : undefined

  const needs = plan.needs.filter(n => n.required > 0)
  const plannedBookings = new Set(w.bookings.filter(b => b.status === 'planned').map(b => b.id))
  const plannedProductions = new Set([
    ...w.batches.filter(b => b.status === 'planned').map(b => b.id),
    ...runs.filter(r => r.status === 'planned').map(r => r.id),
  ])
  const netClass = new Map<string, number>()
  const netProd = new Map<string, number>()
  for (const s of plan.sheets) {
    const target = plannedBookings.has(s.id) ? netClass : plannedProductions.has(s.id) ? netProd : null
    if (!target) continue
    for (const p of s.parts) target.set(p.ingredientId, (target.get(p.ingredientId) ?? 0) + p.grams)
  }

  const prepRows: PrepNeedRow[] = needs.map(n => {
    const ing = ingredient(w, n.ingredientId)
    const clsNet = netClass.get(n.ingredientId) ?? 0
    const prodNet = netProd.get(n.ingredientId) ?? 0
    const totalNet = clsNet + prodNet
    const diff = Math.abs(n.required - totalNet) > 0.0001
    const clsDiff = Math.abs(n.classes - clsNet) > 0.0001
    const prodDiff = Math.abs(n.production - prodNet) > 0.0001
    return {
      ingredientId: n.ingredientId,
      name: ing?.name ?? n.ingredientId,
      loss: ing?.loss ?? 0,
      clsNet,
      prodNet,
      totalNet,
      clsRaw: n.classes,
      prodRaw: n.production,
      totalRaw: n.required,
      diff,
      clsDiff,
      prodDiff,
      category: categoryOf(ing),
    }
  })

  const prepGroups = useMemo(
    () => groupByCategory(prepRows, r => ({ category: r.category })).map(g => ({
      key: g.category,
      label: g.label,
      items: g.items,
    })),
    [prepRows],
  )

  const anyDiff = prepRows.some(r => r.diff)

  const prepNeedColumns: ListColumn<PrepNeedRow>[] = useMemo(() => [
    {
      key: 'name',
      label: '재료',
      width: 'minmax(0, 1.5fr)',
      mobileRole: 'primary',
      sortValue: r => r.name,
      render: r => (
        <span className="req-cell">
          <b className="dl-title">{r.name}</b>
          {r.diff && r.loss > 0 && <small className="raw-sub">손실률 {Number((r.loss * 100).toFixed(2))}%</small>}
        </span>
      ),
    },
    {
      key: 'cls',
      label: '수업',
      width: '108px',
      align: 'right',
      mobileRole: 'secondary',
      sortValue: r => r.clsNet,
      render: r => (
        <span className="req-cell">
          <span>{r.clsNet ? grams(r.clsNet) : '–'}</span>
          {r.clsDiff && <small className="raw-sub">원 {rawGrams(r.clsRaw)}</small>}
        </span>
      ),
    },
    {
      key: 'prod',
      label: '생산',
      width: '108px',
      align: 'right',
      mobileRole: 'meta',
      sortValue: r => r.prodNet,
      render: r => (
        <span className="req-cell">
          <span>{r.prodNet ? grams(r.prodNet) : '–'}</span>
          {r.prodDiff && <small className="raw-sub">원 {rawGrams(r.prodRaw)}</small>}
        </span>
      ),
    },
    {
      key: 'total',
      label: '합계',
      width: '116px',
      align: 'right',
      mobileRole: 'right',
      sortValue: r => r.totalNet,
      render: r => (
        <span className="req-cell">
          <b className="dl-accent-text">{grams(r.totalNet)}</b>
          {r.diff && <small className="raw-sub">원재료 {rawGrams(r.totalRaw)}</small>}
        </span>
      ),
    },
  ], [])

  const sheetColumns: ListColumn<SheetEntry>[] = useMemo(() => {
    const cols: ListColumn<SheetEntry>[] = [
      {
        key: 'date',
        label: view === 'bookings' ? '일시' : '기간·날짜',
        width: '138px',
        mobileRole: 'secondary',
        sortValue: e => e.sortDate,
        render: e => <span className="dl-sub">{e.dateText}</span>,
      },
      {
        key: 'title',
        label: view === 'bookings' ? '고객·강아지' : '생산 항목',
        width: 'minmax(0, 1.3fr)',
        mobileRole: 'primary',
        sortValue: e => e.title,
        render: e => (
          <span className="dl-title">
            {e.title}
            {e.sheet.warnings.length > 0 && <span className="dl-danger-text"> · 주의</span>}
          </span>
        ),
      },
      {
        key: 'menu',
        label: '메뉴·구성',
        width: 'minmax(0, 1.7fr)',
        mobileRole: 'meta',
        render: e => <span className="dl-sub">{e.menuSummary}</span>,
      },
      {
        key: 'parts',
        label: '재료',
        width: '72px',
        align: 'right',
        mobileRole: 'right',
        sortValue: e => e.sheet.parts.length,
        render: e => <b>{e.sheet.parts.length}종</b>,
      },
      {
        key: 'status',
        label: '상태',
        width: '84px',
        align: 'center',
        mobileRole: 'rightSub',
        sortValue: e => e.status,
        render: e => (
          <span className={'dl-status ' + (e.status === 'cancelled' ? 'muted' : e.status === 'completed' ? '' : 'warn')}>
            {statusText[e.status]}
          </span>
        ),
      },
    ]
    if (prices) {
      cols.push({
        key: 'cost',
        label: '재료비',
        width: '96px',
        align: 'right',
        mobileRole: 'hide',
        sortValue: e => e.sheet.cost,
        render: e => <b>{won(e.sheet.cost)}</b>,
      })
    }
    return cols
  }, [view, prices])

  return <>
    <div className="between wrap">
      <div className="segments prep-tabs">
        <button className={view === 'all' ? 'selected' : ''} onClick={() => choose('all')}>통합 재료</button>
        <button className={view === 'bookings' ? 'selected' : ''} onClick={() => choose('bookings')}>고객별 계량 ({bookingSheets.length})</button>
        <button className={view === 'batches' ? 'selected' : ''} onClick={() => choose('batches')}>생산별 계량 ({productionSheets.length})</button>
      </div>
      <button className="icon-btn no-print desktop-print" aria-label="준비표 인쇄" onClick={() => window.print()}><Printer size={18} /></button>
    </div>

    {view === 'all' ? <>
      <div className="ledger-head">
        <h2>준비 재료 {needs.length}종</h2>
        {prices && <b className="tabular">예상 재료비 {won(plan.cost)}</b>}
      </div>
      <p className="muted small">
        기간 내 예정된 수업과 판매용 생산을 합산했어요. 완료한 일정은 개별 계량표에서 볼 수 있어요.
        {anyDiff ? ' 손질 손실률이 있는 재료는 순중량 아래에 원재료량을 함께 표시해요.' : ''}
      </p>
      <DataList
        ariaLabel="통합 준비 재료"
        columns={prepNeedColumns}
        groups={prepGroups}
        rowKey={r => r.ingredientId}
        empty="준비할 일정이 없어요."
        footer={
          <>
            <span>합계 ({prepRows.length}종)</span>
            <span className="tabular">
              {grams(prepRows.reduce((s, r) => s + r.totalNet, 0))}
              {prices ? ` · ${won(plan.cost)}` : ''}
            </span>
          </>
        }
        renderMobile={r => (
          <div className="dl-mobile">
            <div className="dl-m-left">
              <div className="dl-m-primary">
                {r.name}
                {r.diff && r.loss > 0 && <span className="dl-sub"> · 손실 {Number((r.loss * 100).toFixed(1))}%</span>}
              </div>
              <div className="dl-m-secondary">
                <span>수업 {r.clsNet ? grams(r.clsNet) : '–'}</span>
                <span className="dl-m-sep">·</span>
                <span>생산 {r.prodNet ? grams(r.prodNet) : '–'}</span>
              </div>
            </div>
            <div className="dl-m-right">
              <div className="dl-m-right-main dl-accent-text">{grams(r.totalNet)}</div>
              {r.diff && <div className="dl-m-right-sub">원 {rawGrams(r.totalRaw)}</div>}
            </div>
          </div>
        )}
      />
      <div className="row wrap no-print">
        <button className="btn primary" onClick={() => go('shopping')}><ShoppingBasket size={18} />장보기 목록 보기</button>
        <button className="btn" onClick={() => go('bookings')}>예약 관리</button>
      </div>
    </> : <>
      <DataList
        ariaLabel={view === 'bookings' ? '고객별 계량 목록' : '생산별 계량 목록'}
        columns={sheetColumns}
        items={activeEntries}
        rowKey={e => e.sheet.id}
        rowClassName={e => e.sheet.warnings.length > 0 ? 'dl-tone-danger' : undefined}
        onRowClick={e => setSelectedSheetId(e.sheet.id)}
        empty="해당 기간의 계량표가 없어요."
      />
      {/* 인쇄 시에는 모든 계량표를 펼쳐서 출력 */}
      <div className="print-only-sheets">
        {activeEntries.map(entry => (
          <section key={entry.sheet.id} className="card stack">
            <h3>{entry.title}</h3>
            <SheetDetailContent entry={entry} w={w} prices={prices} />
          </section>
        ))}
      </div>
    </>}

    {selectedEntry && <Modal title={selectedEntry.title} onClose={() => setSelectedSheetId(undefined)}>
      <SheetDetailContent entry={selectedEntry} w={w} prices={prices} />
    </Modal>}
  </>
}
