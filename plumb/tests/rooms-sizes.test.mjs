import test from 'node:test'
import assert from 'node:assert/strict'
import collection from '../src/lib/collection.json' with { type: 'json' }
import { fitsSize, bedSize, constraintsValid } from '../src/lib/sizes.js'
import { rank } from '../src/lib/suggest.js'
import { generateDesigns, parseRevision, validatePlacement } from '../src/lib/designs.js'
import { boxRoom, estimatedRoom, planRoom, roomBasis } from '../src/lib/rooms.js'
import { floorplans, dimensions } from '../server/floorplans.mjs'
import { verifyRows } from '../server/cart.mjs'

const brief = {
  room: 'bedroom',
  budget: 3200,
  stores: ['ikea'],
  kinds: ['bed', 'wardrobe', 'desk'],
  styles: ['minimal'],
  colors: [],
  quantities: { bed: 2 },
  sizes: { bed: 'Twin' },
}
test('two Twin frames, wardrobe and desk use real variants, distinct footprints and quantities after reload and revisions', () => {
  const room = boxRoom(5.4, 4.3),
    ranked = rank(collection, brief)
  const twins = ranked.map((r) => r.product).filter((p) => p.kind === 'bed')
  assert.equal(twins.length, 4)
  assert.ok(twins.some((p) => p.sku === '00395252'))
  for (const p of twins) assert.ok(p.dims.w < 110 && bedSize(p.name) === 'Twin')
  const options = generateDesigns({
    products: ranked.map((r) => r.product),
    brief,
    room,
  })
  assert.ok(options.length >= 2)
  for (const design of options) {
    assert.deepEqual(design.missing, [])
    const beds = design.lines.filter((l) => l.product.kind === 'bed')
    assert.equal(beds.length, 2)
    assert.equal(new Set(beds.map((l) => l.uid)).size, 2)
    for (const l of beds)
      assert.ok(
        validatePlacement(
          l.product,
          l.placed,
          room,
          design.lines.filter((o) => o !== l),
        ),
      )
  }
  const saved = JSON.parse(JSON.stringify({ brief, room, lines: options[0].lines }))
  const next = parseRevision('Change the beds to Queen', saved.brief, saved.lines)
  assert.equal(next.sizes.bed, 'Queen')
  const queen = generateDesigns({
    ...saved,
    brief: { ...next, keep: ['bed'] },
    products: collection,
  })[0]
  assert.equal(
    queen.lines.filter((l) => l.product.kind === 'bed' && bedSize(l.product.name) === 'Queen').length,
    2,
  )
  const two = parseRevision('add two Twin XL beds', { ...brief, quantities: {} }, [])
  assert.equal(two.quantities.bed, 2)
  assert.equal(two.sizes.bed, 'Twin XL')
  assert.ok(
    generateDesigns({ products: collection, brief: two, room }).every((d) =>
      d.lines.every((l) => l.product.kind !== 'bed'),
    ),
  )
  assert.equal(fitsSize({ kind: 'bed', name: 'Queen / King frame' }, 'King'), false)
  assert.equal(fitsSize({ kind: 'bed', name: 'Twin XL' }, 'Twin'), false)
  assert.equal(fitsSize({ kind: 'bed', name: 'Cal King' }, 'King'), false)
  assert.equal(fitsSize({ kind: 'rug', dims: { w: 160, d: 260 } }, 'large'), true)
  assert.equal(constraintsValid({ ...brief, quantities: { bed: 1.5 } }), false)
  assert.equal(constraintsValid({ ...brief, sizes: { bed: 'Double' } }), false)
})
test('basket verification rejects a wrong bed label, missing price, unexpected lines or quantity', () => {
  const item = {
    sku: '00395252',
    kind: 'bed',
    qty: 2,
    price: 59,
    requestedSize: 'Twin',
  }
  const row = {
    sku: item.sku,
    qty: 2,
    prices: [118, 59],
    description: 'NEIDEN pine Twin',
  }
  for (const [changed, expected] of [
    [{}, true],
    [{ qty: 1 }, false],
    [{ description: 'NEIDEN Twin XL' }, false],
  ]) {
    const line = { ...item }
    verifyRows([line], [{ ...row, ...changed }])
    assert.equal(!!line.verified, expected)
  }
  const price = { ...item }
  verifyRows([price], [{ ...row, prices: [] }])
  assert.equal(price.priceMatched, false)
  const extra = { ...item }
  verifyRows([extra], [row, { sku: null, qty: 1 }])
  assert.equal(!!extra.verified, false)
})
const signal = () => AbortSignal.timeout(3000)
const addr = '5 University Place, New York, NY 10003'
const directory = async () => [
  {
    description: 'Weinstein Hall',
    customString1: '5 University Place',
    city: 'New York',
    zipPostcode: '10003-4587',
    roomLocationSection: ['East 02', 'West 02', 'West 03'].map((s, i) => ({
      description: 'Weinstein Tower ' + s,
      floorPlanPath: '/Public/FloorPlans/Weinstein-Floor-' + ['B2', 'A2', 'A3'][i] + '.png',
    })),
  },
]
test('NYU directory resolves street, tower and floor while keeping unscaled plans out of saved measurements', async () => {
  const options = { directory, search: async () => [] }
  assert.equal((await floorplans(addr, 'bedroom', signal(), '', options)).choices.length, 3)
  const plan = await floorplans(addr.replace('Place', 'Pl.'), 'bedroom', signal(), 'WE-204', options)
  assert.equal(plan.status, 'diagram')
  assert.match(plan.image, /B2\.png$/)
  assert.equal(plan.measure, undefined)
  for (const wrong of [addr.replace('10003', '10011'), addr.replace('New York, NY', 'Buffalo, NY')])
    assert.equal((await floorplans(wrong, 'bedroom', signal(), '', options)).status, 'estimate')
  assert.equal((await floorplans(addr, 'bedroom', signal(), '204', options)).choices.length, 2)
  assert.equal(roomBasis(estimatedRoom('bedroom')), 'Estimated dimensions')
  assert.doesNotMatch(JSON.stringify(estimatedRoom('bedroom')), /University|Weinstein|FloorPlans/)
})
test('ordinary addresses require a verified listing, correct unit, room label and explicit dimensions', async () => {
  const url = 'https://www.apartments.com/100-elm-st-austin-tx/example/'
  const address = '100 Elm Street, Austin, TX 78701'
  let html =
    '<title>100 Elm St, Apt 4B, Austin TX 78701</title><main>Bedroom: 3.5 × 4 m. Kitchen: 2.5 x 3 m</main>'
  const options = {
    search: async () => [{ url, snippet: 'Bedroom 98′ x 99′' }],
    read: async () => html,
  }
  assert.equal((await floorplans(address, 'bedroom', signal(), '', options)).status, 'unit')
  const result = await floorplans(address, 'bedroom', signal(), '4B', options)
  assert.equal(result.status, 'listed')
  assert.equal(result.measure.width, 3.5)
  assert.doesNotMatch(JSON.stringify(planRoom(result.measure, 'listed')), /Elm|4B|apartments.com/)
  for (const [a, d] of [
    [address, '5B'],
    [address.replace('Austin', 'Houston'), '4B'],
    [address.replace('78701', '78703'), '4B'],
  ])
    assert.equal((await floorplans(a, 'bedroom', signal(), d, options)).status, 'estimate')
  html = html.replace('Bedroom: 3.5 × 4 m.', 'Total area 840 sq ft.')
  assert.equal((await floorplans(address, 'bedroom', signal(), '4B', options)).status, 'estimate')
  html += '<img src="https://images1.apartments.com/plan.png" alt="Floor plan">'
  const derived = await floorplans(address, 'bedroom', signal(), '4B', {
    ...options,
    analyze: async () => dimensions("Bedroom 10' x 12'"),
  })
  assert.equal(derived.status, 'image-estimate')
  assert.equal(dimensions('3.4 m × 380 cm').depth, 3.8)
  assert.equal(dimensions('Bedroom 12 ft 4 in x 10 ft').width, 3.759)
})
test('a listing with named bedrooms asks which room to build and preserves its printed dimensions', async () => {
  const address = '100 Elm Street, Austin, TX 78701'
  const source = { url: 'https://www.compass.com/listing/100-elm/' }
  const header = '<title>100 Elm St, Austin TX 78701</title>'
  const lookup = (rooms) =>
    floorplans(address, 'bedroom', signal(), '', {
      search: async () => [source],
      read: async () => header + '<p>' + rooms + '</p>',
    })
  assert.equal((await lookup('Bedroom 10′ x 12′')).measure.width, 3.048)
  const choice = await lookup('Primary bedroom dimensions: 3.5 × 4 m. Bedroom 2: 3 × 3 m.')
  assert.equal(choice.status, 'room')
  assert.deepEqual(
    choice.choices.map((x) => [x.label, x.measure.width]),
    [
      ['Primary bedroom', 3.5],
      ['Bedroom 2', 3],
    ],
  )
  assert.equal((await lookup('Bedroom: 3.5 × 4 m. Bedroom: 3 × 3 m.')).status, 'estimate')
})
test('only allowlisted listings are inspected and cancellation never constructs a room', async () => {
  const address = '10 Oak St, Austin, TX 78701'
  let reads = 0
  const res = await floorplans(address, 'bedroom', signal(), '', {
    search: async () => [{ url: 'https://example.com/bad' }],
    read: async () => {
      reads++
    },
  })
  assert.equal(reads, 0)
  assert.equal(res.status, 'estimate')
  assert.equal(
    (
      await floorplans(address, 'bedroom', signal(), '', {
        search: async () => {
          throw Error('offline')
        },
      })
    ).status,
    'estimate',
  )
  const abort = new AbortController()
  await assert.rejects(
    floorplans(address, 'bedroom', abort.signal, '', {
      search: async () => {
        abort.abort()
        throw Error()
      },
    }),
    /abort/i,
  )
})

