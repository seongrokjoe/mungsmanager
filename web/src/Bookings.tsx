import { useState, type FormEvent } from 'react'
import {
  ArrowRight, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert,
  CookingPot, NotebookPen, PencilLine, Plus, ShoppingBasket, Trash2,
} from 'lucide-react'
import type { Booking, DayNote, Menu, ProductionRun, Props, Workshop } from './types'
import { Modal, Period, add, dayNames, grams, monthStart, shortDate, weekStart, won } from './ui'
import { AlertsPanel } from './AlertsPanel'
import { InstallBanner } from './Install'
import { classifyDogConflicts, classifySheetWarnings } from './dogProfileMath'
import { MAX_CLASS_PRICE, validateClassPrice } from './settlementMath'
import type { TasksState } from './tasksTypes'
import './calendar.css'

const sorted = (w: Workshop, from: string, to: string) =>
  w.bookings.filter((b) => b.date >= from && b.date <= to).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
export const recipeFor = (w: Workshop, m: Menu) => w.recipes.find((r) => r.id === m.recipeId && r.version === m.version)!
export const menuText = (w: Workshop, menus: Menu[]) => menus.map((m) => recipeFor(w, m).name + ' ' + m.scale + '배').join(' · ')
export const statusText = { planned: '예정', completed: '완료', cancelled: '취소' }
type ScheduleProps = Props & { addBooking: () => void }

function runsOnDay(w: Workshop, day: string, includeCancelled = false): ProductionRun[] {
  return (w.productionRuns ?? []).filter(
    (r) => r.startDate <= day && r.endDate >= day && (includeCancelled || r.status !== 'cancelled'),
  )
}

function dayNotesOnDay(w: Workshop, day: string): DayNote[] {
  return (w.dayNotes ?? []).filter((n) => n.date === day)
}

function formatRunPeriod(r: ProductionRun): string {
  const s = r.startDate.slice(5).replace('-', '.')
  const e = r.endDate.slice(5).replace('-', '.')
  return r.startDate === r.endDate ? s : `${s}~${e}`
}

function formatNoteTime(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  return m ? `${m[2]}.${m[3]} ${m[4]}:${m[5]}` : iso
}

