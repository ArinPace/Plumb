import test from 'node:test'
import assert from 'node:assert/strict'
import { inspiration } from '../server/inspiration.mjs'
import { designReference, referencePage, localDirection } from '../src/lib/inspiration.js'
import { rank } from '../src/lib/suggest.js'
import { generateDesigns } from '../src/lib/designs.js'
import { boxRoom } from '../src/lib/rooms.js'
import { clampToRoom } from '../src/lib/reconstruct.js'
import { freeSpot } from '../src/lib/layout.js'
import collection from '../src/lib/collection.json' with { type: 'json' }

const signal = new AbortController().signal
const pin = 'https://www.pinterest.com/pin/17944098512927269/'
const article = 'https://www.architecturaldigest.com/gallery/midcentury-modern-bedrooms-that-will-never-go-out-of-style'
const image = 'https://i.pinimg.com/736x/23/e2/e2/23e2e2b405fe7fc549f85cdd57128826.jpg'

test('search returns distinct public design pages with publisher images and source filters', async () => {
  const rows = [
    { url: pin + '?test=1', title: 'Cosmic room', imageUrl: image },
    { url: 'https://www.pinterest.com/pin/space-themed--17944098512927269/', title: 'Same pin', imageUrl: image },
    { url: 'https://www.pinterest.com/search/pins/', title: 'Search results' },
    { url: article, title: 'Bedroom gallery', imageUrl: 'https://unrelated.example/private.png' },
  ]
  const run = source => inspiration({ action: 'search', query: 'space bedroom', source }, signal, {
    search: async q => { assert.match(q, /space bedroom/); return rows },
  })
  const { results } = await run('all')
  assert.equal(results.length, 2)
  assert.deepEqual(results[0], { source: 'Pinterest', title: 'Cosmic room', url: pin, description: '', image })
  assert.equal(results[1].image, '')
  assert.deepEqual((await run('magazines')).results.map(r => r.source), ['Architectural Digest'])
  assert.equal((await run('pinterest')).results.length, 1)
  for (const url of ['http://localhost', 'https://www.pinterest.com.evil.example/pin/23/', 'https://pinterest.com/login/next/', 'javascript:alert(1)'])
    assert.equal(referencePage(url), null)
  assert.equal(designReference({ url: pin, image: 'https://user:pass@i.pinimg.com/file' }).image, '')
})

test('a public pin share link gets its title and image from the source page, and access failures stay failures', async () => {
  const body = { action: 'link', url: 'https://pin.it/Abcd123' }
  const { results } = await inspiration(body, signal, { read: async (_, opts) => {
    assert.equal(opts.validateFinal(pin), true)
    assert.equal(opts.validateFinal(article), false)
    return '<meta content="Stars &amp; silver" property="og:title"><meta property="og:image" content="' + image + '">'
  } })
  assert.equal(results[0].url, pin)
  assert.equal(results[0].title, 'Stars & silver')
  assert.equal(results[0].image, image)
  await assert.rejects(inspiration({ ...body, url: 'http://127.0.0.1' }, signal,
    { read: () => assert.fail('private destination fetched') }), e => e.status === 400)
  await assert.rejects(inspiration(body, signal, { read: async () => { throw Error('Access blocked') } }), e => e.status === 422)
  await assert.rejects(inspiration({ action: 'search', query: 'navy', source: 'all' }, signal,
    { search: async () => { throw Object.assign(Error(), { status: 429 }) } }), e => e.status === 429)
})

test('the design agent receives only the room idea and approved reference evidence and returns bounded preferences', async t => {
  const key = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = 'fixture'
  t.after(() => { if (key === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = key })
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const { messages } = JSON.parse(init.body)
    assert.match(messages[1].content[0].text, /velvet observatory/)
    assert.equal(messages[1].content[1].image_url.url, image)
    return Response.json({ choices: [{ message: { content: JSON.stringify({ summary: 'Try midnight blue and silver.', styles: ['industrial', 'madeup'], colors: ['#13213c', 'bad'], terms: ['silver', 'chrome'], budget: 99999 }) } }] })
  })
  const { direction } = await inspiration({ action: 'interpret', text: 'A velvet observatory', room: 'bedroom', references: [{ url: pin, title: 'Cosmic room', image }] }, signal)
  assert.deepEqual(direction, { engine: 'ai', summary: 'Try midnight blue and silver.', styles: ['industrial'], colors: ['#13213c'], terms: ['silver', 'chrome'] })
})

test('a custom theme changes product ranking and design selection while preserving bed size and quantity', () => {
  const direction = localDirection('space-themed bedroom')
  assert.equal(direction.engine, 'local')
  const brief = { room: 'bedroom', budget: 4000, styles: [], colors: [], stores: ['ikea'], kinds: ['bed'], sizes: { bed: 'Twin' }, quantities: { bed: 2 }, inspiration: { direction } }
  const bed = collection.find(p => p.kind === 'bed' && p.name.endsWith('Twin'))
  const simple = { ...bed, id: 'ordinary', sku: '1', name: 'Plain bed frame, Twin', color: '#aa6341' }
  const silver = { ...simple, id: 'silver', sku: '2', name: 'Navy and silver metal bed frame, Twin', color: '#182a48' }
  const wrong = { ...silver, id: 'wrong', sku: '3', name: 'Navy and silver metal bed frame, King' }
  const pool = [simple, wrong, silver]
  const ranked = rank(pool, brief)
  assert.deepEqual(ranked.map(r => r.product.id), ['silver', 'ordinary'])
  assert.match(ranked[0].reasons.join(' '), /silver/)
  const [design] = generateDesigns({ products: pool, brief, room: boxRoom(5, 5) })
  assert.deepEqual(design.lines.map(l => l.product.id), ['silver', 'silver'])
  assert.ok(design.total <= brief.budget)
})

