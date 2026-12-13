import React, { useEffect, useState } from 'react'
import Logo from './Logo.jsx'
import { api } from '../lib/string.js'
import { money } from '../lib/catalog.js'
export default function BiltReturn({ user, onBack, account }) {
  const [result, setResult] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const attempt = new URLSearchParams(location.search).get('attempt')
  async function check() {
    setBusy(true); setError('')
    try { setResult(await api('hosted/status?attempt=' + encodeURIComponent(attempt || ''))) }
    catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  useEffect(() => { if (user) check() }, [user?.id])
  const complete = result?.status === 'COMPLETED'
  return <div className="confirmation-page"><header className="topbar"><Logo />{account}<button className="link-btn" onClick={onBack}>Back to your room</button></header>
    <main className="confirmation-card"><span className="overline">Bilt staging checkout</span>
      <h1>{complete ? 'Checkout confirmed.' : 'Your Bilt checkout'}</h1>
      <p>No real funds move in staging. This does not place an order with any furniture retailer.</p>
      {!user && <p>Sign in to the same room.io account to verify your checkout.</p>}
      {busy && <p role="status">Checking the session directly with Bilt…</p>}
      {result && <>
        <p role="status">Bilt session: <strong>{result.status}</strong></p>
        {result.lines.map((line, i) => <div className="row" key={i}><span>{line.quantity} × {line.name}</span><span>{money(line.price * line.quantity, true)}</span></div>)}
        <div className="row"><strong>Furniture subtotal</strong><strong>{money(result.total, true)}</strong></div>
        <small>Tax and delivery are confirmed separately by each retailer.</small>
      </>}
      {error && <p role="alert">{error}</p>}
      {user && <button className="btn" disabled={busy} onClick={check}>Check Bilt status</button>}
      <button className="btn btn-primary" onClick={onBack}>Back to your room</button>
    </main></div>
}