test('String reads the official NYU index once without sending a shopper address or room number', async (t) => {
  const old = process.env.STRING_API_KEY
  process.env.STRING_API_KEY = 'local-test-only'
  t.after(() => {
    if (old === undefined) delete process.env.STRING_API_KEY
    else process.env.STRING_API_KEY = old
  })
  let requests = 0
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests++
    assert.equal(url, 'https://request.usestring.ai/v1/fetch')
    const data = JSON.parse(options.body)
    assert.equal(data.url, 'https://aws.housing.nyu.edu/api/roomlocation/residencehalls')
    assert.doesNotMatch(options.body, /University Place|WE-204/)
    return Response.json(await directory(), { headers: { 'x-final-url': data.url } })
  })
  const first = await floorplans(addr, 'bedroom', signal(), 'WE-204')
  assert.equal(first.status, 'diagram')
  assert.equal(first.retrievedWith, 'String')
  await floorplans(addr, 'bedroom', signal())
  assert.equal(requests, 1)
})

test('the photo solver keeps camera poses and finishes while an optional plan sets its footprint', async () => {
  const { fuseRoom } = await import('../src/lib/scan.js')
  const { floorPlanAttachment, roomFromFloorPlan } = await import('../src/lib/rooms.js')
  const shots = [{ yaw: 0 }]
  const readings = [
    {
      ok: true,
      front: 2.3,
      frontConf: 1,
      left: 1.4,
      right: 1.7,
      ceiling: 2.8,
      wallColor: '#e8dbc8',
      floorColor: '#aa8563',
      objects: [],
    },
  ]
  const photos = fuseRoom(shots, readings)
  const unscaled = fuseRoom(shots, readings, floorPlanAttachment('unscaled'))
  assert.equal(unscaled.width, photos.width)
  assert.equal(unscaled.depth, photos.depth)
  for (const kind of ['listed', 'image-estimate']) {
    const plan = floorPlanAttachment(kind, { width: 4.2, depth: 3.3, quote: 'private listing text' })
    const room = fuseRoom(shots, readings, plan)
    assert.deepEqual([room.width, room.depth].map((n) => +n.toFixed(3)).sort(), [3.3, 4.2])
    assert.equal(room.height, photos.height)
    assert.equal(room.floorColor, photos.floorColor)
    assert.equal(room.wallColor, photos.wallColor)
    assert.equal(room.cameras.length, shots.length)
    assert.equal(room.provenance, kind)
    assert.deepEqual(Object.keys(room.floorPlan).sort(), ['depth', 'kind', 'width'])
    assert.equal(roomFromFloorPlan(plan, 'bedroom').width, 4.2)
  }
  assert.equal(floorPlanAttachment('listed', { width: NaN, depth: 4 }), null)
})
