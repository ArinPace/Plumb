import React from 'react'
import Thumb from './Thumb.jsx'
import { storeById, money, dimsText } from '../lib/catalog.js'
import { orderSummary } from '../lib/orders.js'

export default function Schedule({
  lines,
  tags,
  selected,
  onSelect,
  onRemove,
  onPlaceLine,
  onUnplace,
  hasPhoto,
  onFind,
  zip,
}) {
  if (!lines.length) {
    return (
      <div className="panel-body empty">
        <h3 className="h-md">Your list is empty</h3>
        <p className="muted">Choose a design or add a piece to track its size and estimated cost here.</p>
        <button className="btn btn-primary" onClick={onFind}>
          Find furniture
        </button>
      </div>
    )
  }
  const sum = orderSummary(lines, zip)
  return (
    <div className="panel-body schedule">
      <table className="ffe">
        <caption className="sr-only">Furniture schedule</caption>
        <thead>
          <tr>
            <th scope="col">Tag</th>
            <th scope="col">Item</th>
            <th scope="col" className="r">
              Cost
            </th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.uid} className={l.uid === selected ? 'is-selected' : ''} onClick={() => onSelect(l.uid)}>
              <td className="tag-cell num">{tags[l.uid]}</td>
              <td>
                <div className="item-cell">
                  <Thumb product={l.product} size="s" />
                  <div>
                    <div className="item-name">{l.product.name}</div>
                    <div className="item-meta">
                      {storeById[l.product.store].name}, {l.product.colorName}
                    </div>
                    <div className="item-meta num">{dimsText(l.product.dims)}</div>
                    {l.ordered && <div className="item-ordered num">Ordered, PO {l.ordered}</div>}
                    {hasPhoto && (
                      <div className="item-actions">
                        {l.placed ? (
                          <button
                            className="link-btn"
                            onClick={(e) => {
                              e.stopPropagation()
                              onUnplace(l.uid)
                            }}
                          >
                            Take out of room
                          </button>
                        ) : (
                          <button
                            className="link-btn strong"
                            onClick={(e) => {
                              e.stopPropagation()
                              onPlaceLine(l.uid)
                            }}
                          >
                            Place in room
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </td>
              <td className="r num">{money(l.product.price)}</td>
              <td className="act-cell">
                <button
                  className="x-btn"
                  aria-label={`Remove ${tags[l.uid]} from schedule`}
                  title="Remove from schedule"
                  onClick={(e) => {
                    e.stopPropagation()
                    onRemove(l.uid)
                  }}
                >
                  <svg viewBox="0 0 12 12" width="12" height="12">
                    <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.5" />
                  </svg>
                </button>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={2}>Merchandise</td>
            <td className="r num">{money(sum.merchandise)}</td>
            <td />
          </tr>
          <tr>
            <td colSpan={2}>
              Delivery, {sum.orders.length} {sum.orders.length === 1 ? 'store' : 'stores'} (est.)
            </td>
            <td className="r num">{money(sum.delivery)}</td>
            <td />
          </tr>
          <tr>
            <td colSpan={2}>Sales tax (est.)</td>
            <td className="r num">{money(sum.tax)}</td>
            <td />
          </tr>
          <tr className="grand">
            <td colSpan={2}>Total</td>
            <td className="r num">{money(sum.total)}</td>
            <td />
          </tr>
        </tfoot>
      </table>
      <p className="muted small">
        Estimated tax and delivery. Confirm totals and arrival dates with the retailer.
      </p>
    </div>
  )
}
