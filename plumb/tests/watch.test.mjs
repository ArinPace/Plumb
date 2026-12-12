import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { localStore } from '../server/account.mjs'
import { runPriceChecks, watch } from '../server/watch.mjs'

const HOUR = 3600000
const start = Date.UTC(2026, 11, 12)
const first = { id: 'first' }
const next = { id: 'second' }
const sofa = {
  kind: 'sofa',
  url: 'https://www.ikea.com/us/en/p/klippan-loveseat-vissle-gray-s59119760/',
  price: 399,
  name: 'KLIPPAN',
  email: 'private',
}
const chair = {
  kind: 'chair',
  url: 'https://www.article.com/product/20679/svelti-aloe-green-dining-chair',
  price: 89,
  name: 'Svelti',
}
const read = async (url) => ({ url, price: 345.95 })

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'plumb-watch-test-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const db = localStore(dir)
  const api = (method, { items = [sofa], user = first, now = start, check = read, origin } = {}) =>
    watch(
      new Request('https://plumb.test/api/watch', {
        method,
        headers: origin ? { origin } : {},
        body: method === 'PUT' ? JSON.stringify({ items }) : undefined,
      }),
      user,
      { db, read: check, now },
    )
  return { db, api }
}

test('price tracking is private, scoped and opt-in', async (t) => {
  const { api, db } = setup(t)
  assert.equal((await api('GET', { user: null })).status, 401)
  assert.equal((await api('PUT', { origin: 'https://another.test' })).status, 403)
  assert.equal(await runPriceChecks({ db, read, now: start }), 0)
  for (const items of [
    [],
    Array(7).fill(sofa),
    [{ ...sofa, price: 0 }],
    [{ ...sofa, kind: '__proto__' }],
    [{ ...sofa, url: 'https://www.ikea.com.fake.org/us/en/p/foo-12345678/' }],
    [{ ...sofa, url: 'https://www.article.com/' }],
  ])
    assert.equal((await api('PUT', { items })).status, 400)
  const { list } = await (await api('PUT', { items: [sofa, sofa, chair] })).json()
  assert.equal(list.items.length, 2)
  assert.equal(list.items[0].email, undefined)
  assert.equal((await (await api('GET', { user: next })).json()).list, null)
  assert.equal((await api('POST', { user: next })).status, 404)
})

test('manual changes show only observed prices and keep last observation after failure', async (t) => {
  const { api } = setup(t)
  await api('PUT')
  const { list } = await (await api('POST')).json()
  assert.equal(list.items[0].price, 345.95)
  assert.equal(list.items[0].saved, 399)
  assert.equal((await api('POST')).status, 429)
  const failure = await (
    await api('POST', { now: start + HOUR, check: async () => ({ url: chair.url, price: 90 }) })
  ).json()
  assert.equal(failure.list.items[0].checkedAt, start)
  assert.equal(failure.list.items[0].unavailable, true)
  assert.equal(failure.list.items[0].price, 345.95)
})

test('scheduled checks are bounded, deduplicated, and stop on expiry', async (t) => {
  const { api, db } = setup(t)
  for (let i = 0; i < 3; i++) await api('PUT', { user: { id: 'u' + i } })
  assert.equal(await runPriceChecks({ db, read, now: start }), 2)
  assert.equal(await runPriceChecks({ db, read, now: start + HOUR }), 1)
  assert.equal(await runPriceChecks({ db, read, now: start + 2 * HOUR }), 0)
  assert.equal(await runPriceChecks({ db, read, now: start + 30 * 24 * HOUR }), 0)
})

test('stop tracking cannot be undone by an in-flight scheduled run', async (t) => {
  const { api, db } = setup(t)
  await api('PUT')
  await runPriceChecks({
    db,
    now: start,
    read: async (url) => {
      await api('DELETE')
      return read(url)
    },
  })
  assert.equal((await (await api('GET')).json()).list, null)
  assert.equal(await runPriceChecks({ db, read, now: start + 24 * HOUR }), 0)
})

test('deleting and replacing the list cannot reset the manual check limit', async (t) => {
  const { api } = setup(t)
  await api('PUT')
  await api('POST')
  await api('DELETE')
  await api('PUT')
  assert.equal((await api('POST')).status, 429)
})

test('a scheduled check uses the same String reader and price parser as product discovery', async (t) => {
  const { api, db } = setup(t)
  await api('PUT')
  const product = {
    '@type': 'Product',
    name: 'KLIPPAN Loveseat',
    sku: '591.197.60',
    url: sofa.url,
    width: '180 cm',
    depth: '88 cm',
    height: '66 cm',
    offers: { priceCurrency: 'USD', price: '359.99', availability: 'https://schema.org/InStock' },
  }
  const page = '<script type="application/ld+json">' + JSON.stringify(product) + '</script>'
  const previous = process.env.STRING_API_KEY
  process.env.STRING_API_KEY = 'test-credential'
  t.after(() => {
    if (previous === undefined) delete process.env.STRING_API_KEY
    else process.env.STRING_API_KEY = previous
  })
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) })
    return new Response(page)
  })
  await runPriceChecks({ db, now: start })
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, 'https://request.usestring.ai/v1/fetch')
  assert.equal(requests[0].body.url, sofa.url)
  assert.equal(requests[0].body.solveCaptcha, false)
  const { list } = await (await api('GET')).json()
  assert.equal(list.items[0].price, 359.99)
})
