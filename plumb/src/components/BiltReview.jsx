import React, { useId, useState } from 'react'
import { CreditCard, LockKeyhole, MapPin, UserRound, ChevronDown, ArrowUpRight, Sparkles } from 'lucide-react'
import { money, storeById } from '../lib/catalog.js'
import Thumb from './Thumb.jsx'

// Visual guest flow based on Bilt's public Checkout Studio, not a payment SDK.
// Fixed test values are never read, submitted, saved or sent to an agent.
export default function BiltReview({ orders, total, zip, onPay }) {
  const [showPoints, setShowPoints] = useState(false)
  const pointsId = useId()
  const examplePoints = orders.reduce((sum, order) => sum + Math.floor(order.merchandise), 0)
  const count = orders.reduce((sum, order) => sum + order.lines.length, 0)
  const subtotal = orders.reduce((sum, order) => sum + order.merchandise, 0)
  const delivery = orders.reduce((sum, order) => sum + order.delivery, 0)
  const tax = orders.reduce((sum, order) => sum + order.tax, 0)
  return <div className="bilt-review">
    <header className="bilt-review-brand"><span>Checkout with</span><strong>Bilt</strong><span className="bilt-review-guest">Guest checkout</span><button className="bilt-points-button" aria-expanded={showPoints} aria-controls={pointsId} onClick={() => setShowPoints(value => !value)}><Sparkles size={13} />Points</button></header>
    {showPoints && <section id={pointsId} className="bilt-points-example" aria-label="Example rewards"><span>Example rewards</span><strong>+{examplePoints.toLocaleString('en-US')} pts</strong><small>Illustrative 1 point per $1 of furniture, rounded down per retailer. Excludes tax and delivery. This is not a Bilt earning offer; no rewards are issued.</small></section>}
    <div><h4 className="bilt-review-title">Review and pay</h4><p className="small muted">Test details only. No payment is charged and no retailer orders are placed.</p></div>
    <section className="bilt-review-section" aria-label="Guest information">
      <h5>Guest info</h5>
      <div className="bilt-review-info"><UserRound size={19} /><div><strong>Alex Morgan</strong><span>alex@example.test · +1 (555) 010-0100</span></div></div>
    </section>
    <section className="bilt-review-section" aria-label="Delivery information">
      <h5>Delivery</h5>
      <div className="bilt-review-info"><MapPin size={19} /><div><strong>{zip ? 'Delivery ZIP ' + zip : 'Delivery address'}</strong><span>Confirm your street address and delivery date at each retailer.</span></div></div>
      <div className="bilt-delivery-stores">{orders.map(order => <div className="row" key={order.store}><span>{storeById[order.store].name}</span><span>{order.delivery ? money(order.delivery, true) + ' estimated' : 'Free delivery estimate'}</span></div>)}</div>
    </section>
    <section className="bilt-review-section" aria-label="Payment method">
      <h5>Payment method</h5>
      <div className="bilt-review-card"><CreditCard size={20} /><strong>Debit or credit card</strong><span>Visa · Mastercard · Amex</span></div>
      <div className="demo-payment">
        <label>Cardholder name<input aria-label="Cardholder" value="Alex Morgan" readOnly /></label>
        <label>Card number<input aria-label="Card number" value="4111 1111 1111 1111" readOnly /></label>
        <div className="demo-payment-row">
          <label>MM/YY<input aria-label="Expiry" value="03 / 30" readOnly /></label>
          <label>CVV<input aria-label="Security code" value="737" readOnly /></label>
        </div>
        <label>ZIP code<input aria-label="Billing ZIP code" value={zip || '10003'} readOnly /></label>
      </div>
      <p className="bilt-payment-note"><LockKeyhole size={13} />Fixed test card details · never submitted or stored</p>
    </section>
    <section className="bilt-review-section" aria-label="Order summary">
      <details className="bilt-review-items"><summary><span>{count} {count === 1 ? 'item' : 'items'} · Your room</span><ChevronDown size={16} /></summary>
        {orders.map(order => <div className="bilt-review-retailer" key={order.store}><strong>{storeById[order.store].name}</strong>{order.lines.map(({ uid, product }, index) => <div className="bilt-review-item" key={uid || index}><Thumb product={product} size="s" /><span>{product.name}</span><strong>{money(product.price, true)}</strong></div>)}</div>)}
      </details>
      <div className="bilt-review-totals">
        <div className="row"><span>Subtotal</span><span>{money(subtotal, true)}</span></div>
        <div className="row"><span>Delivery fee estimate</span><span>{money(delivery, true)}</span></div>
        <div className="row"><span>Tax estimate</span><span>{money(tax, true)}</span></div>
        <div className="row bilt-review-total"><strong>Estimated total</strong><strong>{money(total, true)}</strong></div>
      </div>
    </section>
    <section className="bilt-review-section bilt-review-terms" aria-label="Terms and conditions">
      <h5>Terms and conditions</h5>
      <p>Purchases are subject to each retailer’s delivery, return and refund policies. Final prices and availability are confirmed by the retailer.</p>
      <div><a href="https://www.bilt.com/terms" target="_blank" rel="noreferrer">Bilt Terms of Service <ArrowUpRight size={12} /></a><a href="https://www.bilt.com/privacy" target="_blank" rel="noreferrer">Privacy Policy <ArrowUpRight size={12} /></a></div>
    </section>
    <button className="btn btn-primary btn-block btn-lg" disabled={!orders.length} onClick={onPay}>Pay now · {money(total, true)}</button>
    <details className="bilt-member-explainer"><summary>Bilt member benefits</summary><p>Eligible members may see saved payment methods, Bilt Points, Bilt Credits and Bilt Cash in Bilt’s checkout. Available balances, redemption value and earned rewards come from Bilt and the merchant configuration. Guest checkout has no assumed points balance or earning rate.</p></details>
    <a className="bilt-review-source" href="https://developers.bilt.com/playground/" target="_blank" rel="noreferrer">Based on Bilt Checkout Studio <ArrowUpRight size={12} /></a>
  </div>
}
