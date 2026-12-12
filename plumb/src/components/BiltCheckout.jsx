import React, { useRef, useState } from 'react'
import { api } from '../lib/string.js'
import collection from '../lib/collection.json'

const prices = new Map(collection.map((product) => [product.id, product.price]))

export default function BiltCheckout({ status, lines, user }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const attempt = useRef(null)
  const supported = lines.length > 0 && lines.every(({ product }) => prices.get(product.id) === product.price)

  async function openCheckout() {
    if (pending) return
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

  return <section className="bilt-checkout" aria-labelledby="bilt-checkout-title">
    <h3 id="bilt-checkout-title">Bilt Checkout</h3>
    {status?.hosted ? <>
      <p>{!supported ? 'Test checkout requires pieces at their saved catalog prices.' : !user
        ? 'Sign in to preview your furniture in Bilt’s test checkout.'
        : 'Review these pieces at their saved merchandise prices in Bilt’s test checkout.'}</p>
      <button className="btn" disabled={pending || !user || !supported} onClick={openCheckout}>
        {pending ? 'Opening checkout…' : 'Open Bilt test checkout'}
      </button>
      {error && <p role="alert" className="form-error">{error}</p>}
    </> : <>
      <p>Explore Bilt’s hosted checkout with a sample cart while Plumb awaits partner credentials.</p>
      <a className="link-btn" href="https://developers.bilt.com/playground/" target="_blank" rel="noreferrer">Preview Bilt Checkout ↗</a>
    </>}
  </section>
}