export function Dashboard(props: ScheduleProps) {
  const {
    state: { workshop: w, today, plan },
    go,
    addBooking,
  } = props
  const [detail, show] = useState<Booking>()
  const bookings = sorted(w, today, today).filter((b) => b.status !== 'cancelled')
  const todayRuns = runsOnDay(w, today)
  const batches = w.batches.filter((b) => b.date === today && b.status !== 'cancelled')
  const plannedProductionCount =
    todayRuns.filter((r) => r.status === 'planned').length + batches.filter((b) => b.status === 'planned').length
  const shortage = plan.needs.filter((n) => n.shortage > 0)
  const count = bookings.filter((b) => b.status === 'planned').length
  const warn = plan.sheets.filter((s) => s.warnings.length && bookings.some((b) => b.id === s.id && b.status === 'planned'))
  const visibleAlertCount = ((props.state as TasksState).alerts ?? []).filter((a) => a.kind !== 'expiry').length

  return (
    <div className="ledger-dashboard stack">
      <InstallBanner onOpen={() => go('install')} />

      {/* 요약 리드 + 준비표 이동 (상자 없이 괘선으로만 구분) */}
      <section className="ledger-lead">
        <div className="ledger-lead-copy">
          <p className="ledger-lead-kicker tabular">{shortDate(today)}</p>
          <h2 className="ledger-lead-title">
            {count ? (
              <>
                오늘은 <em className="tabular">{count}팀</em>의 수업이 예정되어 있어요
              </>
            ) : bookings.length ? (
              '오늘 예정된 수업을 모두 마쳤어요'
            ) : (
              '오늘은 예정된 수업이 없어요'
            )}
          </h2>
        </div>
        <button type="button" className="btn primary" onClick={() => go('prep')}>
          <CookingPot size={16} />
          준비표 보기
          <ArrowRight size={15} />
        </button>
      </section>

      {/* 요약 수치 띠 (세로 괘선 분할) */}
      <div className="ledger-figure-strip" role="region" aria-label="오늘 요약" style={{ gridTemplateColumns: `repeat(${plannedProductionCount > 0 ? 3 : 2}, minmax(0, 1fr))` }}>
        <button type="button" className="ledger-figure-cell" onClick={() => go('bookings')}>
          <span className="ledger-figure-label">수업 예정</span>
          <span className="ledger-figure-value tabular">
            <b>{count}</b>팀
          </span>
          <span className="ledger-figure-note">전체 {bookings.length}건 중</span>
        </button>
        {plannedProductionCount > 0 && (
          <button type="button" className="ledger-figure-cell" onClick={() => go('production')}>
            <span className="ledger-figure-label">생산 예정</span>
            <span className="ledger-figure-value tabular">
              <b>{plannedProductionCount}</b>건
            </span>
            <span className="ledger-figure-note">오늘 포함 일정</span>
          </button>
        )}
        <button
          type="button"
          className={'ledger-figure-cell' + (shortage.length > 0 ? ' is-alert' : '')}
          onClick={() => go('shopping')}
        >
          <span className="ledger-figure-label">구매 필요</span>
          <span className="ledger-figure-value tabular">
            <b>{shortage.length}</b>종
          </span>
          <span className="ledger-figure-note">{shortage.length > 0 ? '장보기 확인' : '재고 여유'}</span>
        </button>
      </div>

      {visibleAlertCount > 0 && <AlertsPanel state={props.state} go={go} openConsult={props.openConsult} compact />}

      {/* 신문 2단 본문 (세로 괘선 분할) */}
      <div className="ledger-broadsheet">
        <section className="ledger-col-left">
          <div className="ledger-sec-head">
            <h2>오늘의 일정</h2>
            <button type="button" className="text-btn" onClick={() => go('calendar')}>
              캘린더
              <ChevronRight size={15} />
            </button>
          </div>
          <div className="ledger-entry-list">
            {bookings.map((b) => (
              <div key={b.id} className="ledger-booking-item">
                <BookingRow {...props} booking={b} open={() => show(b)} compact={Boolean(props.openConsult)} />
                {props.openConsult && (
                  <button
                    type="button"
                    className="ledger-consult-inline"
                    aria-label={(w.dogs.find((d) => d.id === b.dogId)?.name ?? '') + ' 수업 진행 열기'}
                    onClick={() => props.openConsult?.(b.id)}
                  >
                    수업 진행
                  </button>
                )}
              </div>
            ))}
            {todayRuns.map((r) => (
              <button key={r.id} type="button" className="cal-run-row" onClick={() => go('production')}>
                <span className="ledger-slot is-prod">생산</span>
                <span className="ledger-row-body">
                  <strong>{r.name}</strong>
                  <small className="tabular">
                    {formatRunPeriod(r)} · {r.items.length}품목 · {statusText[r.status]}
                  </small>
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
            {batches.map((b) => (
              <button key={b.id} type="button" className="cal-run-row" onClick={() => go('production')}>
                <span className="ledger-slot is-prod">생산</span>
                <span className="ledger-row-body">
                  <strong>{b.name}</strong>
                  <small className="tabular">
                    {b.quantity}개 · {statusText[b.status]}
                  </small>
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
            {!bookings.length && !todayRuns.length && !batches.length && (
              <p className="empty">오늘 등록된 일정이 없어요.</p>
            )}
          </div>
          <div className="ledger-col-foot">
            <button type="button" className="btn block mobile-add" onClick={addBooking}>
              <Plus size={16} />
              예약 등록
            </button>
          </div>
        </section>

        <section className="ledger-col-right">
          <div className="ledger-sec-head">
            <h2>확인할 일</h2>
            <button type="button" className="text-btn" onClick={() => go('stock')}>
              재고 관리
              <ChevronRight size={15} />
            </button>
          </div>
          <div className="ledger-reminder-list">
            {warn.map((s) => {
              const b = bookings.find((x) => x.id === s.id)!
              const dog = w.dogs.find((d) => d.id === b.dogId)!
              const info = classifySheetWarnings(s.warnings)
              const label = info.allergies.length ? '알레르기 주의' : info.avoids.length ? '식이 주의' : '질환 메모 확인'
              const parts = [
                ...(info.allergies.length ? [`알레르기: ${info.allergies.join(', ')}`] : []),
                ...(info.avoids.length ? [`주의: ${info.avoids.join(', ')}`] : []),
                ...(info.hasMedical ? ['질환 메모 확인 필요'] : []),
              ]
              return (
                <button
                  key={b.id}
                  type="button"
                  className={'ledger-reminder' + (info.allergies.length ? ' is-danger' : ' is-warn')}
                  onClick={() => show(b)}
                >
                  <CircleAlert size={16} />
                  <span className="ledger-row-body">
                    <strong>
                      {dog.name} {label}
                    </strong>
                    <small className="tabular">
                      {parts.join(' · ')} · {b.time} 수업
                    </small>
                  </span>
                  <ChevronRight size={16} />
                </button>
              )
            })}
            {shortage.length > 0 && (
              <button type="button" className="ledger-reminder is-danger" onClick={() => go('shopping')}>
                <ShoppingBasket size={16} />
                <span className="ledger-row-body">
                  <strong>재료 {shortage.length}종 구매 필요</strong>
                  <small>{shortage.map((s) => w.ingredients.find((i) => i.id === s.ingredientId)?.name).join(', ')}</small>
                </span>
                <ChevronRight size={16} />
              </button>
            )}
            {!warn.length && !shortage.length && <p className="empty">오늘은 확인할 알림이 없어요.</p>}
          </div>
        </section>
      </div>

      {detail && <BookingDetails {...props} booking={detail} close={() => show(undefined)} />}
    </div>
  )
}

function Calendar({ state: { workshop: w, today }, from, setRange }: Props) {
  const first = monthStart(from)
  const start = weekStart(first)
  const last = weekStart(add(monthStart(from, 1), -1))
  const days = Array.from({ length: 42 }, (_, n) => add(start, n)).filter((day) => day <= add(last, 6))
  const dogById = new Map(w.dogs.map((d) => [d.id, d]))

  return (
    <section className="cal-ledger" aria-label="월간 캘린더">
      <div className="cal-head">
        <div className="cal-nav">
          <button type="button" className="icon-btn" aria-label="이전 달" onClick={() => setRange(monthStart(from, -1))}>
            <ChevronLeft size={18} />
          </button>
          <h2 className="cal-month-title tabular">
            {from.slice(0, 4)}년 {Number(from.slice(5, 7))}월
          </h2>
          <button type="button" className="icon-btn" aria-label="다음 달" onClick={() => setRange(monthStart(from, 1))}>
            <ChevronRight size={18} />
          </button>
        </div>
        <button type="button" className="btn small" onClick={() => setRange(today)}>
          오늘
        </button>
      </div>

      <div className="cal-grid-wrap">
        <div className="cal-weekdays" role="row">
          {[...dayNames.slice(1), dayNames[0]].map((name) => (
            <span key={name} className={name === '일' ? 'sun' : name === '토' ? 'sat' : ''}>
              {name}
            </span>
          ))}
        </div>

        <div className="cal-grid">
          {days.map((day) => {
            const dayBookings = w.bookings
              .filter((b) => b.date === day && b.status !== 'cancelled')
              .sort((a, b) => a.time.localeCompare(b.time))
            const dayRuns = runsOnDay(w, day)
            const dayBatches = w.batches.filter((b) => b.date === day && b.status !== 'cancelled')
            const notes = dayNotesOnDay(w, day)
            const prodItems = [
              ...dayRuns.map((r) => ({ id: r.id, name: r.name, completed: r.status === 'completed' })),
              ...dayBatches.map((b) => ({ id: b.id, name: b.name, completed: b.status === 'completed' })),
            ]
            const firstBooking = dayBookings[0]
            const firstDog = firstBooking ? dogById.get(firstBooking.dogId) : undefined
            const extraBookings = Math.max(0, dayBookings.length - 1)

            const cls = [
              'cal-cell',
              day === from ? 'selected' : '',
              day === today ? 'today' : '',
              day.slice(5, 7) !== from.slice(5, 7) ? 'faint' : '',
              prodItems.length > 0 ? 'has-prod' : '',
            ]
              .filter(Boolean)
              .join(' ')

            return (
              <button
                key={day}
                type="button"
                className={cls}
                aria-label={`${shortDate(day)} 수업 ${dayBookings.length}건 생산 ${prodItems.length}건 메모 ${notes.length}건`}
                aria-pressed={day === from}
                onClick={() => setRange(day)}
              >
                {/* 생산 기간 칸 위 주홍 줄 (모바일·PC 공통) */}
                {prodItems.length > 0 && (
                  <div className="cal-prod-bars">
                    {prodItems.map((p) => (
                      <span key={p.id} className={'cal-run-bar' + (p.completed ? ' completed' : '')}>
                        <span className="cal-run-name">{p.name}</span>
                      </span>
                    ))}
                  </div>
                )}

                <div className="cal-cell-top">
                  <span className="cal-day-num">{Number(day.slice(-2))}</span>
                </div>

                {/* PC: 시간 강아지(보호자) 줄바꿈 허용 · 말줄임 금지 */}
                <div className="cal-pc-entries">
                  {dayBookings.map((b) => {
                    const dog = dogById.get(b.dogId)
                    const dogName = dog?.name ?? b.dogId
                    const ownerName = dog?.owner ?? ''
                    return (
                      <span key={b.id} className={'cal-bk-item ' + b.status}>
                        <span className="cal-bk-time">{b.time}</span>{' '}
                        <strong>{dogName}</strong>
                        {ownerName ? `(${ownerName})` : ''}
                      </span>
                    )
                  })}
                  {notes.map((n) => (
                    <span key={n.id} className="cal-note-line">
                      {n.text}
                    </span>
                  ))}
                </div>

                {/* 휴대폰: 칸 안에 강아지 / 보호자 두 줄 (말줄임 금지), 2건 이상이면 외 N, 메모 표시 */}
                <div className="cal-m-entries">
                  {firstBooking && (
                    <div className={'cal-m-bk ' + firstBooking.status}>
                      <span className="cal-m-dog">{firstDog?.name ?? firstBooking.dogId}</span>
                      {firstDog?.owner && <span className="cal-m-owner">{firstDog.owner}</span>}
                      {extraBookings > 0 && <span className="cal-m-extra">외 {extraBookings}</span>}
                    </div>
                  )}
                  {notes.length > 0 && (
                    <span className="cal-m-note">{notes[0].text}</span>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      </div>

      <div className="cal-legend">
        {days.some((day) => runsOnDay(w, day).length > 0 || w.batches.some((b) => b.date === day && b.status !== 'cancelled')) && (
          <span className="cal-legend-item">
            <i className="cal-swatch prod" />
            생산 기간(주홍 줄)
          </span>
        )}
        <span className="cal-legend-item">
          <i className="cal-swatch note" />
          날짜 메모
        </span>
      </div>
    </section>
  )
}

function DayNotesSection({ state, from, mutate, busy }: Props) {
  const notes = dayNotesOnDay(state.workshop, from)
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<DayNote | null>(null)
  const [editText, setEditText] = useState('')

  async function addNote(e: FormEvent) {
    e.preventDefault()
    const trimmed = text.trim()
    if (!trimmed) return
    const ok = await mutate('/api/daynotes', { note: { id: '', date: from, text: trimmed } }, '날짜 메모를 저장했어요.')
    if (ok) setText('')
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault()
    if (!editing) return
    const trimmed = editText.trim()
    if (!trimmed) return
    const ok = await mutate(
      '/api/daynotes',
      { note: { id: editing.id, date: editing.date, text: trimmed } },
      '날짜 메모를 수정했어요.',
    )
    if (ok) {
      setEditing(null)
      setEditText('')
    }
  }

  async function removeNote(note: DayNote) {
    await mutate('/api/daynotes/' + encodeURIComponent(note.id) + '/delete', {}, '날짜 메모를 삭제했어요.')
  }

  return (
    <div className="cal-notes-section">
      <div className="cal-notes-head">
        <h3 className="cal-notes-title">
          날짜 메모
          <span className="small muted tabular">{notes.length} / 20</span>
        </h3>
      </div>

      {notes.length > 0 ? (
        <div className="cal-note-list">
          {notes.map((n) => (
            <div key={n.id} className="cal-note-item">
              {editing?.id === n.id ? (
                <form className="cal-note-form" style={{ width: '100%' }} onSubmit={saveEdit}>
                  <input
                    type="text"
                    required
                    maxLength={200}
                    aria-label="날짜 메모 수정"
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                  />
                  <button type="submit" className="btn small primary" disabled={busy}>
                    저장
                  </button>
                  <button type="button" className="btn small" onClick={() => setEditing(null)}>
                    취소
                  </button>
                </form>
              ) : (
                <>
                  <div className="cal-note-body">
                    <span className="cal-note-text">{n.text}</span>
                    <span className="cal-note-meta">
                      {n.actor} · {formatNoteTime(n.updatedAt)}
                    </span>
                  </div>
                  <div className="cal-note-actions">
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="메모 수정"
                      disabled={busy}
                      onClick={() => {
                        setEditing(n)
                        setEditText(n.text)
                      }}
                    >
                      <PencilLine size={16} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="메모 삭제"
                      disabled={busy}
                      onClick={() => void removeNote(n)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="small muted">이 날짜에 등록된 메모가 없어요. 휴무·발주 마감·특이 일정 등을 남겨 보세요.</p>
      )}

      {notes.length < 20 && (
        <form className="cal-note-form" onSubmit={addNote}>
          <input
            type="text"
            maxLength={200}
            placeholder="중요한 날짜 메모 입력 (최대 200자)"
            aria-label="새 날짜 메모 입력"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className="btn primary" disabled={busy || !text.trim()}>
            <Plus size={16} />
            메모 추가
          </button>
        </form>
      )}
    </div>
  )
}

export function Schedule(props: ScheduleProps) {
  const {
    state: { workshop: w, today },
    from,
    to,
    page,
    go,
    addBooking,
  } = props
  const [detail, show] = useState<Booking>()
  const calendar = page === 'calendar'
  const bookings = sorted(w, from, calendar ? from : to)
  const dayRuns = calendar ? runsOnDay(w, from, true) : []
  const batches = calendar ? w.batches.filter((b) => b.date === from) : []

  return (
    <div className="stack ledger-schedule">
      {calendar ? <Calendar {...props} /> : <Period {...props} today={today} />}
      <section className="ledger-day-detail">
        <div className="ledger-sec-head">
          <h2>{calendar ? shortDate(from) : '예약 목록'}</h2>
          <div className="row">
            <button type="button" onClick={addBooking} className="text-btn">
              <Plus size={15} />
              예약 등록
            </button>
          </div>
        </div>
        <div className="ledger-entry-list">
          {bookings.map((b) => (
            <div key={b.id} className="ledger-booking-item">
              <BookingRow
                {...props}
                booking={b}
                open={() => show(b)}
                showDate={!calendar && from !== to}
                compact={Boolean(props.openConsult)}
              />
              {props.openConsult && b.status !== 'cancelled' && (
                <button
                  type="button"
                  className="ledger-consult-inline"
                  aria-label={(w.dogs.find((d) => d.id === b.dogId)?.name ?? '') + ' 수업 진행 열기'}
                  onClick={() => props.openConsult?.(b.id)}
                >
                  수업 진행
                </button>
              )}
            </div>
          ))}
          {dayRuns.map((r) => (
            <button key={r.id} type="button" className="cal-run-row" onClick={() => go('production')}>
              <span className="ledger-slot is-prod">생산</span>
              <span className="ledger-row-body">
                <strong>{r.name}</strong>
                <small className="tabular">
                  {formatRunPeriod(r)} · {r.items.length}품목 · {statusText[r.status]}
                </small>
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
          {batches.map((b) => (
            <button key={b.id} type="button" className="cal-run-row" onClick={() => go('production')}>
              <span className="ledger-slot is-prod">생산</span>
              <span className="ledger-row-body">
                <strong>{b.name}</strong>
                <small className="tabular">
                  {b.quantity}개 · {statusText[b.status]}
                </small>
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
          {!bookings.length && !dayRuns.length && !batches.length && (
            <p className="empty">등록된 {calendar ? '일정' : '예약'}이 없어요.</p>
          )}
        </div>
        {calendar && <DayNotesSection {...props} />}
        <div className="ledger-col-foot">
          <button
            type="button"
            className="btn"
            onClick={() => {
              go('prep')
              if (calendar) props.setRange(from)
            }}
          >
            <CookingPot size={16} />
            준비표 보기
          </button>
        </div>
      </section>
      {detail && <BookingDetails {...props} booking={detail} close={() => show(undefined)} />}
    </div>
  )
}

function BookingRow({
  state: { workshop: w, plan },
  booking: b,
  open,
  showDate,
  compact,
}: Props & { booking: Booking; open: () => void; showDate?: boolean; compact?: boolean }) {
  const dog = w.dogs.find((d) => d.id === b.dogId)!
  const info = classifySheetWarnings(plan.sheets.find((s) => s.id === b.id)?.warnings)
  const hasAny = info.allergies.length > 0 || info.avoids.length > 0 || info.hasMedical
  return (
    <button type="button" className={'ledger-booking-row ' + b.status} onClick={open}>
      <span className="ledger-slot tabular">
        {showDate && <small>{b.date.slice(5).replace('-', '.')}</small>}
        {b.time}
      </span>
      <span className="ledger-row-body">
        <span className="ledger-row-head">
          <strong>
            {dog.name}
            <span className="ledger-owner">({dog.owner})</span>
          </strong>
          <span className={'ledger-status-dot ' + b.status}>{statusText[b.status]}</span>
        </span>
        <small>{menuText(w, b.menus)}</small>
        {hasAny && b.status === 'planned' && (
          <span className="ledger-warn-inline">
            {info.allergies.length > 0 && <span className="ledger-flag is-danger">알레르기 주의</span>}
            {info.avoids.length > 0 && <span className="ledger-flag is-warn">식이 주의</span>}
            {info.hasMedical && <span className="ledger-flag">질환 메모 확인</span>}
          </span>
        )}
      </span>
      {!compact && <ChevronRight size={16} className="muted" />}
    </button>
  )
}

type Editing = Props & { booking?: Booking; close: () => void }
function BookingDetails(props: Editing) {
  const {
    state: { workshop: w, plan },
    close,
    session,
    mutate,
    busy,
  } = props
  const b = props.booking!
  const dog = w.dogs.find((d) => d.id === b.dogId)!
  const sheet = plan.sheets.find((s) => s.id === b.id)
  const warnInfo = classifySheetWarnings(sheet?.warnings)
  const [mode, set] = useState<'detail' | 'cancel' | 'complete' | 'edit'>('detail')
  if (mode === 'edit') return <BookingEditor {...props} />
  async function finish() {
    if (
      await mutate(
        '/api/bookings/' + b.id + '/' + mode,
        {},
        mode === 'cancel' ? '예약을 취소했어요.' : '수업을 완료하고 재고를 차감했어요.',
      )
    ) {
      close()
    }
  }
  return (
    <Modal title={mode === 'cancel' ? '예약을 취소할까요?' : mode === 'complete' ? '수업을 완료할까요?' : '예약 상세'} onClose={close}>
      <div className="stack">
        <div className="between">
          <h3>
            {dog.name} · {dog.owner}님
          </h3>
          <span className={'ledger-status-dot ' + b.status}>{statusText[b.status]}</span>
        </div>
        <p className="tabular">
          {shortDate(b.date)} {b.time} · 담당 {b.staff}
        </p>
        <p className="muted">
          {dog.breed} {dog.weight}kg
          {dog.targetWeight ? ` (목표 ${dog.targetWeight}kg)` : ''}
          {dog.note ? ' · ' + dog.note : ''}
        </p>
        {b.note && <p className="notice">{b.note}</p>}
        {warnInfo.allergies.length > 0 && (
          <p className="warning" role="alert">
            알레르기 재료 포함 · {warnInfo.allergies.join(', ')}
            <br />
            보호자와 사용 여부를 반드시 확인하세요.
          </p>
        )}
        {warnInfo.avoids.length > 0 && (
          <p className="caution" role="alert">
            주의 재료 포함 · {warnInfo.avoids.join(', ')}
            <br />
            보호자와 사용 여부를 확인하세요.
          </p>
        )}
        {(warnInfo.hasMedical || Boolean(dog.medicalNote?.trim())) && (
          <p className="notice">
            질환 · 병력 메모 확인 필요{dog.medicalNote?.trim() ? ` · ${dog.medicalNote}` : ''}
            {'\n'}참고용 기록이며 질환 적합성은 자동 판정하지 않아요.
          </p>
        )}
        {b.menus.map((m) => (
          <div className="between tabular" key={m.recipeId}>
            <b>
              {recipeFor(w, m).name} <small className="muted">v{m.version}</small>
            </b>
            <b>{m.scale}배</b>
          </div>
        ))}
        {sheet && (
          <div className="weights">
            {sheet.parts.map((p) => (
              <div className="between" key={p.ingredientId}>
                {w.ingredients.find((i) => i.id === p.ingredientId)?.name}
                <strong className="tabular">{grams(p.grams)}</strong>
              </div>
            ))}
            {session.role !== 'staff' && (
              <div className="between">
                재료비<strong className="tabular">{won(sheet.cost)}</strong>
              </div>
            )}
            {session.role !== 'staff' && (
              <div className="between">
                수업료<strong className="tabular">{b.price != null ? won(b.price) : '미지정'}</strong>
              </div>
            )}
          </div>
        )}
        {!sheet && session.role !== 'staff' && (
          <div className="between small">
            <span className="muted">수업료</span>
            <strong className="tabular">{b.price != null ? won(b.price) : '미지정'}</strong>
          </div>
        )}
        {mode === 'detail' && b.status !== 'cancelled' && props.openConsult && (
          <button
            type="button"
            className="btn block"
            onClick={() => {
              close()
              props.openConsult?.(b.id)
            }}
          >
            <NotebookPen size={16} />
            수업 진행 열기
          </button>
        )}
        {mode === 'detail' && b.status === 'planned' && (
          <>
            <div className="row">
              <button type="button" className="btn danger block" onClick={() => set('cancel')}>
                예약 취소
              </button>
              <button type="button" className="btn block" onClick={() => set('edit')}>
                <PencilLine size={16} />
                예약 수정
              </button>
            </div>
            <button type="button" className="btn primary" onClick={() => set('complete')} disabled={!sheet}>
              <CheckCircle2 size={17} />
              수업 완료
            </button>
          </>
        )}
        {mode !== 'detail' && (
          <>
            <p className="warning">
              {mode === 'cancel' ? '예약된 재료량이 해제돼요.' : '제조를 마쳤다면 위 수량만큼 실제 재고에서 차감해요.'} 처리 후 되돌릴 수 없어요.
            </p>
            <div className="row">
              <button type="button" className="btn block" disabled={busy} onClick={() => set('detail')}>
                돌아가기
              </button>
              <button type="button" className="btn primary block" disabled={busy} onClick={finish}>
                {mode === 'cancel' ? '취소 확정' : '완료 및 차감'}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

export function BookingEditor(props: Editing) {
  const {
    state: { workshop: w },
    session,
    booking: b,
    close,
    mutate,
    busy,
    from,
    go,
    setRange,
  } = props
  const manager = session.role !== 'staff'
  const [date, setDate] = useState(b?.date ?? from)
  const [dogId, selectDog] = useState(b?.dogId ?? w.dogs[0]?.id ?? '')
  const [priceText, setPriceText] = useState(() =>
    b ? (b.price != null ? String(Math.round(b.price)) : '') : String(Math.round(w.defaultClassPrice ?? 0)),
  )
  const [priceError, setPriceError] = useState('')
  const newest = w.recipes.filter((r) => !w.recipes.some((other) => r.id === other.id && other.version > r.version))
  type Draft = Menu & { input?: string }
  const [menus, setMenus] = useState<Draft[]>(b?.menus ?? (newest[0] ? [{ recipeId: newest[0].id, version: newest[0].version, scale: 1 }] : []))
  const dog = w.dogs.find((d) => d.id === dogId)
  const usedIngIds = menus.flatMap((m) => recipeFor(w, m).parts.map((p) => p.ingredientId))
  const conflicts = classifyDogConflicts(dog, usedIngIds, w.ingredients)
  const dogAllergies = w.ingredients.filter((i) => dog?.allergies?.includes(i.id))
  const dogAvoids = w.ingredients.filter((i) => dog?.avoid.includes(i.id) && !dog?.allergies?.includes(i.id))
  const overlappingRuns = runsOnDay(w, date).filter((r) => r.status === 'planned')
  const update = (index: number, patch: Partial<Draft>) => setMenus(menus.map((m, n) => (index === n ? { ...m, ...patch } : m)))

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = Object.fromEntries(new FormData(e.currentTarget))
    let priceField: { price?: number | null } = {}
    if (manager) {
      const parsed = validateClassPrice(priceText, true)
      if (parsed.error) {
        setPriceError(parsed.error)
        return
      }
      setPriceError('')
      priceField = { price: parsed.value }
    }
    const booking = {
      id: b?.id || '',
      status: 'planned',
      dogId,
      menus: menus.map(({ recipeId, version, scale }) => ({ recipeId, version, scale })),
      ...fields,
      ...priceField,
    }
    if (await mutate('/api/bookings', { booking }, b ? '예약을 수정했어요.' : '예약을 등록했어요.')) {
      close()
      if (
        fields.date !== from &&
        (props.page === 'home' || props.page === 'calendar' || String(fields.date) < from || String(fields.date) > props.to)
      ) {
        if (props.page === 'home') go('bookings')
        setRange(String(fields.date))
      }
    }
  }

  return (
    <Modal title={b ? '예약 수정' : '예약 등록'} onClose={close}>
      {!w.dogs.length || !newest.length ? (
        <button type="button" className="btn block" onClick={() => go(!w.dogs.length ? 'dogs' : 'recipes')}>
          {!w.dogs.length ? '강아지' : '레시피'} 먼저 등록하기
        </button>
      ) : (
        <form className="stack" onSubmit={save}>
          <div className="form-pair">
            <label className="field">
              수업 날짜
              <input required type="date" name="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label className="field">
              시간
              <input required type="time" name="time" defaultValue={b?.time ?? '11:00'} />
            </label>
          </div>
          {overlappingRuns.length > 0 && (
            <p className="caution" role="status">
              생산 기간이에요 · {overlappingRuns.map((r) => `${r.name} (${formatRunPeriod(r)})`).join(', ')} 일정과 겹쳐요. 예약 등록은 그대로 진행할 수 있어요.
            </p>
          )}
          <label className="field">
            강아지 · 보호자
            <select value={dogId} onChange={(e) => selectDog(e.target.value)}>
              {w.dogs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} · {d.owner}님 ({d.weight}kg)
                </option>
              ))}
            </select>
          </label>
          {dogAllergies.length > 0 && <p className="small muted">알레르기 · {dogAllergies.map((i) => i.name).join(', ')}</p>}
          {dogAvoids.length > 0 && <p className="small muted">주의 재료 · {dogAvoids.map((i) => i.name).join(', ')}</p>}
          <div className="between">
            <h3>레시피와 배수</h3>
            <button
              className="text-btn"
              type="button"
              disabled={menus.length >= newest.length}
              onClick={() => {
                const r = newest.find((r) => !menus.some((m) => r.id === m.recipeId))
                if (r) setMenus([...menus, { recipeId: r.id, version: r.version, scale: 1 }])
              }}
            >
              <Plus size={15} />
              레시피 추가
            </button>
          </div>
          {menus.map((m, index) => {
            const current = recipeFor(w, m)
            const options = newest.includes(current) ? newest : [current, ...newest]
            return (
              <div className="menu-edit" key={m.recipeId}>
                <div className="row">
                  <select
                    aria-label={`레시피 ${index + 1}`}
                    value={options.indexOf(current)}
                    onChange={(e) => {
                      const recipe = options[Number(e.target.value)]
                      update(index, { recipeId: recipe.id, version: recipe.version })
                    }}
                  >
                    {options.map((r, i) => (
                      <option disabled={menus.some((x, k) => index !== k && x.recipeId === r.id)} key={i} value={i}>
                        {r.name} · v{r.version}
                      </option>
                    ))}
                  </select>
                  {menus.length > 1 && (
                    <button
                      type="button"
                      aria-label="레시피 제거"
                      className="icon-btn"
                      onClick={() => setMenus(menus.filter((_, k) => k !== index))}
                    >
                      <Trash2 size={17} />
                    </button>
                  )}
                </div>
                <div className="scale-edit row">
                  {[0.5, 1, 1.5, 2, 3].map((n) => (
                    <button
                      type="button"
                      key={n}
                      className={n === m.scale ? 'selected' : ''}
                      onClick={() => update(index, { scale: n, input: String(n) })}
                    >
                      {n}배
                    </button>
                  ))}
                  <label>
                    <input
                      required
                      type="number"
                      aria-label={`직접 입력 배수 ${index + 1}`}
                      step="0.001"
                      min="0.001"
                      max="100000000"
                      value={m.input ?? m.scale}
                      inputMode="decimal"
                      onChange={(e) => update(index, { scale: Number(e.target.value), input: e.target.value })}
                    />
                    배
                  </label>
                </div>
              </div>
            )
          })}
          {conflicts.allergyNames.length > 0 && (
            <p className="warning" role="alert">
              알레르기 주의 · {conflicts.allergyNames.join(', ')} 포함
              <br />
              예약 전에 보호자와 반드시 확인하세요.
            </p>
          )}
          {conflicts.avoidNames.length > 0 && (
            <p className="caution" role="alert">
              주의 재료 · {conflicts.avoidNames.join(', ')} 포함
              <br />
              예약 전에 보호자와 재료를 확인하세요.
            </p>
          )}
          {conflicts.hasMedical && (
            <p className="notice">
              질환 · 병력 메모 확인 필요 · {dog?.medicalNote}
              {'\n'}참고용 기록이며 질환 적합성은 자동 판정하지 않아요.
            </p>
          )}
          {manager && (
            <label className="field">
              수업료 (원, 선택)
              <input
                type="number"
                min={0}
                max={MAX_CLASS_PRICE}
                step={1}
                inputMode="numeric"
                placeholder="비우면 미지정"
                value={priceText}
                onChange={(e) => {
                  setPriceText(e.target.value)
                  setPriceError('')
                }}
              />
            </label>
          )}
          {manager && priceError && (
            <p role="alert" className="warning">
              {priceError}
            </p>
          )}
          <label className="field">
            담당자
            <input required name="staff" maxLength={100} defaultValue={b?.staff ?? session.name} />
          </label>
          <label className="field">
            특이사항
            <textarea name="note" maxLength={1000} defaultValue={b?.note} rows={2} placeholder="수업 전에 확인할 내용을 남겨주세요." />
          </label>
          <button type="submit" className="btn primary" disabled={busy}>
            {b ? '수정 저장' : '예약 저장'}
          </button>
        </form>
      )}
    </Modal>
  )
}
