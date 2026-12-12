import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle } from '../server/api.mjs'
import { dimensions } from '../server/planner.mjs'
import { cartLink } from '../src/lib/permalink.js'
import collection from '../src/lib/collection.json' with { type: 'json' }
import { generateDesigns, validatePlacement } from '../src/lib/designs.js'
import { exampleRoom } from '../src/lib/rooms.js'
import { retailCart } from '../server/retail.mjs'

test('API advertises only available capabilities and gates private actions', async () => {
  delete process.env.NETLIFY
  delete process.env.SITE_ID
  process.env.PLUMB_LOCAL_AUTH = '1'
  process.env.STRING_API_KEY = 'test-secret'
  const status = await handle(new Request('http://localhost/api/status'))
  assert.equal(status.headers.get('cache-control'), 'private, no-store')
  const s = await status.json()
  assert.equal(s.auth, 'local')
  assert.equal(s.live, true)
  assert.ok(!JSON.stringify(s).includes('test-secret'))
  for (const name of ['cart', 'plans', 'search', 'revise', 'furnish', 'watch', 'bilt', 'hosted']) {
    assert.equal((await handle(new Request('http://localhost/api/' + name))).status, 401)
  }
  assert.equal(
    (await handle(new Request('http://localhost/api/search', { headers: { origin: 'https://other.example' } })))
      .status,
    403,
  )
  assert.equal((await (await handle(new Request('http://example.org/api/status'))).json()).live, false)
})

test('floor plan quotes have valid imperial dimensions', () => {
  const q = '12′ 6″ × 11′ 2″'
  assert.deepEqual(dimensions('Bedroom ' + q), { width: 3.81, depth: 3.404, quote: q })
  assert.equal(dimensions("12' 14 x 9'"), null)
  assert.equal(dimensions('apt 4B, 928 sq ft'), null)
})

test('catalog supports every room type with non-overlapping options', () => {
  assert.equal(new Set(collection.map((p) => p.id)).size, collection.length)
  for (const [room, kinds] of Object.entries({
    living: ['sofa', 'coffee', 'rug'],
    office: ['desk', 'chair', 'shelf'],
    dining: ['dtable', 'chair'],
    bedroom: ['bed', 'nightstand', 'dresser'],
  })) {
    const space = exampleRoom()
    const brief = {
      room,
      kinds,
      stores: [room === 'office' ? 'nathan' : 'ikea'],
      styles: ['midcentury'],
      budget: room === 'office' ? 900 : 3000,
    }
    const designs = generateDesigns({ brief, room: space, products: collection })
    assert.equal(designs.length, 3)
    for (const d of designs) {
      assert.ok(d.total <= brief.budget)
      assert.ok(kinds.every((k) => d.lines.some((l) => l.product.kind === k)))
      for (const line of d.lines)
        assert.ok(
          validatePlacement(
            line.product,
            line.placed,
            space,
            d.lines.filter((l) => l !== line),
          ),
        )
    }
    if (room === 'office')
      assert.equal(
        cartLink(designs[0].lines.map((l) => l.product)),
        'https://nathanjames.com/cart/40110879014998:1,40526020313174:1,41608875671638:1?storefront=true',
      )
  }
})

test('direct cart handoff groups identical products without accepting arbitrary URLs', async () => {
  const product = { variantId: '40110879014998' }
  assert.equal(cartLink([product, product]), 'https://nathanjames.com/cart/40110879014998:2?storefront=true')
  for (const input of [
    [],
    [{ variantId: '12345678?return_to=evil' }],
    [{ ...product, qty: 0 }],
    Array(17).fill(product),
  ])
    assert.throws(() => cartLink(input))
  await assert.rejects(
    retailCart({ lines: [{ product: { ...product, store: 'nathan', url: 'https://other.example/' } }] }),
    /Bad item/,
  )
})
