import { useMemo, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronRight,
  Info,
} from 'lucide-react'
import {
  countAlertsBySeverity,
  resolveAlertNavigation,
  severityLabel,
  sortAlertsBySeverity,
} from './tasksMath'
import type { AlertItem, AlertsPanelProps, TasksState } from './tasksTypes'
import './tasks.css'

const COMPACT_LIMIT = 5

export function AlertsPanel({
  state,
  go,
  openConsult,
  compact = false,
  title = '확인할 알림',
}: AlertsPanelProps) {
  const [expanded, setExpanded] = useState(false)
  const rawAlerts = ((state as TasksState).alerts ?? []).filter(
    (a) => a.kind !== 'expiry',
  )
  const alerts = useMemo(() => sortAlertsBySeverity(rawAlerts), [rawAlerts])
  const counts = useMemo(() => countAlertsBySeverity(alerts), [alerts])

  const visibleAlerts =
    compact && !expanded && alerts.length > COMPACT_LIMIT
      ? alerts.slice(0, COMPACT_LIMIT)
      : alerts

  function handleAlertClick(alert: AlertItem) {
    const target = resolveAlertNavigation(alert)
    if (!target) return
    if (target.page === 'consult' && target.consultBookingId && openConsult) {
      openConsult(target.consultBookingId)
      return
    }
    go(target.page)
  }

  return (
    <section
      className={'alerts-panel ' + (compact ? 'compact' : '')}
      aria-label="확인할 알림 목록"
    >
      <div className="alerts-head">
        <h2 className="alerts-title">
          <Bell size={18} />
          {title}
          <span className="small muted num">{alerts.length}건</span>
        </h2>
        {alerts.length > 0 && (
          <div className="alerts-counts num">
            {counts.danger > 0 && (
              <span className="tsk-badge danger">긴급 {counts.danger}</span>
            )}
            {counts.warn > 0 && (
              <span className="tsk-badge warn">주의 {counts.warn}</span>
            )}
            {counts.info > 0 && (
              <span className="tsk-badge info">안내 {counts.info}</span>
            )}
          </div>
        )}
      </div>

      {alerts.length === 0 ? (
        <div className="alerts-empty">
          <CheckCircle2 size={17} />
          지금 확인할 알림이 없어요.
        </div>
      ) : (
        <>
          <div className="alerts-list">
            {visibleAlerts.map((alert, idx) => {
              const sev =
                alert.severity === 'danger'
                  ? 'danger'
                  : alert.severity === 'warn'
                    ? 'warn'
                    : 'info'
              const Icon =
                sev === 'danger' ? AlertCircle : sev === 'warn' ? AlertTriangle : Info
              return (
                <button
                  key={`${alert.kind}-${alert.relatedId}-${idx}`}
                  type="button"
                  className={`alert-item is-${sev}`}
                  onClick={() => handleAlertClick(alert)}
                >
                  <div className="alert-item-main">
                    <Icon size={17} className="alert-item-icon" />
                    <div className="alert-item-text">
                      <div className="alert-item-top">
                        <span className={`tsk-badge ${sev}`}>{severityLabel(sev)}</span>
                        <strong>{alert.title}</strong>
                      </div>
                      <span className="alert-item-content num">{alert.content}</span>
                    </div>
                  </div>
                  <ChevronRight size={16} className="alert-item-arrow" />
                </button>
              )
            })}
          </div>
          {compact && alerts.length > COMPACT_LIMIT && (
            <button
              type="button"
              className="text-btn"
              onClick={() => setExpanded((prev) => !prev)}
            >
              {expanded ? '접기' : `알림 ${alerts.length - COMPACT_LIMIT}건 더 보기`}
            </button>
          )}
        </>
      )}
    </section>
  )
}

export default AlertsPanel
