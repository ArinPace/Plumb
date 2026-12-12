import React, { useEffect, useRef, useState } from 'react'
import { storeById, money } from '../lib/catalog.js'
import { orderSummary } from '../lib/orders.js'
import { checkout, STRING_MODE } from '../lib/string.js'

const EMPTY = { name: '', street: '', unit: '', city: '', state: '', zip: '', email: '' }
const SAMPLE = { name: 'Alex Rivera', street: '210 E 14th St', unit: 'Apt 4B', city: 'New York', state: 'NY', zip: '10003', email: 'alex@example.com' }

function validate(d) {
  const e = {}
  if (!d.name.trim()) e.name = 'Enter the name for delivery.'
  if (!d.street.trim()) e.street = 'Enter a street address.'
  if (!d.city.trim()) e.city = 'Enter a city.'
  if (!/^[A-Za-z]{2}$/.test(d.state.trim())) e.state = 'Use the 2-letter state code.'
  if (!/^\d{5}$/.test(d.zip)) e.zip = 'ZIP codes are 5 digits.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim())) e.email = 'Enter an email for order updates.'
  return e
}

export default function Checkout({ lines: liveLines, tags: liveTags, brief, onClose, onComplete, savedDetails }) {
  // Freeze what's being ordered when the sheet opens, so the receipt survives the schedule updating.
  const [{ lines, tags }] = useState(() => ({ lines: liveLines, tags: liveTags }))
  const [phase, setPhase] = useState('review')
  const [details, setDetails] = useState(() => ({ ...EMPTY, ...savedDetails, zip: (savedDetails && savedDetails.zip) || brief.zip || '' }))
  const [errors, setErrors] = useState({})
  const [progress, setProgress] = useState({})
  const [placed, setPlaced] = useState([])
  const [failure, setFailure] = useState(null)
  const abortRef = useRef(null)
  const firstField = useRef(null)
  const sum = orderSummary(lines, details.zip || brief.zip)

  useEffect(() => {
    firstField.current && firstField.current.focus()
    const onKey = (e) => { if (e.key === 'Escape' && phase !== 'running') onClose(phase === 'done') }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [phase])

  useEffect(() => () => abortRef.current && abortRef.current.abort(), [])

  const field = (key, label, props = {}) => (
    <label className={'field' + (props.className ? ' ' + props.className : '')}>
      <span className="label">{label}</span>
      <input
        ref={key === 'name' ? firstField : undefined}
        value={details[key]}
        onChange={(e) => {
          setDetails({ ...details, [key]: props.transform ? props.transform(e.target.value) : e.target.value })
          if (errors[key]) setErrors({ ...errors, [key]: undefined })
        }}
        aria-invalid={!!errors[key]}
        autoComplete={props.autoComplete}
        inputMode={props.inputMode}
        maxLength={props.maxLength}
      />
      {errors[key] && <span className="field-error">{errors[key]}</span>}
    </label>
  )

  const start = async () => {
    const e = validate(details)
    setErrors(e)
    if (Object.keys(e).length) return
    setPhase('running')
    setFailure(null)
    const init = {}
    sum.orders.forEach((o) => (init[o.store] = { step: 0, total: 6, message: 'Waiting', status: 'running' }))
    setProgress(init)
    const ctrl = new AbortController()
    abortRef.current = ctrl
    try {
      const orders = sum.orders.map((o) => ({
        store: o.store,
        lines: o.lines.map((l) => ({ name: l.product.name, price: l.product.price, url: l.product.url, tag: tags[l.uid] })),
        total: o.total,
      }))
      const result = await checkout(orders, { ...details, cardLast4: '4242' }, (ev) => {
        setProgress((p) => ({ ...p, [ev.store]: { ...p[ev.store], ...ev } }))
      }, ctrl.signal)
      setPlaced(result)
      setPhase('done')
      onComplete(result, sum, details)
    } catch (err) {
      if (err.name === 'AbortError') return
      setFailure(err.message || 'String could not finish checking out.')
      setPhase('review')
    }
  }

  const overBy = sum.merchandise - brief.budget

  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-labelledby="checkout-title">
      <div className="sheet">
        <header className="sheet-head">
          <h2 id="checkout-title" className="h-lg">
            {phase === 'done' ? `${placed.length} ${placed.length === 1 ? 'order' : 'orders'} placed` : phase === 'running' ? `String is checking out at ${sum.orders.length} ${sum.orders.length === 1 ? 'store' : 'stores'}` : 'Place orders'}
          </h2>
          {phase !== 'running' && (
            <button className="btn btn-quiet" onClick={() => onClose(phase === 'done')}>
              {phase === 'done' ? 'Close' : 'Back to the room'}
            </button>
          )}
        </header>

        {phase === 'review' && (
          <div className="sheet-grid">
            <section className="orders" aria-label="Orders by store">
              <p className="muted">String places one order per store, all at once. You confirm once.</p>
              {sum.orders.map((o) => (
                <div key={o.store} className="order">
                  <div className="order-head">
                    <h3 className="h-sm">{storeById[o.store].name}</h3>
                    <span className="muted small">Arrives in about {o.lead} days</span>
                  </div>
                  <table className="order-table">
                    <tbody>
                      {o.lines.map((l) => (
                        <tr key={l.uid}>
                          <td className="tag-cell num">{tags[l.uid]}</td>
                          <td>{l.product.name}</td>
                          <td className="r num">{money(l.product.price)}</td>
                        </tr>
                      ))}
                      <tr className="sub"><td /><td>Delivery</td><td className="r num">{o.delivery ? money(o.delivery) : 'Free'}</td></tr>
                      <tr className="sub"><td /><td>Tax (est.)</td><td className="r num">{money(o.tax, true)}</td></tr>
                      <tr className="order-total"><td /><td>Order total</td><td className="r num">{money(o.total, true)}</td></tr>
                    </tbody>
                  </table>
                </div>
              ))}
            </section>

            <section className="pay" aria-label="Delivery and payment">
              <div className="pay-block">
                <div className="pay-head">
                  <h3 className="h-sm">Deliver to</h3>
                  <button type="button" className="link-btn" onClick={() => { setDetails({ ...SAMPLE }); setErrors({}) }}>Use a sample address</button>
                </div>
                <div className="form-grid">
                  {field('name', 'Full name', { className: 'span-2', autoComplete: 'name' })}
                  {field('street', 'Street address', { className: 'span-2', autoComplete: 'address-line1' })}
                  {field('unit', 'Apt, suite (optional)', { className: 'span-2', autoComplete: 'address-line2' })}
                  {field('city', 'City', { autoComplete: 'address-level2' })}
                  <div className="form-pair">
                    {field('state', 'State', { maxLength: 2, transform: (v) => v.toUpperCase(), autoComplete: 'address-level1' })}
                    {field('zip', 'ZIP', { maxLength: 5, inputMode: 'numeric', transform: (v) => v.replace(/\D/g, ''), autoComplete: 'postal-code' })}
                  </div>
                  {field('email', 'Email for order updates', { className: 'span-2', autoComplete: 'email', inputMode: 'email' })}
                </div>
              </div>

              <div className="pay-block">
                <h3 className="h-sm">Pay with</h3>
                <div className="card-row">
                  <span className="card-chip" aria-hidden="true" />
                  <span>
                    Card ending 4242
                    <span className="muted small block">Demo card. Nothing is charged.</span>
                  </span>
                </div>
              </div>

              <div className="pay-total">
                <div className="row"><span>Merchandise</span><span className="num">{money(sum.merchandise)}</span></div>
                <div className="row"><span>Delivery</span><span className="num">{money(sum.delivery)}</span></div>
                <div className="row"><span>Tax (est.)</span><span className="num">{money(sum.tax, true)}</span></div>
                <div className="row grand"><span>Total</span><span className="num">{money(sum.total, true)}</span></div>
                <p className={'budget-line' + (overBy > 0 ? ' over' : '')}>
                  {overBy > 0
                    ? `Merchandise is ${money(overBy)} over your ${money(brief.budget)} budget.`
                    : `Merchandise is ${money(-overBy)} under your ${money(brief.budget)} budget.`}
                </p>
              </div>

              {failure && <p className="form-error" role="alert">{failure} Nothing was ordered. Try again.</p>}

              <button className="btn btn-primary btn-block btn-lg" onClick={start}>
                Have String place {sum.orders.length} {sum.orders.length === 1 ? 'order' : 'orders'}
              </button>
              <p className="submit-note">
                {STRING_MODE === 'live' ? 'String will check out on each store’s site with these details.' : 'Demo mode: String simulates each store’s checkout. No order is sent.'}
              </p>
            </section>
          </div>
        )}

        {phase === 'running' && (
          <section className="agent-runs" aria-live="polite">
            {sum.orders.map((o) => {
              const p = progress[o.store] || { step: 0, total: 6, message: 'Waiting' }
              return (
                <div key={o.store} className={'agent-run' + (p.status === 'done' ? ' is-done' : '')}>
                  <div className="agent-run-head">
                    <span className="agent-store">{storeById[o.store].name}</span>
                    <span className="num muted small">{money(o.total, true)}</span>
                  </div>
                  <div className="steps" aria-hidden="true">
                    {Array.from({ length: p.total || 6 }, (_, i) => (
                      <span key={i} className={i < p.step ? 'on' : ''} />
                    ))}
                  </div>
                  <p className="agent-msg">{p.po ? `Confirmed. PO ${p.po}` : p.message}</p>
                </div>
              )
            })}
          </section>
        )}

        {phase === 'done' && (
          <section className="receipt">
            <table className="receipt-table">
              <thead>
                <tr>
                  <th scope="col">Store</th>
                  <th scope="col">PO</th>
                  <th scope="col" className="r">Items</th>
                  <th scope="col" className="r">Total</th>
                  <th scope="col" className="r">Arrives</th>
                </tr>
              </thead>
              <tbody>
                {sum.orders.map((o) => {
                  const p = placed.find((x) => x.store === o.store)
                  return (
                    <tr key={o.store}>
                      <td>{storeById[o.store].name}</td>
                      <td className="num">{p ? p.po : '—'}</td>
                      <td className="r num">{o.lines.length}</td>
                      <td className="r num">{money(o.total, true)}</td>
                      <td className="r num">~{o.lead} days</td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>All orders</td>
                  <td className="r num">{money(sum.total, true)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
            <p className="muted">
              Updates go to {details.email}.
              {STRING_MODE === 'demo' ? ' This was a demo run: no orders were sent and nothing was charged.' : ''}
            </p>
            <div className="receipt-actions">
              <button className="btn btn-primary" onClick={() => onClose(true)}>Back to the room</button>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
