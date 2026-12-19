import { useEffect, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Info } from 'lucide-react'
import type { Props } from './types'
import { won } from './ui'
import './reports.css'

interface ProductSales {
  productId: string
  name: string
  shipped: number
  revenue: number
  materialCost: number
  grossProfit: number
  margin: number
}

interface MonthlyReport {
  month: string
  classMaterialCost: number
  productionMaterialCost: number
  classRevenue: number
  products: ProductSales[]
  revenue: number
  shippedMaterialCost: number
  grossProfit: number
  margin: number
}

function shiftMonth(ym: string, delta: number) {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

function formatMonth(ym: string) {
  const [y, m] = ym.split('-').map(Number)
  return `${y}년 ${m}월`
}

const pctFmt = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 })
const formatPct = (v: number) => pctFmt.format(v) + '%'

export default function Reports(p: Props) {
  const [month, setMonth] = useState(() => p.state.today.slice(0, 7))
  const [report, setReport] = useState<MonthlyReport>()
  const [error, setError] = useState(false)
  const allowed = p.session.role !== 'staff'

  useEffect(() => {
    if (!allowed) return
    const controller = new AbortController()
    setError(false)
    fetch('/api/reports/monthly?month=' + encodeURIComponent(month), { signal: controller.signal })
      .then(r => { if (!r.ok) throw Error(); return r.json() })
      .then(setReport)
      .catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [allowed, month, p.state.revision])

  if (!allowed) {
    return (
      <section className="card stack">
        <h2>접근 권한 안내</h2>
        <p className="muted">월간 원가·매출 리포트는 대표 또는 관리자 계정에서만 확인할 수 있어요.</p>
      </section>
    )
  }

  const maxBar = report
    ? Math.max(
        1,
        report.revenue,
        report.shippedMaterialCost,
        report.classMaterialCost,
        report.productionMaterialCost,
        Math.abs(report.grossProfit),
      )
    : 1

  const bars = report
    ? [
        { key: 'revenue', label: '제품 매출', value: report.revenue, tone: 'accent' },
        { key: 'shippedCost', label: '출고 재료비', value: report.shippedMaterialCost, tone: 'ink' },
        { key: 'classCost', label: '수업 재료비', value: report.classMaterialCost, tone: 'warn' },
        { key: 'prodCost', label: '생산 재료비', value: report.productionMaterialCost, tone: 'muted' },
        {
          key: 'profit',
          label: '총이익',
          value: report.grossProfit,
          tone: report.grossProfit < 0 ? 'danger' : 'accent',
        },
      ]
    : []

  const maxProductRev = report
    ? Math.max(1, ...report.products.map(pr => pr.revenue))
    : 1

  return (
    <div className="rp stack">
      <div className="period">
        <div className="row">
          <button
            type="button"
            className="icon-btn"
            aria-label="이전 달"
            onClick={() => setMonth(m => shiftMonth(m, -1))}
          >
            <ChevronLeft />
          </button>
          <span className="date-btn row">{formatMonth(month)}</span>
          <button
            type="button"
            className="icon-btn"
            aria-label="다음 달"
            onClick={() => setMonth(m => shiftMonth(m, 1))}
          >
            <ChevronRight />
          </button>
        </div>
        <button
          type="button"
          className="btn small"
          onClick={() => setMonth(p.state.today.slice(0, 7))}
        >
          이번 달
        </button>
      </div>

      {/* 기간 정산 메뉴 안내 및 바로가기 */}
      <div className="rp-settlement-banner" role="note">
        <div className="row" style={{ gap: 'var(--space-2)' }}>
          <Info size={16} />
          <span className="small">기간 정산은 정산 메뉴에서 볼 수 있어요.</span>
        </div>
        <button
          type="button"
          className="btn small"
          onClick={() => p.go('settlement')}
        >
          정산 보기
          <ArrowRight size={15} />
        </button>
      </div>

      {error ? (
        <p role="alert" className="warning">월간 리포트를 불러오지 못했어요.</p>
      ) : !report ? (
        <p className="muted">월간 리포트를 불러오는 중…</p>
      ) : (
        <>
          {/* 핵심 요약 KPI */}
          <div className="figure-strip rp-kpis">
            <section className="rp-kpi">
              <span className="figure-label">총 매출</span>
              <strong className="figure-value">{won(report.revenue)}</strong>
              <span className="figure-note">수업 매출 {won(report.classRevenue)}</span>
            </section>
            <section className="rp-kpi">
              <span className="figure-label">총이익</span>
              <strong className={'figure-value' + (report.grossProfit < 0 ? ' neg' : '')}>
                {won(report.grossProfit)}
              </strong>
              <span className="figure-note">매출 − 출고·수업 재료비</span>
            </section>
            <section className="rp-kpi">
              <span className="figure-label">이익률</span>
              <strong className={'figure-value' + (report.margin < 0 ? ' neg' : '')}>
                {formatPct(report.margin)}
              </strong>
              <span className="figure-note">총이익 ÷ 매출</span>
            </section>
            <section className="rp-kpi">
              <span className="figure-label">완료 재료비</span>
              <strong className="figure-value">
                {won(report.classMaterialCost + report.productionMaterialCost)}
              </strong>
              <span className="figure-note">
                수업 {won(report.classMaterialCost)} · 생산 {won(report.productionMaterialCost)}
              </span>
            </section>
          </div>

          {/* 월간 원가·매출 비교 차트 (CSS/SVG, 무의존성) */}
          <section className="stack">
            <div className="between wrap">
              <h2>월간 금액 구성</h2>
              <span className="small muted tabular">
                출고분 재료비 {won(report.shippedMaterialCost)}
              </span>
            </div>
            <div className="rp-chart" role="img" aria-label={`${formatMonth(report.month)} 매출 및 재료비 막대 차트`}>
              {bars.map(bar => {
                const widthPct = Math.min(100, Math.round((Math.abs(bar.value) / maxBar) * 100))
                return (
                  <div key={bar.key} className="rp-bar-row">
                    <div className="between">
                      <span className="rp-bar-label">{bar.label}</span>
                      <strong className={'rp-bar-val' + (bar.value < 0 ? ' neg' : '')}>
                        {won(bar.value)}
                      </strong>
                    </div>
                    <div className="rp-bar-track" aria-hidden="true">
                      {widthPct > 0 && (
                        <div className={'rp-bar-fill ' + bar.tone} style={{ width: `${widthPct}%` }} />
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          {/* 제품별 매출·재료비·총이익·이익률 */}
          <section className="stack">
            <div className="between wrap">
              <h2>제품별 매출 · 수익성</h2>
              <span className="small muted tabular">
                총 출고 {report.products.reduce((s, x) => s + x.shipped, 0)}개
              </span>
            </div>
            {!report.products.length ? (
              <p className="empty">등록된 판매 제품이 없어요.</p>
            ) : (
              <>
                {/* 데스크톱 테이블 */}
                <div className="rp-table">
                  <div className="rp-table-head">
                    <span>제품명</span>
                    <span>출고</span>
                    <span>매출</span>
                    <span>재료비</span>
                    <span>총이익</span>
                    <span>이익률</span>
                  </div>
                  {report.products.map(pr => {
                    const sharePct = pr.revenue > 0 ? Math.max(4, Math.round((pr.revenue / maxProductRev) * 100)) : 0
                    return (
                      <div key={pr.productId} className="rp-table-row">
                        <div className="rp-prod-name">
                          <b>{pr.name}</b>
                          <div className="rp-mini-track" aria-hidden="true">
                            <div className="rp-mini-fill" style={{ width: `${sharePct}%` }} />
                          </div>
                        </div>
                        <span>{pr.shipped}개</span>
                        <b>{won(pr.revenue)}</b>
                        <span className="muted">{won(pr.materialCost)}</span>
                        <b className={pr.grossProfit < 0 ? 'neg' : ''}>{won(pr.grossProfit)}</b>
                        <span className={'pill ' + (pr.margin < 0 ? 'warn' : pr.shipped > 0 ? '' : 'demo')}>
                          {formatPct(pr.margin)}
                        </span>
                      </div>
                    )
                  })}
                </div>

                {/* 모바일 카드 목록 */}
                <div className="rp-mobile-list">
                  {report.products.map(pr => (
                    <div key={pr.productId} className="rp-mobile-item">
                      <div className="between wrap">
                        <b>{pr.name}</b>
                        <span className={'pill ' + (pr.margin < 0 ? 'warn' : pr.shipped > 0 ? '' : 'demo')}>
                          이익률 {formatPct(pr.margin)}
                        </span>
                      </div>
                      <div className="rp-mobile-grid">
                        <div><span>출고</span><b>{pr.shipped}개</b></div>
                        <div><span>매출</span><b>{won(pr.revenue)}</b></div>
                        <div><span>재료비</span><b>{won(pr.materialCost)}</b></div>
                        <div>
                          <span>총이익</span>
                          <b className={pr.grossProfit < 0 ? 'neg' : ''}>{won(pr.grossProfit)}</b>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>

          {/* 집계 기준 및 한계 안내 */}
          <div className="rp-caveats" role="note" aria-label="리포트 집계 한계 안내">
            <Info size={16} />
            <div className="small muted">
              수업 매출 단가가 미정이어서 수업 매출은 0원으로 집계돼요. 인건비·포장비·배송비·수수료는 반영되지 않았으며, 출고 단가·생산 원가 기록이 없는 기존 배송완료 예시 주문(M-001)은 금액 집계에서 제외됩니다.
            </div>
          </div>
        </>
      )}
    </div>
  )
}
