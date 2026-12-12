import test from 'node:test'
import assert from 'node:assert/strict'
import { CATALOG, ROOMS } from '../src/lib/catalog.js'
import { generateDesigns, parseRevision, validatePlacement } from '../src/lib/designs.js'
import { orderSummary } from '../src/lib/orders.js'

const room = { x0: -1.8, x1: 2.8, z0: -2, z1: 2, height: 2.8 }
const brief = { room: 'living', budget: 3000, stores: ['ikea', 'article'], styles: ['minimal'], zip: '10003' }
const sofa = CATALOG.find((p) => p.kind === 'sofa' && p.store === 'ikea')
const make = (changes = {}, options = {}) =>
  generateDesigns({ products: CATALOG, room, brief: { ...brief, ...changes }, ...options })
const verified = (id, price, date, zip = brief.zip) => ({ ...sofa, id, price, delivery: { date, zip } })
const now = new Date(2026, 11, 12)

test('three distinct, costed, in-room compositions for each sample room type', () => {
  for (const type of ROOMS) {
    const designs = make({ room: type.id })
    assert.equal(designs.length, 3)
    const signatures = new Set()
    for (const design of designs) {
      const { lines } = design
      signatures.add(
        lines
          .map((l) => l.product.id)
          .sort()
          .join('|'),
      )
      assert.deepEqual(design.missing, [])
      assert.equal(new Set(lines.map((l) => l.uid)).size, lines.length)
      const bill = orderSummary(lines, brief.zip)
      assert.equal(Math.round(bill.total * 100), Math.round(design.total * 100))
      assert.ok(design.total <= brief.budget)
      for (const l of lines) {
        assert.ok(type.kinds.includes(l.product.kind))
        assert.ok(brief.stores.includes(l.product.store))
        assert.ok(
          validatePlacement(
            l.product,
            l.placed,
            room,
            lines.filter((other) => l !== other),
          ),
        )
      }
      if (type.id === 'dining') assert.equal(lines.filter((l) => l.product.kind === 'chair').length, 4)
    }
    assert.equal(signatures.size, 3)
  }
})

test('budget includes fees and taxes per retailer, respects requested stores and selections', () => {
  const cost = orderSummary([{ product: sofa }], brief.zip).total
  const products = [sofa]
  assert.equal(make({ kinds: ['sofa'], budget: cost - 0.01 }, { products }).length, 0)
  assert.equal(make({ kinds: ['sofa'], budget: cost }, { products })[0].total, cost)
  assert.equal(make({ stores: ['article'] }, { products }).length, 0)
  assert.equal(make({ kinds: [] }).length, 0)
  const [result] = make({ kinds: ['sofa', 'plant'] }, { products })
  assert.deepEqual(result.missing, ['plant'])
  assert.match(result.warnings[0], /planter/i)
  const [cheap] = make({ budget: 1300 })
  assert.ok(cheap.lines.some((l) => l.product.kind === 'sofa'))
})

test('an explicit delivery deadline rejects late listings and marks unknown dates', () => {
  const dates = [verified('late', 200, '2026-12-19'), verified('good', 300, '2026-12-17')]
  const prefs = { deliveryBy: '2026-12-17', kinds: ['sofa'] }
  const [ready] = make(prefs, { products: dates })
  assert.equal(ready.lines[0].product.id, 'good')
  assert.deepEqual(ready.warnings, [])
  const unverified = [verified('other_zip', 200, '2026-12-16', '94000')]
  assert.ok(make(prefs, { products: unverified })[0].warnings.some((w) => w.includes('unconfirmed')))
  assert.deepEqual(make({ ...prefs, strictDelivery: true }, { products: unverified }), [])
})

test('a partial scan, obstructions, and ceilings cannot produce spurious fits', () => {
  const blocked = { ...room, items: [{ w: 4.6, d: 4, x: 0.5, z: 0, kind: 'desk' }] }
  assert.deepEqual(make({ kinds: ['sofa'] }, { room: blocked }), [])
  const short = { ...room, height: 0.4 }
  assert.deepEqual(make({ kinds: ['sofa'] }, { room: short }), [])
  assert.deepEqual(make({ kinds: ['sofa'] }, { products: [{ ...sofa, dims: null }] }), [])
  const door = { ...room, wallItems: [{ wall: 'front', kind: 'door', u0: -0.5, u1: 0.5 }] }
  assert.equal(validatePlacement(sofa, { x: 0, z: -1.3 }, door), false)
  assert.equal(validatePlacement(sofa, { x: 2, z: 0 }, door), false)
  assert.equal(validatePlacement(sofa, { x: 2, z: 0, rot: Math.PI / 2 }, door), true)
  const result = make({ kinds: ['sofa'] }, { products: [sofa], room: null })
  assert.equal(result.length, 1)
  assert.ok(!result[0].lines[0].placed && result[0].warnings.length > 0)
})

test('revision keeps a selected SKU and adjusts the total and arrival date', () => {
  const [original] = make()
  const next = parseRevision(
    'Make it $400 cheaper, keep the sofa and get everything here before Friday.',
    brief,
    original.lines,
    now,
  )
  assert.deepEqual(next.keep, ['sofa'])
  assert.equal(next.deliveryBy, '2026-12-17')
  assert.equal(Math.round(next.budget * 100), Math.round(original.total * 100) - 40000)
  const updated = make(next, { lines: original.lines })
  assert.ok(updated.length)
  for (const d of updated) {
    assert.ok(d.total <= next.budget)
    assert.deepEqual(
      d.lines.find((l) => l.product.kind === 'sofa'),
      original.lines.find((l) => l.product.kind === 'sofa'),
    )
  }
  assert.deepEqual(make({ ...next, budget: 199 }, { lines: original.lines }), [])
})

test('fallback understands swaps, quantities, style, stores, dates and clear budgets', () => {
  const b = { ...brief, kinds: ['sofa', 'coffee', 'rug'] }
  const [d] = make(b)
  const replacement = parseRevision('replace my couch, keep the rest', b, d.lines)
  const [swap] = make(replacement, { lines: d.lines })
  assert.notEqual(swap.lines.find((l) => l.product.kind === 'sofa').product.id, d.lines[0].product.id)
  assert.deepEqual(replacement.keep, ['coffee', 'rug'])
  const next = parseRevision(
    'Stay under $2,500, no rug, add two floor lamps and use mid-century style. Only IKEA, avoid Article. Deliver by 2026-12-25',
    b,
  )
  assert.equal(next.budget, 2500)
  assert.equal(next.deliveryBy, '2026-12-25')
  assert.deepEqual(next.stores, ['ikea'])
  assert.deepEqual(next.styles, ['midcentury'])
  assert.deepEqual(next.kinds, ['sofa', 'coffee', 'floorlamp'])
  assert.equal(next.quantities.floorlamp, 2)
  assert.equal(make(next)[0].lines.filter((l) => l.product.kind === 'floorlamp').length, 2)
  assert.equal(parseRevision('cheaper by 15%', b).budget, 2550)
  assert.equal(parseRevision('ship within 7 days', b, [], now).deliveryBy, '2026-12-19')
})
