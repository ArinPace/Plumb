import collection from './collection.json'
import { storeById } from './catalog.js'
import { rank } from './suggest.js'

export const savedStores = new Set(collection.map(p => p.store))

export async function api(path, body, signal) {
  const headers = body ? { 'Content-Type': 'application/json' } : {}
  // Netlify Server may receive Identity sessions differently from Functions.
  // Send the shopper's refreshed token explicitly; the backend verifies it.
  if (location.protocol === 'https:' && localStorage.getItem('gotrue.user')) {
    const { getUser } = await import('@netlify/identity')
    const user = await getUser()
    if (user) headers.Authorization = 'Bearer ' + await user.jwt()
  }
  const r = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal,
    cache: 'no-store',
  })
  if (r.status === 401) window.dispatchEvent(new Event('plumb:account'))
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || 'Service unavailable. Please try again.')
  return path === 'cart' ? r : r.json()
}
export async function search(brief, read, onEvent, signal, live) {
  const started = performance.now()
  const warnings = []
  const targetLinks = new Map()
  let listings = []
  if (live) {
    const groups = await Promise.all(
      brief.stores.map(async (store) => {
        onEvent({ store, status: 'running', message: 'Checking listings and dimensions' })
        const data = { listings: [], links: 0 }
        try {
          for (let i = 0; i < brief.kinds.length; i += 8) {
            const kinds = brief.kinds.slice(i, i + 8)
            const subset = (map) => Object.fromEntries(Object.entries(map || {}).filter(([k]) => kinds.includes(k)))
            const batch = await api('search', { brief: { ...brief, kinds, sizes: subset(brief.sizes), quantities: subset(brief.quantities), stores: [store] } }, signal)
            warnings.push(...(batch.warnings || []))
            data.listings.push(...batch.listings)
            for (const item of batch.targetLinks || []) { targetLinks.set(item.url, item); data.links++ }
          }
          onEvent({
            store,
            status: data.listings.length || data.links ? 'done' : 'error',
            message: data.listings.length + ' verified listings' + (data.links ? ' · ' + data.links + ' links to review' : ''),
            kept: data.listings.length,
          })
          return data.listings
        } catch (e) {
          if (signal.aborted) throw e
          warnings.push(storeById[store].name + ' · ' + e.message)
          onEvent({ store, status: 'error', message: 'Unavailable' })
          return data.listings
        }
      }),
    )
    listings = groups.flat()
  } else {
    listings = collection
    for(const id of brief.stores) if(!savedStores.has(id)) warnings.push('Use live search for '+storeById[id].name+'.')
    for (const store of brief.stores) onEvent({ store, status: 'done', message: 'Stored listings' })
  }
  const ranked = rank(
    listings.filter((p) => brief.kinds.includes(p.kind)),
    brief,
    read,
  )
  return { ranked, targetLinks: [...targetLinks.values()], warnings: [...new Set(warnings)], live, ms: performance.now() - started }
}
