import React, { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ShoppingBag, X, Copy, Check } from 'lucide-react'
import { money, storeById } from '../lib/catalog.js'
import { orderSummary } from '../lib/orders.js'
import { api } from '../lib/string.js'
import { cartLink } from '../lib/permalink.js'
import Thumb from './Thumb.jsx'
import BiltDemo from './BiltDemo.jsx'
import { profile } from '../lib/rooms.js'

function AgentCard({ sum, budget, onChange }) {
  const [limit, setLimit] = useState(budget)
  const [rate, setRate] = useState(1)
  const [enabled, setEnabled] = useState(true)
  const [expiry, setExpiry] = useState(() => Date.now() + 48 * 3600000)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(t)
  }, [])
  const approved = enabled && limit >= sum.total && expiry > now
  useEffect(() => onChange(approved), [approved])
  return (
    <details className="agent">
      <summary>
        Bilt agent card <span>Concept only</span>
      </summary>
      <div className="agent-face">
        <div className="row">
          <b>Bilt</b>
          <span>MOVE-IN &nbsp; / &nbsp; PREVIEW</span>
        </div>
        <span>{sum.orders.map((o) => storeById[o.store].name).join(' + ')} · Furniture</span>
        <div className="row">
          <strong>{Math.floor(sum.merchandise * rate).toLocaleString()} proposed pts</strong>
          <span>{approved ? 'Within limit' : enabled ? 'Over limit or expired' : 'Paused'}</span>
        </div>
      </div>
      <p>
        Illustrative points on merchandise. In this proposal, an AI provider could match a store’s points for using
        its model. The card, points and sponsor match are a design proposal.
      </p>
      <div className="size-grid dates">
        <label>
          Cart limit ($)
          <input type="number" min="0" step="any" value={limit} onChange={(e) => setLimit(+e.target.value)} />
        </label>
        <label>
          Example sponsor
          <select value={rate} onChange={(e) => setRate(+e.target.value)}>
            <option value="1">Merchant · 1×</option>
            <option value="2">Merchant + AI provider · 2×</option>
          </select>
        </label>
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => {
            setEnabled(e.target.checked)
            setExpiry(Date.now() + 48 * 3600000)
          }}
        />
        Allow this exact list for 48 hours
      </label>
      <p>
        Applies to this review only. These settings gate cart preparation in Plumb. Only you can complete a
        purchase.
      </p>
    </details>
  )
}
function StoreCart({ order, state, allowLink, approved }) {
  const { store, lines } = order
  const direct =
    allowLink &&
    store === 'nathan' &&
    !state?.pending &&
    !state?.result &&
    lines.length <= 16 &&
    lines.every(({ product }) => /^\d{8,18}$/.test(product.variantId))
      ? cartLink(lines.map(({ product }) => product))
      : null
  const [copied, copy] = useState(false)
  const [expired, expire] = useState(false)
  const result = state?.result
  useEffect(() => {
    expire(false)
    if (!result?.expiresAt) return
    const t = setTimeout(() => expire(true), Math.max(0, Date.parse(result.expiresAt) - Date.now()))
    return () => clearTimeout(t)
  }, [result])
  const [copyFailed, failed] = useState(false)
  const list = lines
    .map(({ product: p }) => p.name + ' · ' + p.sku + ' · ' + money(p.price, true) + ' ' + p.url)
    .join('\n')
  return (
    <section className="cart-store">
      <div className="row">
        <h3 className="h-md">{storeById[store].name}</h3>
        <button
          className="link-btn"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(list)
              copy(true)
            } catch {
              failed(true)
            }
          }}
        >
          {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy list'}
        </button>
      </div>
      {copyFailed && <textarea readOnly value={list} onFocus={(e) => e.target.select()} />}
      {lines.map(({ uid, product: p }) => {
        const status = result?.items?.find((item) => item.sku === p.sku)
        return (
          <div className="cart-line" key={uid}>
            <Thumb product={p} size="s" />
            <div>
              <a href={p.url} target="_blank" rel="noreferrer">
                {p.name}
                <ArrowUpRight size={13} />
              </a>
              <small>
                {status?.verified
                  ? status.priceMatched
                    ? 'In cart · price checked'
                    : 'In cart · check price'
                  : status?.reason || p.sku}
              </small>
            </div>
            <span>{money(p.price, true)}</span>
          </div>
        )
      })}
      {direct && (
        <div className="notice">
          <a className="btn" href={direct} target="_blank" rel="noreferrer">
            Load cart at Nathan James ↗
          </a>
          <p>Opens the retailer with these pieces. Check current prices and any items already in your bag.</p>
        </div>
      )}
      {state && (
        <div className="notice" aria-live="polite">
          {state.pending ? (
            <p>
              {state.message}{' '}
              {state.watch && (
                <a href={state.watch} target="_blank" rel="noreferrer">
                  Watch browser ↗
                </a>
              )}
            </p>
          ) : null}
          {state.error && <p>{state.error}</p>}
          {result?.deliveryQuote && <p>{result.deliveryQuote.text}</p>}
          {result?.warnings?.map((w) => (
            <p key={w}>{w}</p>
          ))}
          {approved &&
            result?.url &&
            (expired ? (
              <p>Session expired. Prepare a new cart.</p>
            ) : (
              <a className="btn" href={result.url} target="_blank" rel="noreferrer">
                {result.store === 'nathan'
                  ? 'Load cart at Nathan James'
                  : result.status === 'partial'
                    ? 'Review partial cart'
                    : 'Review cart'}{' '}
                ↗
              </a>
            ))}
        </div>
      )}
    </section>
  )
}
export default function Checkout({ lines, brief, live, user, onClose, status }) {
  const sum = orderSummary(lines, brief.zip)
  const [ok, setOK] = useState(sum.total <= brief.budget)
  const [states, setStates] = useState({})
  const pending = Object.values(states).some((s) => s.pending)
  const ref = useRef(null)
  const dialog = useRef(null)
  useEffect(() => {
    dialog.current.showModal()
    return () => ref.current?.abort()
  }, [])
  const start = async () => {
    if (!user) {
      dialog.current.close()
      onClose()
      profile()
      return
    }
    const ctrl = new AbortController()
    ref.current = ctrl
    setStates({})
    await Promise.all(
      sum.orders.map(async ({ store, lines }) => {
        const update = (patch) => setStates((s) => ({ ...s, [store]: { ...s[store], ...patch } }))
        update({ pending: true, message: 'Requesting private browser…' })
        try {
          const response = await api(
            'cart',
            {
              store,
              zip: brief.zip,
              lines: lines.map(({ product: { store, sku, name, kind, dims, url, price, variantId } }) => ({
                product: { store, sku, name, kind, dims, url, price, variantId },
                requestedSize: brief.sizes?.[kind] || undefined,
                qty: 1,
              })),
            },
            ctrl.signal,
          )
          const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
          let buffer = '',
            finished = false
          while (true) {
            const { value, done } = await reader.read()
            if (done) break
            buffer += value
            const rows = buffer.split('\n')
            buffer = rows.pop()
            for (const row of rows) {
              const event = JSON.parse(row)
              if (event.result || event.error) finished = true
              update(event)
            }
          }
          if (!finished) throw Error('The retailer did not return a cart.')
        } catch (e) {
          update({ error: e.name === 'AbortError' ? 'Stopped. No order placed.' : e.message })
        } finally {
          update({ pending: false })
        }
      }),
    )
  }
  return (
    <dialog ref={dialog} className="checkout-dialog" onCancel={onClose}>
      <div className="row">
        <h2>Review your room</h2>
        <button className="icon-btn" aria-label="Close" onClick={onClose}>
          <X />
        </button>
      </div>
      <p className="muted">
        {lines.length} pieces · {brief.zip ? 'ZIP ' + brief.zip : 'US delivery'} · Confirm{' '}
        {brief.deliveryFrom || brief.deliveryBy
          ? [brief.deliveryFrom, brief.deliveryBy].filter(Boolean).join(' – ') + ' delivery'
          : 'delivery dates'}{' '}
        at each store.
      </p>
      {sum.orders.map((o) => (
        <StoreCart
          approved={ok}
          allowLink={ok && (!live || !user || states[o.store]?.error)}
          order={o}
          state={states[o.store]}
          key={o.store}
        />
      ))}
      <div className="row small">
        <span>Delivery estimate</span>
        {money(sum.delivery, true)}
      </div>
      <div className="row small">
        <span>Tax estimate</span>
        {money(sum.tax, true)}
      </div>
      <div className="row">
        <b>Estimated total</b>
        <b>{money(sum.total, true)}</b>
      </div>
      <AgentCard sum={sum} budget={brief.budget} onChange={setOK} />
      <BiltDemo user={user} status={status} lines={lines} approved={ok} />
      {!ok && (
        <p className="form-error">Cart preparation paused. Check your Bilt preview limit or edit your list.</p>
      )}
      <p className="small muted">
        {live
          ? 'String checks private carts. Remote views expire in five minutes and may be recorded. Never sign in or pay in remote views. Complete purchases only on retailer sites.'
          : 'Live browser sessions require a connected String server. Use the product links to shop directly.'}
      </p>
      {live &&
        (pending ? (
          <button className="btn btn-block" onClick={() => ref.current.abort()}>
            Stop preparing carts
          </button>
        ) : (
          <button className="btn btn-primary btn-block btn-lg" disabled={!ok} onClick={start}>
            <ShoppingBag size={16} />
            {!user
              ? 'Sign in to prepare carts'
              : Object.keys(states).length
                ? 'Prepare fresh carts'
                : 'Add all to retailer carts'}
          </button>
        ))}
    </dialog>
  )
}
