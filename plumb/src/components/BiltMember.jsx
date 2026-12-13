import React, { useEffect, useState } from 'react'
import { api } from '../lib/string.js'
import { profile } from '../lib/rooms.js'
export default function BiltMember({ user, configured }) {
  const [connected, setConnected] = useState(false), [busy, setBusy] = useState(false)
  const [benefits, setBenefits] = useState(null), [error, setError] = useState('')
  async function refresh() {
    if (!user) { profile(); return }
    setBusy(true); setError('')
    try {
      const status = await api('member/status'); setConnected(status.connected)
      if (status.connected) setBenefits(await api('member/benefits'))
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  useEffect(() => { if (user && configured) refresh(); else { setConnected(false); setBenefits(null) } }, [user?.id, configured])
  useEffect(() => {
    const receive = event => { if (event.origin === location.origin && event.data?.type === 'inlay-bilt-connected') refresh() }
    addEventListener('message', receive); return () => removeEventListener('message', receive)
  }, [user?.id])
  async function connect() {
    if (!user) { profile(); return }
    const popup = window.open('about:blank', 'inlay-bilt-connect', 'popup,width=620,height=760')
    setBusy(true); setError('')
    try {
      const result = await api('member/connect', {})
      const url = new URL(result.url)
      if (url.origin !== 'http://127.0.0.1:45454' || url.pathname !== '/connect') throw Error('Unexpected Bilt connection address.')
      if (!popup) throw Error('Allow the Bilt sign-in popup, then try again.')
      popup.location.replace(url.href)
    } catch (e) { popup?.close(); setError(e.message) } finally { setBusy(false) }
  }
  if (!configured) return null
  return <section className="bilt-member" aria-label="Bilt member benefits">
    <div className="row"><strong>Your Bilt benefits</strong><small>{connected ? 'Connected' : 'Optional'}</small></div>
    {benefits && <>
      <div className="row"><span>Bilt Points balance</span><strong>{benefits.points?.balance != null ? benefits.points.balance.toLocaleString('en-US') + ' pts' : 'See account details below'}</strong></div>
      {benefits.points?.text && <p className="small">{benefits.points.text}</p>}
      {benefits.offers.map((offer, i) => <p className="small" key={i}><strong>{offer.title}</strong>{offer.description ? ' · ' + offer.description : ''}</p>)}
      <small className="muted">Live account data from Bilt Member MCP. Offers remain subject to Bilt’s terms.</small>
    </>}
    <button className="btn btn-block" disabled={busy} onClick={connected ? refresh : connect}>{busy ? 'Loading Bilt…' : connected ? 'Refresh Bilt benefits' : 'Connect Bilt'}</button>
    {!connected && <p className="small muted">Uses your own Bilt account. For the hackathon, run <code>npm run bilt:connect</code> on this computer before connecting.</p>}
    {connected && <button className="link-btn" onClick={async () => { await api('member/disconnect', {}); setConnected(false); setBenefits(null) }}>Disconnect Bilt</button>}
    {error && <p role="alert" className="form-error">{error}</p>}
  </section>
}
