import React, { useRef, useState } from 'react'
import { api } from '../lib/string.js'
import collection from '../lib/collection.json'

const prices = new Map(collection.map((p) => [p.id, p.price]))
export default function BiltDemo({ status, lines, user, approved }) {
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const attempts = useRef({})
  if (!status?.bilt && !status?.hosted) return <details className="agent"><summary>Bilt integration <span>Preview</span></summary>
    <p>Partner staging is awaiting credentials. Bilt’s Checkout Studio demonstrates its hosted checkout with test data.</p>
    <a className="link-btn" href="https://developers.bilt.com/playground/" target="_blank" rel="noreferrer">Explore Bilt Checkout Studio ↗</a>
  </details>
  const supports = lines.every(({ product }) => prices.get(product.id) === product.price)
  const open = async (kind) => {
    setPending(true)
    setMessage('')
    try {
      const attemptId = (attempts.current[kind] ??= crypto.randomUUID())
      const result = await api(kind, {
        attemptId,
        ...(kind === 'hosted' ? { items: lines.map((l) => l.product.id) } : {}),
      })
      if (kind === 'hosted') {
        const page = new URL(result.url)
        if (page.origin !== 'https://staging.biltrewards.com' || !page.pathname.startsWith('/checkout/'))
          throw Error('Unexpected checkout host.')
        window.location.assign(page.href)
      } else {
        delete attempts.current[kind]
        setMessage('Bilt opened and released the staging merchant check.')
      }
    } catch (e) {
      if (e.message.includes('new staging')) delete attempts.current[kind]
      setMessage(e.message)
    } finally {
      setPending(false)
    }
  }
  return (
    <details className="agent">
      <summary>
        Bilt sandbox <span>Staging only</span>
      </summary>
      {!user && <p>Sign in to try the staging connection.</p>}
      {status.hosted && (
        <>
          <p>
            {supports
              ? 'Preview these items at saved merchandise prices in Bilt’s hosted test checkout. Use test cards only. This cannot order furniture or earn points.'
              : 'This test requires pieces and prices from the saved catalog.'}
          </p>
          <button
            className="btn"
            disabled={pending || !user || !approved || !supports}
            onClick={() => open('hosted')}
          >
            Open Bilt test checkout
          </button>
        </>
      )}
      {status.bilt && (
        <>
          <p>
            Check the Cart SDK connection with the partner’s preconfigured test check. Your furniture list stays
            here.
          </p>
          <button className="btn" disabled={pending || !user} onClick={() => open('bilt')}>
            Test Bilt merchant connection
          </button>
        </>
      )}
      <p role="status">{pending ? 'Connecting to Bilt…' : message}</p>
    </details>
  )
}