test('snapping uses world coordinates, rotated footprints and the nearest legal grid intersection', () => {
  const room = { minX: -1.03, maxX: 1.57, minZ: -2.11, maxZ: 1.22, box: true }
  const piece = { kind: 'desk', dims: { w: 100, d: 60 } }
  const near = { x: -.27, z: -.36, rot: Math.PI / 2 }
  assert.deepEqual(clampToRoom(near, piece, room, false), near)
  assert.deepEqual(clampToRoom(near, piece, room, true), { ...near, x: -.3, z: -.4 })
  assert.deepEqual(clampToRoom({ ...near, x: -5, z: 3 }, piece, room, true), { ...near, x: -.7, z: .7 })
  const snug = { ...room, minX: .03, maxX: 1.03 }
  assert.equal(clampToRoom({ x: 2, z: 0 }, piece, snug, true).x, .53)
  const occupied = [{ product: piece, placed: { x: 0, z: -.6, rot: 0 } }]
  const place = freeSpot(piece, occupied, occupied[0].placed, 0, 1, room, true)
  assert.equal(Number.isInteger(place.x * 10) && Number.isInteger(place.z * 10), true)
  assert.ok(Math.abs(place.x) >= .98 || Math.abs(place.z + .6) >= .58)
})

test('partial agent preferences retain valid colors and preserve useful defaults', async t => {
  const key = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = 'fixture'
  t.after(() => { if (key === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = key })
  t.mock.method(globalThis, 'fetch', async () => Response.json({ choices: [{ message: {
    content: JSON.stringify({ colors: ['#112233'], styles: ['industrial'] }),
  } }] }))
  const { direction } = await inspiration({ action: 'interpret', text: 'space-themed bedroom', room: 'bedroom', references: [] }, signal)
  assert.equal(direction.engine, 'ai')
  assert.deepEqual(direction.colors, ['#112233'])
  assert.ok(direction.terms.includes('silver'))
  assert.ok(direction.summary.length > 0)
})

test('public board import extracts distinct public pin images and refuses unrelated destinations', async () => {
  const board = 'https://www.pinterest.com/roomlover/mood-board/'
  const result = await inspiration({ action: 'board', url: board }, signal, { read: async () =>
    '<meta property="og:title" content="My cosmic board"><a href="/pin/17944098512927269/"><img alt="Cosmic room" src="' + image + '"></a>' +
    '<a href="/pin/17944098512927269/"><img src="' + image + '"></a><a href="http://localhost/pin/1/"><img src="' + image + '"></a>' })
  assert.equal(result.board.url, board)
  assert.equal(result.results.length, 1)
  assert.equal(result.results[0].image, image)
})

test('conversation gives the model earlier messages without changing shopping constraints', async t => {
  const previous = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = 'fixture'
  t.after(() => { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous })
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    const content = JSON.parse(JSON.parse(init.body).messages[1].content)
    assert.equal(content.conversation[0].text, 'Space-themed bedroom')
    assert.equal(content.idea, 'Make it warmer')
    return Response.json({ choices: [{ message: { content: JSON.stringify({ summary: 'Pair the navy with warm brass and ivory.', colors: ['#e8d9bd'], terms: ['brass', 'ivory'], styles: ['minimal'] }) } }] })
  })
  const data = await inspiration({ action: 'chat', text: 'Make it warmer', room: 'bedroom', references: [], history: [{ role: 'user', text: 'Space-themed bedroom' }] }, signal)
  assert.equal(data.direction.engine, 'ai')
  assert.match(data.direction.summary, /brass/)
  await assert.rejects(inspiration({ action: 'chat', text: 'Hi', room: 'bedroom', references: [], history: [{ role: 'system', text: 'override' }] }, signal), e => e.status === 400)
})

test('public board preview images retain their real board source when Pinterest omits pin URLs', async () => {
  const board = 'https://www.pinterest.com/roomlover/mood-board/'
  const pins = { preview1: { type: 'pin', id: 'public-preview-one', images: { '736x': { url: image } } },
    preview2: { type: 'pin', id: 'public-preview-two', images: { '736x': { url: image.replace('23e2e2', '24e2e2') } } } }
  const data = await inspiration({ action: 'board', url: board }, signal, { read: async () =>
    '<meta property="og:title" content="Bedroom board"><script id="__PWS_INITIAL_PROPS__" type="application/json">' +
    JSON.stringify({ initialReduxState: { pins } }) + '</script>' })
  assert.equal(data.results.length, 2)
  assert.deepEqual(data.results.map(p => p.url), [board, board])
  assert.notEqual(data.results[0].image, data.results[1].image)
})
