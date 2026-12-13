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

  return <section className="demo-checkout" aria-label="Simulated checkout">
    <div className="row"><h3 className="h-md">{provider ? provider + ' Checkout' : 'One checkout. Your whole room.'}</h3></div>
    <p className="small muted">{provider ? 'An independent Bilt checkout simulation.' : 'A preview of buying from every retailer in one step.'} Uses test details only. No payment is charged and no orders are placed.</p>
    {provider === 'Bilt' && <section className="checkout-rewards" aria-label="Points preview">
      <span>{step === 'complete' ? 'Simulated points earned' : 'Points preview'}</span>
      <strong>+{points.toLocaleString('en-US')} pts</strong>
      <small>Illustrative 1 point per $1 of furniture, rounded down per retailer. Excludes tax and delivery. No actual Bilt points are awarded.</small>
    </section>}
    {step === 'review' && <>
      <div className="demo-payment">
        <label>Name on card<input aria-label="Demo cardholder" value="Demo Shopper" readOnly /></label>
        <label>Test card number<input aria-label="Demo card number" value="4242 4242 4242 4242" readOnly /></label>
        <div className="demo-payment-row">
          <label>Expiry<input aria-label="Demo expiry" value="12 / 30" readOnly /></label>
          <label>Security code<input aria-label="Demo security code" value="123" readOnly /></label>
        </div>
      </div>
      <p className="small muted">Test payment details are filled in for this preview.</p>
      <button className="btn btn-primary btn-block btn-lg" disabled={!orders.length} onClick={() => { setCompleted(0); setStep('processing') }}>
        Simulate purchase · {money(total, true)}
      </button>
      <button className="link-btn" onClick={() => setStep('closed')}>Back to retailer checkout</button>
    </>}
    {step !== 'review' && <div aria-live="polite" role="status">
      <h4>{step === 'complete' ? (provider ? 'Bilt simulated purchase complete' : 'Simulated purchase complete') : 'Simulating your purchase…'}</h4>
      <div className="demo-order-list">{orders.map((order, index) => <div className="row" key={order.store}>
        <div><strong>{storeById[order.store].name}</strong><small>{order.lines.length} {order.lines.length === 1 ? 'piece' : 'pieces'} · {index < completed ? 'Simulated confirmation · PREVIEW-' + order.store.toUpperCase() : 'Waiting for simulation'}</small></div>
        {index < completed && <div className="checkout-store-rewards">
          {provider === 'Bilt' && <span>+{pointsFor(order).toLocaleString('en-US')} pts</span>}
          <Check size={18} aria-label="Simulation complete" />
        </div>}
      </div>)}</div>
      {step === 'complete' && <>
        <p className="small">All {orders.length} retailer {orders.length === 1 ? 'checkout' : 'checkouts'} simulated. Estimated total: {money(total, true)}. No real purchase was made.</p>
        <button className="btn btn-block" onClick={() => onDone ? onDone({ provider: provider || 'Retailers', points }) : setStep('closed')}>Done</button>
      </>}
    </div>}
  </section>
}
