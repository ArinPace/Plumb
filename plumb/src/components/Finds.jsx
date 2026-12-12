import { PIECE_MIME } from '../lib/dnd.js'
import React, { useMemo, useState } from 'react'
import Thumb from './Thumb.jsx'
import { KINDS, storeById, money, dimsText, roomById } from '../lib/catalog.js'

export default function Finds({
  brief,
  run,
  results,
  searching,
  lines,
  hasPhoto,
  swap,
  onCancelSwap,
  onSwapIn,
  onPlace,
  onEditBrief,
  tags,
}) {
  const [filter, setFilter] = useState('all')
  const [showLog, setShowLog] = useState(false)

  const counts = useMemo(() => {
    const c = {}
    for (const l of lines) c[l.product.id] = (c[l.product.id] || 0) + 1
    return c
  }, [lines])

  if (!results && !searching) {
    return (
      <div className="panel-body empty">
        <h3 className="h-md">Nothing searched yet</h3>
        <p className="muted">Choose the pieces you need in Brief, then generate designs for your space.</p>
        <button className="btn btn-primary" onClick={onEditBrief}>
          Write the brief
        </button>
      </div>
    )
  }

  const swapKind = swap && swap.kind
  const ranked = results ? results.ranked : []
  const kinds = Object.keys(KINDS).filter((k) => ranked.some((r) => r.product.kind === k))
  const activeFilter = swapKind || filter
  const shown = activeFilter === 'all' ? ranked : ranked.filter((r) => r.product.kind === activeFilter)
  const doneCount = Object.values(run).filter((r) => r.status !== 'running').length
  const keptTotal = Object.values(run).reduce((s, r) => s + (r.kept || 0), 0)

  return (
    <div className="panel-body finds">
      <section className="runlog" aria-live="polite">
        {searching || showLog ? (
          <>
            <div className="runlog-head">
              <h3 className="h-sm">
                {searching ? `String is searching ${Object.keys(run).length} stores` : 'Search log'}
              </h3>
              {!searching && (
                <button className="link-btn" onClick={() => setShowLog(false)}>
                  Hide
                </button>
              )}
            </div>
            <ul className="runlog-list">
              {Object.entries(run).map(([storeId, r]) => (
                <li key={storeId} className={'run-' + r.status}>
                  <span className="run-dot" aria-hidden="true" />
                  <span className="run-store">{storeById[storeId] ? storeById[storeId].name : storeId}</span>
                  <span className="run-msg">{r.message}</span>
                </li>
              ))}
            </ul>
            {searching && (
              <p className="muted small num">
                {doneCount} of {Object.keys(run).length} stores done
              </p>
            )}
          </>
        ) : (
          results && (
            <p className="runlog-summary">
              {results.live ? 'String checked' : 'Previewed'} {Object.keys(run).length}{' '}
              {Object.keys(run).length === 1 ? 'store' : 'stores'} in {(results.ms / 1000).toFixed(1)} s and kept{' '}
              {keptTotal || ranked.length} pieces.{' '}
              <button className="link-btn" onClick={() => setShowLog(true)}>
                Show log
              </button>
            </p>
          )
        )}
      </section>

      {!!results?.targetLinks?.length && <details className="target-links">
        <summary>More furniture at Target</summary>
        <p>Check these listings at Target for current prices, dimensions and availability.</p>
        <ul>{results.targetLinks.map(item => <li key={item.url}><a href={item.url} target="_blank" rel="noreferrer">{item.name} ↗</a></li>)}</ul>
      </details>}
      {results && !ranked.length && (
        <div className="empty">
          <h3 className="h-md">Nothing fits that brief</h3>
          <p className="muted">Try a larger budget, another style, or more stores.</p>
          <button className="btn" onClick={onEditBrief}>
            Edit the brief
          </button>
        </div>
      )}

      {swap && (
        <div className="swap-banner" role="status">
          <span>
            Swapping <strong>{tags[swap.uid]}</strong>. Pick another {KINDS[swap.kind].label.toLowerCase()}.
          </span>
          <button className="link-btn" onClick={onCancelSwap}>
            Cancel
          </button>
        </div>
      )}

      {ranked.length > 0 && (
        <section className="results">
          {!swap && (
            <div className="filter-row" role="tablist" aria-label="Filter by piece">
              <button
                role="tab"
                aria-selected={filter === 'all'}
                className={'filter' + (filter === 'all' ? ' on' : '')}
                onClick={() => setFilter('all')}
              >
                All <span className="num">{ranked.length}</span>
              </button>
              {kinds.map((k) => (
                <button
                  key={k}
                  role="tab"
                  aria-selected={filter === k}
                  className={'filter' + (filter === k ? ' on' : '')}
                  onClick={() => setFilter(k)}
                >
                  {KINDS[k].plural}{' '}
                  <span className="num">{ranked.filter((r) => r.product.kind === k).length}</span>
                </button>
              ))}
            </div>
          )}
          <ul className="result-list">
            {shown.map((r) => {
              const p = r.product
              const n = counts[p.id] || 0
              return (
                <li
                  key={p.id}
                  className={'result' + (hasPhoto && !swap ? ' is-draggable' : '')}
                  draggable={hasPhoto && !swap}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(PIECE_MIME, JSON.stringify(p))
                    e.dataTransfer.effectAllowed = 'copy'
                  }}
                  title={hasPhoto && !swap ? 'Drag into the room, or use Place in room' : undefined}
                >
                  <Thumb product={p} />
                  <div className="result-main">
                    <div className="result-top">
                      <span className="result-name">{p.name}</span>
                      <span className="result-price num">{money(p.price)}</span>
                    </div>
                    <div className="result-meta">
                      {storeById[p.store].name}, {p.colorName}
                    </div>
                    <div className="result-dims num">{dimsText(p.dims)}</div>
                    {r.reasons.length > 0 && (
                      <ul className="reasons">
                        {r.reasons.slice(0, 3).map((x) => (
                          <li key={x} className={x.includes('over your') ? 'warn' : ''}>
                            {x}
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="result-actions">
                      {swap ? (
                        p.id === swap.productId ? (
                          <button className="btn btn-sm" disabled>
                            Current
                          </button>
                        ) : (
                          <button className="btn btn-primary btn-sm" onClick={() => onSwapIn(p)}>
                            Swap this in
                          </button>
                        )
                      ) : (
                        <button className="btn btn-sm" onClick={() => onPlace(p)}>
                          {hasPhoto ? 'Place in room' : 'Add to list'}
                        </button>
                      )}
                      {n > 0 && !swap && <span className="in-schedule">On list{n > 1 ? ` ×${n}` : ''}</span>}
                      {!p.sample && (
                        <a className="store-link" href={p.url} target="_blank" rel="noreferrer noopener">
                          {storeById[p.store].domain}
                        </a>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
          {ranked.some((r) => r.product.sample) && (
            <p className="sample-note">
              Listings in demo mode are sample data for illustration. Prices and products are not live.
            </p>
          )}
        </section>
      )}
    </div>
  )
}
