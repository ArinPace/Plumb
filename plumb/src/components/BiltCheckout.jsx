import React, { useRef, useState } from 'react'
import { api } from '../lib/string.js'
import { profile } from '../lib/rooms.js'
import collection from '../lib/collection.json'

const prices = new Map(collection.map((product) => [product.id, product.price]))

export default function BiltCheckout({ status, lines, user, onDemo }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const attempt = useRef(null)
  const supported = lines.length > 0 && lines.every(({ product }) => prices.get(product.id) === product.price)

  async function openCheckout() {
    if (pending) return
    if (!user) { profile(); return }
    setPending(true)
    setError('')
    try {
      const items = lines.map(({ product }) => product.id)
      const key = JSON.stringify([user.id, items])
      if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() }
      const { url } = await api('hosted', { attemptId: attempt.current.id, items })
      const page = new URL(url)
      if (page.origin !== 'https://staging.biltrewards.com' || !page.pathname.startsWith('/checkout/'))
        throw Error('Bilt returned an unexpected checkout address.')
      window.location.assign(page.href)
    } catch (e) {
      if (e.message.includes('new staging')) attempt.current = null
      setError(e.message)
    } finally {
      setPending(false)
    }
  }

  return <section className="bilt-checkout" aria-label="Bilt Checkout">
    <button className="btn btn-block btn-lg"
      disabled={pending || !lines.length || (status?.hosted && !supported)} onClick={status?.hosted ? openCheckout : onDemo}>
      {pending ? 'Opening checkout…' : 'Checkout with Bilt'}
    </button>
    <small className="muted">{!status?.hosted ? 'Demo checkout · no real payment' : !supported ? 'Unavailable for these items' : 'Test checkout'}</small>
    {error && <p role="alert" className="form-error">{error}</p>}
  </section>
}
