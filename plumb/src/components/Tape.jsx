import React from 'react'
import { money } from '../lib/catalog.js'

// The budget as a tape measure: ruled in dollars, filled as pieces go in.
export default function Tape({ total, budget }) {
  const over = total > budget
  const max = Math.max(budget, total) || 1
  const budgetPct = (budget / max) * 100
  const fillPct = (Math.min(total, budget) / max) * 100
  const overPct = over ? ((total - budget) / max) * 100 : 0
  const ticks = 40
  const labels = [0, 0.25, 0.5, 0.75, 1]
  return (
    <div className={'tape' + (over ? ' is-over' : '')}>
      <div className="tape-head">
        <span className="tape-total num">{money(total)}</span>
        <span className={'tape-left num' + (over ? ' over' : '')}>
          {over ? `${money(total - budget)} over budget` : `${money(budget - total)} left of ${money(budget)}`}
        </span>
      </div>
      <div className="tape-body" role="meter" aria-valuemin={0} aria-valuemax={budget} aria-valuenow={total} aria-label="Budget used">
        <div className="tape-fill" style={{ width: fillPct + '%' }} />
        {over && <div className="tape-over" style={{ left: budgetPct + '%', width: overPct + '%' }} />}
        <svg className="tape-ticks" preserveAspectRatio="none" viewBox="0 0 400 22" aria-hidden="true">
          {Array.from({ length: ticks + 1 }, (_, i) => {
            const x = (i / ticks) * 400
            const major = i % 10 === 0, mid = i % 5 === 0
            return <line key={i} x1={x} x2={x} y1={0} y2={major ? 12 : mid ? 8 : 4} />
          })}
        </svg>
        {over && <div className="tape-budget-mark" style={{ left: budgetPct + '%' }} />}
      </div>
      <div className="tape-scale num" aria-hidden="true">
        {labels.map((f) => (
          <span key={f} style={{ left: f * 100 + '%' }}>{compact(max * f)}</span>
        ))}
      </div>
    </div>
  )
}

function compact(n) {
  if (n >= 1000) return '$' + (Math.round(n / 100) / 10).toString().replace(/\.0$/, '') + 'k'
  return '$' + Math.round(n)
}
