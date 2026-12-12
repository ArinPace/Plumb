import { SHOPPING_STORES } from '../lib/catalog.js'
import React, { useEffect, useState } from 'react'
import { money } from '../lib/catalog.js'

const panel = {
  margin: '12px 16px 20px',
  padding: '16px',
  display: 'grid',
  gap: 10,
  background: '#f1efe5',
  borderRadius: 12,
  border: '1px solid #dedbd0',
  color: '#173f33',
}
const row = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }
const date = (ts) => new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

function Price({ item }) {
  const difference = Math.round((item.price - item.saved) * 100) / 100
  return (
    <div style={{ ...row, borderTop: '1px solid #d4d7ca', paddingTop: 10 }}>
      <a
        href={item.url}
        style={{ color: 'inherit', overflowWrap: 'anywhere', flex: '1 1 120px' }}
        target="_blank"
        rel="noopener noreferrer"
      >
        {item.name} ↗
      </a>
      <div style={{ textAlign: 'right' }} className="num">
        {item.checkedAt && <strong>{money(item.price, true)} </strong>}
        {item.checkedAt && difference !== 0 && (
          <span>
            {difference < 0 ? '↓' : '↑'} {money(Math.abs(difference), true)}
          </span>
        )}
        <div className="small">
          {item.checkedAt ? 'Checked ' + date(item.checkedAt) : 'Saved at ' + money(item.saved, true)}
        </div>
        {item.unavailable && <div className="small">Latest check failed</div>}
      </div>
    </div>
  )
}

export default function Watch({ lines, user }) {
  const valid = lines
    .map((l) => l.product)
    .filter((p) => p.verifiedAt && !p.sample && p.url && SHOPPING_STORES.includes(p.store))
  const unique = [
    ...new Map(valid.map(({ name, price, kind, url }) => [url, { name, price, kind, url }])).values(),
  ]
  if (!user?.id)
    return unique.length ? (
      <p className="panel-body small muted">Sign in to track prices on these pieces.</p>
    ) : null
  return <WatchList key={user.id} items={unique.slice(0, 6)} count={unique.length} />
}

function WatchList({ items, count }) {
  const [list, setList] = useState(null)
  const [local, setLocal] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('GET')

  async function update(method, signal) {
    setBusy(method)
    setError('')
    try {
      const res = await fetch('/api/watch', {
        method,
        signal,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: method === 'PUT' ? JSON.stringify({ items }) : undefined,
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Could not update the watchlist.')
      if (method === 'GET') setLocal(data.local)
      setList(data.list)
    } catch (e) {
      if (!signal?.aborted)
        setError(e instanceof SyntaxError ? 'Price watch is unavailable right now.' : e.message)
    } finally {
      if (!signal?.aborted) setBusy('')
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    update('GET', controller.signal)
    return () => controller.abort()
  }, [])

  const expired = list && list.expiresAt <= Date.now()
  const same =
    list && list.items.length === items.length && items.every((p) => list.items.some((w) => w.url === p.url))
  if (!list && !count && !error) return null
  return (
    <section style={panel} aria-label="Price watch">
      <header style={row}>
        <h3 className="h-md">Price watch</h3>
        {list && (
          <button className="link-btn small" disabled={!!busy} onClick={() => update('DELETE')}>
            {expired ? 'Delete list' : 'Stop tracking'}
          </button>
        )}
      </header>
      {list && (
        <>
          {local && <p className="small">Manual checks only on this device.</p>}
          <p className="small">
            {expired ? 'Tracking ended ' : 'Tracking until '}
            {date(list.expiresAt)}. Changes compare store prices with the prices you saved.
          </p>
          {list.items.map((item) => (
            <Price key={item.url} item={item} />
          ))}
          {!expired && (
            <button className="btn btn-quiet btn-sm" disabled={!!busy} onClick={() => update('POST')}>
              {busy === 'POST' ? 'Checking prices…' : 'Check now'}
            </button>
          )}
        </>
      )}
      {!!count && local !== null && (!same || expired) && (
        <>
          <p className="small">
            Check {count > 6 ? 'the first six' : items.length} {count === 1 ? 'piece' : 'pieces'} with String{' '}
            {local ? 'manually on this device' : 'up to once a day'} for 30 days.{' '}
            {list ? 'This replaces your current list.' : 'Changes appear here.'}
          </p>
          <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => update('PUT')}>
            {busy === 'PUT' ? 'Saving…' : list ? 'Replace with these pieces' : 'Track these prices'}
          </button>
        </>
      )}
      {error && (
        <p className="small form-error" role="alert">
          {error}{' '}
          <button className="link-btn" disabled={!!busy} onClick={() => update('GET')}>
            Reload
          </button>
        </p>
      )}
    </section>
  )
}
