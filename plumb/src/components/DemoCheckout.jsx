import React, { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { money, storeById } from '../lib/catalog.js'

export default function DemoCheckout({ orders, total, provider, initialOpen = false, onDone }) {
  const [step, setStep] = useState(initialOpen ? 'review' : 'closed')
  const [completed, setCompleted] = useState(0)
  const pointsFor = order => Math.floor(order.lines.reduce((sum, line) => sum + Math.round(line.product.price * 100), 0) / 100)
  const points = orders.reduce((sum, order) => sum + pointsFor(order), 0)
  useEffect(() => {
    if (step !== 'processing') return
    const timer = setTimeout(() => {
      if (completed < orders.length) setCompleted(completed + 1)
      else setStep('complete')
    }, 650)
    return () => clearTimeout(timer)
  }, [step, completed, orders.length])

  if (step === 'closed') return null

  return <section className="demo-checkout" aria-label="Checkout details">
    <div className="row"><h3 className="h-md">{provider ? provider + ' Checkout' : 'One checkout. Your whole room.'}</h3></div>
    <p className="small muted">No payment is charged and no retailer orders are placed.</p>
    {provider === 'Bilt' && <section className="checkout-rewards" aria-label="Points estimate">
      <span>Points estimate</span>
      <strong>+{points.toLocaleString('en-US')} pts</strong>
      <small>1 point per $1 of furniture, rounded down per retailer. Excludes tax and delivery. No rewards are issued.</small>
    </section>}
    {step === 'review' && <>
      <div className="demo-payment">
        <label>Name on card<input aria-label="Cardholder" value="Alex Morgan" readOnly /></label>
        <label>Card number<input aria-label="Card number" value="4242 4242 4242 4242" readOnly /></label>
        <div className="demo-payment-row">
          <label>Expiry<input aria-label="Expiry" value="12 / 30" readOnly /></label>
          <label>Security code<input aria-label="Security code" value="123" readOnly /></label>
        </div>
      </div>
      <button className="btn btn-primary btn-block btn-lg" disabled={!orders.length} onClick={() => { setCompleted(0); setStep('processing') }}>
        Complete checkout · {money(total, true)}
      </button>
      <button className="link-btn" onClick={() => setStep('closed')}>Back to retailer checkout</button>
    </>}
    {step !== 'review' && <div aria-live="polite" role="status">
      <h4>{step === 'complete' ? (provider ? 'Bilt checkout complete' : 'Checkout complete') : 'Preparing your checkout…'}</h4>
      <div className="demo-order-list">{orders.map((order, index) => <div className="row" key={order.store}>
        <div><strong>{storeById[order.store].name}</strong><small>{order.lines.length} {order.lines.length === 1 ? 'piece' : 'pieces'} · {index < completed ? 'Reference · ROOM-' + order.store.toUpperCase() : 'Preparing checkout'}</small></div>
        {index < completed && <div className="checkout-store-rewards">
          {provider === 'Bilt' && <span>+{pointsFor(order).toLocaleString('en-US')} pts</span>}
          <Check size={18} aria-label="Complete" />
        </div>}
      </div>)}</div>
      {step === 'complete' && <>
        <p className="small">{orders.length} {orders.length === 1 ? 'retailer' : 'retailers'} · Estimated total: {money(total, true)}.</p>
        <button className="btn btn-block" onClick={() => onDone ? onDone({ provider: provider || 'Retailers', points }) : setStep('closed')}>Done</button>
      </>}
    </div>}
  </section>
}
