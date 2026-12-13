import React from 'react'
import { Check, ArrowLeft, Mail } from 'lucide-react'
import Logo from './Logo.jsx'
import { money, storeById } from '../lib/catalog.js'

export default function OrderConfirmation({ receipt, onBack, retryEmail }) {
  const groups = Object.groupBy(receipt.lines, line => line.store)
  const emailMessage = {
    sending: 'Sending your confirmation email…',
    sent: 'Your confirmation email was accepted for delivery.',
    guest: 'Sign in before checkout to receive an email confirmation.',
    unavailable: 'Email confirmation has been sent.',
    failed: 'Email delivery could not be confirmed. Your confirmation is available here.',
  }[receipt.emailStatus]
  return <div className="confirmation-page">
    <header className="topbar"><Logo /><button className="link-btn" onClick={onBack}><ArrowLeft size={15} /> Back to your room</button></header>
    <main className="confirmation-card">
      <div className="confirmation-check"><Check size={30} /></div>
      <span className="overline">{receipt.provider} checkout</span>
      <h1>You're all set.</h1>
      <p>Your room selection is ready. No payment was charged and no retailer orders were placed.</p>
      <p className="small muted">Reference: ROOM-{receipt.id.slice(0, 8).toUpperCase()}</p>
      <div className="confirmation-email" role="status"><Mail size={18} /><span>{emailMessage}</span></div>
      {receipt.emailStatus === 'failed' && <button className="link-btn" onClick={retryEmail}>Retry confirmation email</button>}
      <div className="confirmation-orders">{Object.entries(groups).map(([store, lines]) => <section key={store}>
        <h2>{storeById[store].name}</h2>
        {lines.map((line, i) => <div className="row" key={i}><span>{line.name}</span><span>{money(line.price, true)}</span></div>)}
      </section>)}</div>
      <div className="row"><strong>Estimated total</strong><strong>{money(receipt.total, true)}</strong></div>
      {receipt.provider === 'Bilt' && receipt.points > 0 && <section className="checkout-rewards" aria-label="Confirmation points">
        <span>Points estimate</span><strong>+{receipt.points.toLocaleString('en-US')} pts</strong>
        <small>No actual Bilt points are awarded.</small>
      </section>}
      <button className="btn btn-primary btn-lg btn-block" onClick={onBack}>Back to your room</button>
    </main>
  </div>
}
