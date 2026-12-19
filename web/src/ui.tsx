import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react'
import type { Props } from './types'
import './list.css'

const number = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 6 })
export const grams = (value: number) => number.format(value) + 'g'
export const won = (value: number) => Math.round(value).toLocaleString('ko-KR') + '원'
export const dayNames = ['일', '월', '화', '수', '목', '금', '토']
const asDate = (day:string) => new Date(day + 'T12:00:00Z')
export const shortDate = (day:string) => {
  const date = asDate(day)
  return `${date.getUTCMonth()+1}월 ${date.getUTCDate()}일 (${dayNames[date.getUTCDay()]})`
}
export const add = (day:string, days:number) => {
  const date = asDate(day)
  date.setUTCDate(date.getUTCDate()+days)
  return date.toISOString().slice(0,10)
}
export const weekStart = (day:string) => add(day,-((asDate(day).getUTCDay()+6)%7))
export const monthStart = (day:string, shift=0) => {
  const date = asDate(day)
  date.setUTCMonth(date.getUTCMonth()+shift,1)
  return date.toISOString().slice(0,10)
}

export function Modal({title, onClose, wide, children}: { title:string; onClose:()=>void; wide?:boolean; children:ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    const scrollY = window.scrollY
    const root = document.documentElement
    const body = document.body
    const prev = {
      rootOverflow: root.style.overflow,
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
    }
    root.style.overflow = 'hidden'
    body.style.overflow = 'hidden'
    body.style.position = 'fixed'
    body.style.top = `-${scrollY}px`
    body.style.left = '0'
    body.style.right = '0'
    return () => {
      dialog.close()
      root.style.overflow = prev.rootOverflow
      body.style.overflow = prev.overflow
      body.style.position = prev.position
      body.style.top = prev.top
      body.style.left = prev.left
      body.style.right = prev.right
      window.scrollTo(0, scrollY)
    }
  }, [])
  return <dialog className={wide?'wide':undefined} aria-label={title} ref={ref} onCancel={e => { e.preventDefault(); onClose() }} onClick={e=>{if(e.target===e.currentTarget) onClose()}}>
    <div className="modal-body">
      <div className="between modal-head"><h2>{title}</h2><button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}><X/></button></div>
      {children}
    </div>
  </dialog>
}

type PeriodProps = Pick<Props,'from'|'to'|'setRange'> & {today:string; single?:boolean}
export function Period({from,to,setRange,today,single}: PeriodProps) {
  const [custom, setCustom] = useState(false)
  const day = from===to
  const week = weekStart(from)===from && to===add(from,6)
  const month = monthStart(from)===from && to===add(monthStart(from,1),-1)
  const shift = (n:number) => {
    if(month && !single) setRange(monthStart(from,n),add(monthStart(from,n+1),-1))
    else {
      const offset = (single ? 1 : Math.round((+asDate(to)-+asDate(from))/86400000)+1)*n
      setRange(add(from,offset),add(single ? from : to,offset))
    }
  }
  return <div className="period">
    <div className="row">
      <button className="icon-btn" aria-label="이전 기간" onClick={()=>shift(-1)}><ChevronLeft/></button>
      <button className="date-btn row" onClick={()=>setCustom(true)}>
        <CalendarDays size={18}/>{single||day?shortDate(from):month?`${from.slice(0,4)}년 ${Number(from.slice(5,7))}월`:`${from.slice(5).replace('-','.')} – ${to.slice(5).replace('-','.')}`}
      </button>
      <button className="icon-btn" aria-label="다음 기간" onClick={()=>shift(1)}><ChevronRight/></button>
    </div>
    <div className="segments">
      <button className={day&&from===today?'selected':''} onClick={()=>setRange(today)}>오늘</button>
      <button className={day&&from===add(today,1)?'selected':''} onClick={()=>setRange(add(today,1))}>내일</button>
      {!single && <>
        <button className={week?'selected':''} onClick={()=>setRange(weekStart(today),add(weekStart(today),6))}>이번 주</button>
        <button className={month?'selected':''} onClick={()=>setRange(monthStart(today),add(monthStart(today,1),-1))}>이번 달</button>
      </>}
    </div>
    {custom && <Modal title={single?'날짜 선택':'조회 기간'} onClose={()=>setCustom(false)}>
      <form className="stack" onSubmit={e=>{
        e.preventDefault()
        const form=new FormData(e.currentTarget)
        setRange(String(form.get('from')), single?undefined:String(form.get('to')))
        setCustom(false)
      }}>
        <label className="field">{single?'날짜':'시작일'}<input type="date" required name="from" defaultValue={from} onChange={e=>{
          const end=e.currentTarget.form?.elements.namedItem('to') as HTMLInputElement|null
          if(end) {end.min = e.target.value; if(end.value<end.min) end.value=end.min}
        }}/></label>
        {!single&&<label className="field">종료일<input type="date" required name="to" defaultValue={to} min={from}/></label>}
        <button className="btn primary">조회하기</button>
      </form>
    </Modal>}
  </div>
}

