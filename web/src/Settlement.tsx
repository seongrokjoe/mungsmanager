import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  CalendarRange,
  Info,
  Package,
  ReceiptText,
  Save,
  Settings,
  ShoppingBag,
  Users,
  Wallet,
} from 'lucide-react'
import type { Props, Settlement as SettlementReport } from './types'
import { won } from './ui'
import {
  MAX_CLASS_PRICE,
  formatMargin,
  formatSignedWon,
  isCostUnconfirmed,
  monthRange,
  validateClassPrice,
  validateSettlementRange,
} from './settlementMath'
import './settlement.css'

type PresetKey = 'thisMonth' | 'lastMonth' | 'custom'

const DEFAULT_LIMITATIONS = [
  '인건비, 포장비, 플랫폼 수수료, 배송비 수입은 정산에 반영되지 않았습니다.',
  '영수증 실지출은 현금 흐름 참고용이며 이익 계산에 포함하지 않습니다.',
]

export default function Settlement(props: Props) {
  const { state, session, mutate, busy, go } = props
  const canManage = session.role !== 'staff'
  const currentDefaultPrice = state.workshop.defaultClassPrice ?? 0

  const thisMonth = useMemo(() => monthRange(state.today, 0), [state.today])
  const lastMonth = useMemo(() => monthRange(state.today, -1), [state.today])

  const [preset, setPreset] = useState<PresetKey>('thisMonth')
  const [rangeFrom, setRangeFrom] = useState(thisMonth.from)
  const [rangeTo, setRangeTo] = useState(thisMonth.to)
  const [draftFrom, setDraftFrom] = useState(thisMonth.from)
  const [draftTo, setDraftTo] = useState(thisMonth.to)
  const [rangeError, setRangeError] = useState('')

  const [priceInput, setPriceInput] = useState(() => String(Math.round(currentDefaultPrice)))
  const [priceError, setPriceError] = useState('')

  const [report, setReport] = useState<SettlementReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [fetchError, setFetchError] = useState('')

  useEffect(() => {
    setPriceInput(String(Math.round(currentDefaultPrice)))
  }, [currentDefaultPrice])

  useEffect(() => {
    if (!canManage) return
    const err = validateSettlementRange(rangeFrom, rangeTo)
    if (err) {
      setRangeError(err)
      return
    }
    setRangeError('')
    const controller = new AbortController()
    setLoading(true)
    setFetchError('')
    fetch(
      `/api/reports/settlement?from=${encodeURIComponent(rangeFrom)}&to=${encodeURIComponent(rangeTo)}`,
      { cache: 'no-store', signal: controller.signal },
    )
      .then(async (res) => {
        const data = await res.json().catch(() => null)
        if (!res.ok || !data) {
          throw new Error(data?.message ?? '기간 정산 데이터를 불러오지 못했어요.')
        }
        return data as SettlementReport
      })
      .then((data) => setReport(data))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setReport(null)
        setFetchError(
          err instanceof Error
            ? err.message
            : '기간 정산 데이터를 불러오지 못했어요. 서버 업데이트 후 다시 확인해 주세요.',
        )
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [canManage, rangeFrom, rangeTo, state.revision])

  if (!canManage) {
    return (
      <section className="stl">
        <div className="stl-guard">
          <h2>대표·관리자 전용 화면이에요</h2>
          <p className="muted">
            기간 정산, 매출·재료비·이익률, 기본 수업료 설정은 대표 또는 관리자 계정에서만 이용할 수 있어요.
          </p>
          <button type="button" className="btn primary" onClick={() => go('home')}>
            홈으로 이동
          </button>
        </div>
      </section>
    )
  }

  function selectPreset(next: PresetKey) {
    setPreset(next)
    setRangeError('')
    if (next === 'thisMonth') {
      setRangeFrom(thisMonth.from)
      setRangeTo(thisMonth.to)
      setDraftFrom(thisMonth.from)
      setDraftTo(thisMonth.to)
    } else if (next === 'lastMonth') {
      setRangeFrom(lastMonth.from)
      setRangeTo(lastMonth.to)
      setDraftFrom(lastMonth.from)
      setDraftTo(lastMonth.to)
    }
  }

  function applyCustomRange(e: FormEvent) {
    e.preventDefault()
    const err = validateSettlementRange(draftFrom, draftTo)
    if (err) {
      setRangeError(err)
      return
    }
    setRangeError('')
    setPreset('custom')
    setRangeFrom(draftFrom)
    setRangeTo(draftTo)
  }

  async function saveDefaultPrice(e: FormEvent) {
    e.preventDefault()
    const parsed = validateClassPrice(priceInput, false)
    if (parsed.error || parsed.value === null) {
      setPriceError(parsed.error ?? '기본 수업료를 확인해 주세요.')
      return
    }
    setPriceError('')
    await mutate(
      '/api/settings',
      { defaultClassPrice: parsed.value },
      `기본 수업료를 ${won(parsed.value)}으로 저장했어요.`,
    )
  }

  const limitations =
    report && report.limitations.length > 0 ? report.limitations : DEFAULT_LIMITATIONS

  return (
    <div className="stl">
      {/* 상단: 기본 수업료 설정 */}
      <section className="stl-card" aria-label="기본 수업료 설정">
        <div className="stl-head">
          <div>
            <h2 className="stl-title">
              <Settings size={18} />
              기본 수업료 설정
            </h2>
            <p className="stl-sub">
              새 예약을 등록할 때 기본값으로 채워지는 1회 수업료예요. 기존 예약 수업료는 바뀌지 않아요.
            </p>
          </div>
          <span className="stl-badge ok num">현재 {won(currentDefaultPrice)}</span>
        </div>

        <form className="stl-setting-form" onSubmit={saveDefaultPrice}>
          <label className="field">
            기본 수업료 (원, 0 ~ {MAX_CLASS_PRICE.toLocaleString('ko-KR')}원)
            <input
              type="number"
              min={0}
              max={MAX_CLASS_PRICE}
              step={1}
              required
              inputMode="numeric"
              value={priceInput}
              onChange={(e) => {
                setPriceInput(e.target.value)
                setPriceError('')
              }}
            />
          </label>
          <button type="submit" className="btn primary" disabled={busy}>
            <Save size={16} />
            기본 수업료 저장
          </button>
        </form>
        {priceError && (
          <p role="alert" className="stl-error">
            {priceError}
          </p>
        )}
      </section>

      {/* 기간 선택 & 요약 KPI */}
      <section className="stl-card" aria-label="기간 정산 조회">
        <div className="stl-head">
          <div>
            <h2 className="stl-title">
              <Wallet size={18} />
              기간 정산
            </h2>
            <p className="stl-sub num">
              조회 기간: {rangeFrom} ~ {rangeTo} (최대 366일)
            </p>
          </div>
          <span className="stl-badge">대표·관리자 전용</span>
        </div>

        <div className="stl-period-bar">
          <div className="stl-presets" role="group" aria-label="정산 기간 빠른 선택">
            <button
              type="button"
              className={`stl-preset${preset === 'thisMonth' ? ' active' : ''}`}
              aria-pressed={preset === 'thisMonth'}
              onClick={() => selectPreset('thisMonth')}
            >
              이번 달
            </button>
            <button
              type="button"
              className={`stl-preset${preset === 'lastMonth' ? ' active' : ''}`}
              aria-pressed={preset === 'lastMonth'}
              onClick={() => selectPreset('lastMonth')}
            >
              지난달
            </button>
            <button
              type="button"
              className={`stl-preset${preset === 'custom' ? ' active' : ''}`}
              aria-pressed={preset === 'custom'}
              onClick={() => selectPreset('custom')}
            >
              <CalendarRange size={15} style={{ marginRight: '5px' }} />
              직접 지정
            </button>
          </div>

          {preset === 'custom' && (
            <form className="stl-custom-range" onSubmit={applyCustomRange}>
              <label className="field">
                시작일
                <input
                  type="date"
                  required
                  value={draftFrom}
                  onChange={(e) => {
                    const next = e.target.value
                    setDraftFrom(next)
                    if (draftTo < next) setDraftTo(next)
                  }}
                />
              </label>
              <label className="field">
                종료일
                <input
                  type="date"
                  required
                  min={draftFrom}
                  value={draftTo}
                  onChange={(e) => setDraftTo(e.target.value)}
                />
              </label>
              <button type="submit" className="btn primary" disabled={loading}>
                기간 조회
              </button>
            </form>
          )}
        </div>

        {rangeError && (
          <p role="alert" className="stl-error">
            {rangeError}
          </p>
        )}

        {fetchError && (
          <p role="alert" className="stl-error">
            {fetchError}
          </p>
        )}

        {loading ? (
          <p className="muted">정산 내역을 계산하는 중…</p>
        ) : report ? (
          <div className="stl-kpis">
            <div className="stl-kpi">
              <span className="stl-kpi-label">총 매출</span>
              <span className="stl-kpi-val num">{won(report.revenue)}</span>
            </div>
            <div className="stl-kpi">
              <span className="stl-kpi-label">총 재료비</span>
              <span className="stl-kpi-val num">{won(report.materialCost)}</span>
            </div>
            <div className={`stl-kpi ${report.grossProfit < 0 ? 'neg' : 'accent'}`}>
              <span className="stl-kpi-label">총이익 (매출 − 재료비)</span>
              <span className="stl-kpi-val num">{formatSignedWon(report.grossProfit)}</span>
            </div>
            <div className="stl-kpi">
              <span className="stl-kpi-label">이익률</span>
              <span className="stl-kpi-val num">{formatMargin(report.margin)}</span>
            </div>
          </div>
        ) : null}
      </section>

      {report && (
        <>
          {/* 1. 수업 정산 표 */}
          <section className="stl-card" aria-label="수업 정산">
            <div className="stl-head">
              <h2 className="stl-title">
                <Users size={18} />
                수업 정산 (기간 내 완료 수업)
              </h2>
              <span className="stl-badge num">
                완료 {report.classes.count}건 · 가격 입력 {report.classes.priced}건
              </span>
            </div>
            <div className="stl-table" role="table" aria-label="수업 정산표">
              <div className="stl-row stl-thead cols-classes" role="row">
                <span className="stl-cell r" role="columnheader">완료 수업</span>
                <span className="stl-cell r" role="columnheader">수업료 입력</span>
                <span className="stl-cell r" role="columnheader">수업 매출</span>
                <span className="stl-cell r" role="columnheader">완료 재료비</span>
                <span className="stl-cell r" role="columnheader">수업 이익</span>
              </div>
              <div className="stl-row cols-classes" role="row">
                <div className="stl-cell r num" role="cell">
                  <span className="stl-mlabel">완료 수업</span>
                  <strong>{report.classes.count}건</strong>
                </div>
                <div className="stl-cell r num" role="cell">
                  <span className="stl-mlabel">수업료 입력</span>
                  {report.classes.priced}건
                </div>
                <div className="stl-cell r num" role="cell">
                  <span className="stl-mlabel">수업 매출</span>
                  <strong>{won(report.classes.revenue)}</strong>
                </div>
                <div className="stl-cell r num" role="cell">
                  <span className="stl-mlabel">완료 재료비</span>
                  {won(report.classes.materialCost)}
                </div>
                <div className="stl-cell r num" role="cell">
                  <span className="stl-mlabel">수업 이익</span>
                  <span className={report.classes.profit < 0 ? 'stl-profit-neg' : 'stl-profit-pos'}>
                    {formatSignedWon(report.classes.profit)}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* 2. 제품별 정산 표 */}
          <section className="stl-card" aria-label="제품별 정산">
            <div className="stl-head">
              <h2 className="stl-title">
                <Package size={18} />
                제품별 정산
              </h2>
              <span className="stl-badge num">{report.products.length}종</span>
            </div>
            {report.products.length === 0 ? (
              <div className="stl-empty">선택 기간에 집계된 스토어 제품 주문이 없어요.</div>
            ) : (
              <div className="stl-table" role="table" aria-label="제품별 정산표">
                <div className="stl-row stl-thead cols-products" role="row">
                  <span role="columnheader">제품명</span>
                  <span className="stl-cell r" role="columnheader">주문</span>
                  <span className="stl-cell r" role="columnheader">수량</span>
                  <span className="stl-cell r" role="columnheader">매출</span>
                  <span className="stl-cell r" role="columnheader">단위 원가</span>
                  <span className="stl-cell r" role="columnheader">재료비</span>
                  <span className="stl-cell r" role="columnheader">이익</span>
                  <span className="stl-cell r" role="columnheader">이익률</span>
                </div>
                {report.products.map((prod) => {
                  const unconfirmed = isCostUnconfirmed(prod)
                  return (
                    <div key={prod.productId || prod.name} className="stl-row cols-products" role="row">
                      <div className="stl-cell" role="cell">
                        <strong>{prod.name}</strong>
                      </div>
                      <div className="stl-cell r num" role="cell">
                        <span className="stl-mlabel">주문</span>
                        {prod.orders}건
                      </div>
                      <div className="stl-cell r num" role="cell">
                        <span className="stl-mlabel">수량</span>
                        {prod.quantity}개
                      </div>
                      <div className="stl-cell r num" role="cell">
                        <span className="stl-mlabel">매출</span>
                        <strong>{won(prod.revenue)}</strong>
                      </div>
                      <div className="stl-cell r num" role="cell">
                        <span className="stl-mlabel">단위 원가</span>
                        {unconfirmed ? (
                          <span className="stl-badge warn">원가 미확정</span>
                        ) : (
                          won(prod.unitMaterialCost!)
                        )}
                      </div>
                      <div className="stl-cell r num" role="cell">
                        <span className="stl-mlabel">재료비</span>
                        {unconfirmed ? '—' : won(prod.materialCost)}
                      </div>
                      <div className="stl-cell r num" role="cell">
                        <span className="stl-mlabel">이익</span>
                        <span className={prod.profit < 0 ? 'stl-profit-neg' : 'stl-profit-pos'}>
                          {formatSignedWon(prod.profit)}
                        </span>
                      </div>
                      <div className="stl-cell r num" role="cell">
                        <span className="stl-mlabel">이익률</span>
                        {formatMargin(prod.margin)}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          {/* 3. 스토어 취소 · 반품 표 */}
          <section className="stl-card" aria-label="스토어 취소 및 반품">
            <div className="stl-head">
              <h2 className="stl-title">
                <ShoppingBag size={18} />
                스토어 주문 · 취소 · 반품
              </h2>
              <span className="stl-badge num">유효 주문 {report.store.orders}건</span>
            </div>
            <div className="stl-table" role="table" aria-label="스토어 취소 및 반품표">
              <div className="stl-row stl-thead cols-store" role="row">
                <span className="stl-cell r" role="columnheader">유효 주문 수</span>
                <span className="stl-cell r" role="columnheader">스토어 매출</span>
                <span className="stl-cell r" role="columnheader">취소 금액</span>
                <span className="stl-cell r" role="columnheader">반품완료 금액</span>
              </div>
              <div className="stl-row cols-store" role="row">
                <div className="stl-cell r num" role="cell">
                  <span className="stl-mlabel">유효 주문</span>
                  <strong>{report.store.orders}건</strong>
                </div>
                <div className="stl-cell r num" role="cell">
                  <span className="stl-mlabel">스토어 매출</span>
                  <strong>{won(report.store.revenue)}</strong>
                </div>
                <div className="stl-cell r num" role="cell">
                  <span className="stl-mlabel">취소 금액</span>
                  <span className={report.store.cancelledAmount > 0 ? 'stl-profit-neg' : ''}>
                    {won(report.store.cancelledAmount)}
                  </span>
                </div>
                <div className="stl-cell r num" role="cell">
                  <span className="stl-mlabel">반품완료 금액</span>
                  <span className={report.store.returnedAmount > 0 ? 'stl-profit-neg' : ''}>
                    {won(report.store.returnedAmount)}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* 4. 영수증 실지출 표 */}
          <section className="stl-card" aria-label="영수증 실지출">
            <div className="stl-head">
              <div>
                <h2 className="stl-title">
                  <ReceiptText size={18} />
                  영수증 실지출 (현금 흐름 참고)
                </h2>
                <p className="stl-sub">
                  기간 내 확정한 영수증 합계(배송비 포함)이며 총이익 계산에는 포함하지 않아요.
                </p>
              </div>
              <span className="stl-badge num">{report.purchases.receipts}건</span>
            </div>
            <div className="stl-table" role="table" aria-label="영수증 실지출표">
              <div className="stl-row stl-thead cols-purchases" role="row">
                <span className="stl-cell r" role="columnheader">확정 영수증 건수</span>
                <span className="stl-cell r" role="columnheader">영수증 실지출 합계</span>
              </div>
              <div className="stl-row cols-purchases" role="row">
                <div className="stl-cell r num" role="cell">
                  <span className="stl-mlabel">확정 영수증</span>
                  <strong>{report.purchases.receipts}건</strong>
                </div>
                <div className="stl-cell r num" role="cell">
                  <span className="stl-mlabel">실지출 합계</span>
                  <strong>{won(report.purchases.receiptTotal)}</strong>
                </div>
              </div>
            </div>
          </section>
        </>
      )}

      {/* 계산 기준 및 한계 (항상 화면에 표시) */}
      <section className="stl-limits" role="note" aria-label="정산 기준 및 한계">
        <div className="stl-limits-head">
          <Info size={16} />
          <span>정산 기준 및 한계</span>
        </div>
        <ul>
          {limitations.map((text, idx) => (
            <li key={idx}>{text}</li>
          ))}
        </ul>
      </section>
    </div>
  )
}
