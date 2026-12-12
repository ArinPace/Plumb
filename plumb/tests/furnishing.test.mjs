import test from 'node:test'
import assert from 'node:assert/strict'
import { chooseFurniture } from '../src/lib/furnishing.js'
import { furnish } from '../server/planner.mjs'
import { generateDesigns } from '../src/lib/designs.js'
import { boxRoom } from '../src/lib/rooms.js'
import collection from '../src/lib/collection.json' with { type: 'json' }

const signal = new AbortController().signal
const blank = { room: 'bedroom', kinds: [], budget: 3000, styles: ['minimal'], colors: [],
  stores: ['ikea'], quantities: {}, sizes: {}, inspiration: { text: 'A space-themed bedroom' } }

test('empty furniture lists produce real, affordable layouts for each room', () => {
  for (const room of ['living', 'bedroom', 'office', 'dining', 'kitchen']) for (const budget of [500, 3000]) {
    const selected = chooseFurniture({ ...blank, room, budget }, boxRoom(5, 4))
    assert.ok(selected.kinds.length >= 2)
    assert.equal(selected.budget, budget)
    assert.deepEqual(selected.stores, ['ikea'])
    const designs = generateDesigns({ products: collection, brief: selected, room: boxRoom(5, 4) })
    assert.ok(designs.length > 0, room + ' ' + budget)
    assert.ok(designs.every(d => d.total <= budget))
    assert.ok(designs[0].lines.every(l => l.product.sku && !l.product.sample))
  }
})

test('theme influences automatic categories and explicit picks retain their quantities and sizes', () => {
  const cosmic = chooseFurniture(blank)
  const botanical = chooseFurniture({ ...blank, inspiration: { text: 'A botanical jungle bedroom' } })
  assert.ok(cosmic.kinds.includes('floorlamp'))
  assert.ok(botanical.kinds.includes('plant'))
  const manual = { ...blank, kinds: ['bed'], quantities: { bed: 2 }, sizes: { bed: 'Twin' } }
  assert.equal(chooseFurniture(manual), manual)
})

test('a theme asking for two Twin beds keeps exact sizes and quantities through automatic generation', () => {
  const selected = chooseFurniture({ ...blank, inspiration: { text: 'Space-themed bedroom with two Twin beds' } })
  assert.equal(selected.quantities.bed, 2)
  assert.equal(selected.sizes.bed, 'Twin')
  const [design] = generateDesigns({ products: collection, brief: selected, room: boxRoom(6, 5) })
  assert.ok(design)
  const beds = design.lines.filter(l => l.product.kind === 'bed')
  assert.equal(beds.length, 2)
  assert.ok(beds.every(l => /Twin$/.test(l.product.name)))
})

test('agent furniture selection cannot change the budget, retailers or requested Twin sizes', async t => {
  const previous = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = 'fixture'
  t.after(() => { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous })
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    const messages = JSON.parse(init.body).messages
    assert.match(messages[1].content, /space-themed|Space-themed/)
    return Response.json({ choices: [{ message: { content: JSON.stringify({ kinds: ['bed', 'floorlamp'],
      quantities: { bed: 1 }, sizes: { bed: 'King' }, budget: 99999, stores: ['article'] }) } }] })
  })
  const input = { ...blank, inspiration: { text: 'Space-themed bedroom with two Twin beds' } }
  const result = await furnish({ brief: input, room: { width: 6, depth: 5 } }, signal)
  assert.equal(result.engine, 'ai')
  assert.equal(result.brief.budget, 3000)
  assert.deepEqual(result.brief.stores, ['ikea'])
  assert.equal(result.brief.quantities.bed, 2)
  assert.equal(result.brief.sizes.bed, 'Twin')
})

test('explicit furniture choices bypass automatic selection', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Manual choices must bypass automatic selection'))
  const manual = { ...blank, kinds: ['bed'], quantities: { bed: 2 }, sizes: { bed: 'Twin' } }
  const result = await furnish({ brief: manual }, signal)
  assert.equal(result.brief, manual)
  assert.equal(result.engine, 'manual')
})

test('automatic selections follow theme changes after saving while manual edits stop automatic replacement', () => {
  const cosmic = chooseFurniture(blank)
  assert.equal(cosmic.autoFurniture, true)
  const restored = JSON.parse(JSON.stringify(cosmic))
  const botanical = chooseFurniture({ ...restored, inspiration: { text: 'A botanical jungle room' } })
  assert.ok(botanical.kinds.includes('plant'))
  assert.ok(!botanical.kinds.includes('floorlamp'))
  const manual = { ...restored, autoFurniture: false, sizes: { bed: 'Twin' }, quantities: { bed: 2 } }
  assert.equal(chooseFurniture(manual), manual)
})

test('requested Twin sizes and counts survive automatic theme changes', () => {
  const twins = chooseFurniture({ ...blank, inspiration: { text: 'Two Twin beds in a space-themed bedroom' } })
  const updated = chooseFurniture({ ...JSON.parse(JSON.stringify(twins)), inspiration: { text: 'A botanical bedroom instead' } })
  assert.equal(updated.sizes.bed, 'Twin')
  assert.equal(updated.quantities.bed, 2)
  assert.ok(updated.kinds.includes('plant'))
})

test('saved constraint metadata cannot replace budget or retailer preferences', () => {
  const selected = chooseFurniture(blank)
  selected.furnitureConstraints = { ...selected.furnitureConstraints, budget: 99999, stores: ['article'], kinds: ['sofa'] }
  const result = chooseFurniture(selected)
  assert.equal(result.budget, blank.budget)
  assert.deepEqual(result.stores, blank.stores)
  assert.ok(result.kinds.includes('bed'))
})