export interface ListColumn<T> {
  key: string
  label: string
  align?: 'left' | 'right' | 'center'
  width?: string
  sortValue?: (item: T) => string | number
  render: (item: T) => ReactNode
  mobileRole?: 'primary' | 'secondary' | 'right' | 'rightSub' | 'meta' | 'hide'
}

export interface ListGroup<T> {
  key: string
  label: string
  count?: number
  right?: ReactNode
  items: T[]
}

export interface DataListProps<T> {
  columns: ListColumn<T>[]
  items?: T[]
  groups?: ListGroup<T>[]
  rowKey: (item: T) => string
  onRowClick?: (item: T) => void
  rowClassName?: (item: T) => string | undefined
  rowAriaLabel?: (item: T) => string
  renderMobile?: (item: T) => ReactNode
  defaultSort?: { key: string; dir: 'asc' | 'desc' }
  empty?: ReactNode
  footer?: ReactNode
  ariaLabel?: string
  plain?: boolean
  hideChevron?: boolean
}

function compareSortValues(a: string | number, b: string | number): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b), 'ko')
}

export function DataList<T>({
  columns,
  items,
  groups,
  rowKey,
  onRowClick,
  rowClassName,
  rowAriaLabel,
  renderMobile,
  defaultSort,
  empty,
  footer,
  ariaLabel,
  plain,
  hideChevron,
}: DataListProps<T>) {
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(defaultSort ?? null)

  const gridTemplateColumns = useMemo(
    () => columns.map((c) => c.width ?? 'minmax(0, 1fr)').join(' '),
    [columns],
  )

  const activeSortCol = useMemo(
    () => (sort ? columns.find((c) => c.key === sort.key && c.sortValue) : undefined),
    [columns, sort],
  )

  const sortItems = (list: T[]): T[] => {
    if (!activeSortCol?.sortValue || !sort) return list
    const fn = activeSortCol.sortValue
    const mult = sort.dir === 'asc' ? 1 : -1
    return [...list].sort((a, b) => compareSortValues(fn(a), fn(b)) * mult)
  }

  const normalizedGroups: ListGroup<T>[] = useMemo(() => {
    if (groups) {
      return groups
        .filter((g) => g.items.length > 0)
        .map((g) => ({ ...g, items: sortItems(g.items) }))
    }
    const list = items ?? []
    if (!list.length) return []
    return [{ key: '__all__', label: '', items: sortItems(list) }]
  }, [groups, items, activeSortCol, sort])

  const totalCount = normalizedGroups.reduce((sum, g) => sum + g.items.length, 0)

  const primaryCol = columns.find((c) => c.mobileRole === 'primary') ?? columns[0]
  const secondaryCols = columns.filter((c) => c.mobileRole === 'secondary' || c.mobileRole === 'meta')
  const rightCol = columns.find((c) => c.mobileRole === 'right')
  const rightSubCol = columns.find((c) => c.mobileRole === 'rightSub')

  function toggleSort(key: string) {
    setSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: 'asc' }
      if (prev.dir === 'asc') return { key, dir: 'desc' }
      return null
    })
  }

  function renderMobileContent(item: T) {
    if (renderMobile) return renderMobile(item)
    const secParts = secondaryCols
      .map((c) => ({ key: c.key, node: c.render(item) }))
      .filter((p) => p.node !== null && p.node !== undefined && p.node !== '')
    const rightNode = rightCol?.render(item)
    const rightSubNode = rightSubCol?.render(item)
    return (
      <div className="dl-mobile">
        <div className="dl-m-left">
          <div className="dl-m-primary">{primaryCol?.render(item)}</div>
          {secParts.length > 0 && (
            <div className="dl-m-secondary">
              {secParts.map((part, idx) => (
                <Fragment key={part.key}>
                  {idx > 0 && <span className="dl-m-sep" aria-hidden="true">·</span>}
                  <span>{part.node}</span>
                </Fragment>
              ))}
            </div>
          )}
        </div>
        {(rightNode !== undefined || rightSubNode !== undefined) && (
          <div className="dl-m-right">
            {rightNode !== undefined && <div className="dl-m-right-main">{rightNode}</div>}
            {rightSubNode !== undefined && rightSubNode !== null && rightSubNode !== '' && (
              <div className="dl-m-right-sub">{rightSubNode}</div>
            )}
          </div>
        )}
        {onRowClick && !hideChevron && <ChevronRight className="dl-m-chevron" aria-hidden="true" />}
      </div>
    )
  }

  if (totalCount === 0) {
    return (
      <div className={`dl${plain ? ' dl-plain' : ''}`} aria-label={ariaLabel}>
        <div className="dl-empty">{empty ?? '표시할 항목이 없어요.'}</div>
      </div>
    )
  }

  return (
    <div className={`dl${plain ? ' dl-plain' : ''}`} role="table" aria-label={ariaLabel}>
      <div className="dl-head" role="row" style={{ gridTemplateColumns }}>
        {columns.map((col) => {
          const isSorted = sort?.key === col.key
          const alignClass =
            col.align === 'right' ? ' align-right' : col.align === 'center' ? ' align-center' : ''
          return (
            <div
              key={col.key}
              role="columnheader"
              aria-sort={
                isSorted ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined
              }
              className={`dl-head-cell${alignClass}`}
            >
              {col.sortValue ? (
                <button
                  type="button"
                  className={`dl-sort-btn${isSorted ? ' active' : ''}`}
                  onClick={() => toggleSort(col.key)}
                >
                  <span>{col.label}</span>
                  {isSorted ? (
                    sort.dir === 'asc' ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />
                  ) : (
                    <ArrowUpDown aria-hidden="true" />
                  )}
                </button>
              ) : (
                <span>{col.label}</span>
              )}
            </div>
          )
        })}
      </div>

      {normalizedGroups.map((group) => (
        <Fragment key={group.key}>
          {group.label && (
            <div className="dl-group-head" role="row">
              <span className="dl-group-title" role="cell">
                <span>{group.label}</span>
                <span className="dl-group-count">{group.count ?? group.items.length}</span>
              </span>
              {group.right && <span className="dl-group-right">{group.right}</span>}
            </div>
          )}
          {group.items.map((item) => {
            const key = rowKey(item)
            const extra = rowClassName?.(item)
            const cls = `dl-row${onRowClick ? ' dl-clickable' : ''}${extra ? ' ' + extra : ''}`
            const cells = (
              <>
                {columns.map((col) => {
                  const alignClass =
                    col.align === 'right'
                      ? ' align-right'
                      : col.align === 'center'
                        ? ' align-center'
                        : ''
                  return (
                    <div key={col.key} className={`dl-cell${alignClass}`} role="cell">
                      {col.render(item)}
                    </div>
                  )
                })}
                {renderMobileContent(item)}
              </>
            )
            if (onRowClick) {
              return (
                <button
                  key={key}
                  type="button"
                  className={cls}
                  style={{ gridTemplateColumns }}
                  aria-label={rowAriaLabel?.(item)}
                  onClick={() => onRowClick(item)}
                >
                  {cells}
                </button>
              )
            }
            return (
              <div key={key} className={cls} role="row" style={{ gridTemplateColumns }}>
                {cells}
              </div>
            )
          })}
        </Fragment>
      ))}
      {footer && <div className="dl-foot" role="row">{footer}</div>}
    </div>
  )
}
