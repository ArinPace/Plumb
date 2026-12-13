import React, { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, X, Copy, Check } from 'lucide-react'
import { money, storeById, CART_STORES } from '../lib/catalog.js'
import { orderSummary } from '../lib/orders.js'
import { api } from '../lib/string.js'
import { cartLink } from '../lib/permalink.js'
import Thumb from './Thumb.jsx'
import BiltCheckout from './BiltCheckout.jsx'
import DemoCheckout from './DemoCheckout.jsx'
import { profile } from '../lib/rooms.js'

function StoreCart({ order, state, allowLink }) {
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
      {store === 'target' && <p className="small muted">Open each Target item above to choose delivery and add it to your cart.</p>}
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
          {result?.url &&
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
export default function Checkout({ lines, brief, live, user, onClose, status, onComplete }) {
  const sum = orderSummary(lines, brief.zip)
  const automated = sum.orders.filter(order => CART_STORES.includes(order.store))
  const [states, setStates] = useState({})
  const [retailerCheckout, showRetailerCheckout] = useState(false)
  const [biltDemo, setBiltDemo] = useState(0)
  const pending = Object.values(states).some((s) => s.pending)
  const ref = useRef(null)
  const dialog = useRef(null)
  useEffect(() => {
    dialog.current.showModal()
    return () => ref.current?.abort()
  }, [])
  const start = async () => {
    if (ref.current) return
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
      automated.map(async ({ store, lines }) => {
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
        {lines.length} {lines.length === 1 ? 'piece' : 'pieces'} · {brief.zip ? 'ZIP ' + brief.zip : 'US delivery'} · Confirm{' '}
        {brief.deliveryFrom || brief.deliveryBy
          ? [brief.deliveryFrom, brief.deliveryBy].filter(Boolean).join(' – ') + ' delivery'
          : 'delivery dates'}{' '}
        at each store.
      </p>
      {sum.orders.map((o) => (
        <StoreCart
          allowLink={!live || !user || states[o.store]?.error}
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
      <div className="checkout-options">
        <div className="regular-checkout">
          <button className="btn btn-primary btn-block btn-lg" disabled={pending || !lines.length}
            aria-expanded={retailerCheckout} aria-controls="retailer-checkout-links" onClick={() => {
              showRetailerCheckout(true)
              if (live && automated.length && !ref.current) start()
            }}>
            {pending ? 'Preparing all carts…' : ref.current ? 'View retailer checkouts' : 'Checkout'}
          </button>
          <small className="muted">One step to prepare carts. Pay at each store.</small>
        </div>
        <BiltCheckout user={user} status={status} lines={lines} onDemo={() => setBiltDemo(n => n + 1)} />
      </div>
      <DemoCheckout zip={brief.zip} key={biltDemo} orders={sum.orders} total={sum.total} provider={biltDemo ? 'Bilt' : undefined} initialOpen={!!biltDemo} onDone={onComplete} />
      {retailerCheckout && <section id="retailer-checkout-links" className="retailer-checkout-links" aria-label="Retailer checkout">
        <p className="small muted" role="status">{pending
          ? 'Preparing supported stores together. Cart results appear beside each retailer above.'
          : 'Review cart results above. Use the links below when a store needs manual checkout. Product links do not add items automatically.'}</p>
        {sum.orders.map(({ store, lines: storeLines }) => {
          if (states[store]?.pending || (states[store]?.result?.status === 'ready' && states[store]?.result?.url)) return null
          const direct = store === 'nathan' && storeLines.length <= 16 &&
            storeLines.every(({ product }) => /^\d{8,18}$/.test(product.variantId))
            ? cartLink(storeLines.map(({ product }) => product)) : null
          return <div key={store}>
            <h3 className="h-md">{storeById[store].name}</h3>
            {direct ? <a className="btn" href={direct} target="_blank" rel="noreferrer">Open retailer cart ↗</a>
              : [...new Map(storeLines.map(({ product }) => [product.url, product])).values()].map(product =>
                <a key={product.url} href={product.url} target="_blank" rel="noreferrer">{product.name} <ArrowUpRight size={13} /></a>)}
          </div>
        })}
      </section>}
      <p className="small muted">
        {live
          ? 'String checks private carts. Remote views expire in five minutes and may be recorded. Never sign in or pay in remote views. Complete purchases only on retailer sites.'
          : 'Live browser sessions require a connected String server. Use the product links to shop directly.'}
      </p>
      {pending && <button className="btn btn-block" onClick={() => ref.current?.abort()}>
        Stop preparing carts
      </button>}
    </dialog>
  )
}
