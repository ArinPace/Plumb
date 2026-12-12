import assert from 'node:assert/strict'
import test from 'node:test'
import { allowedModel, MODEL_MAX, model } from '../server/models.mjs'

const file = (sku) => 'https://web-api.ikea.com/us/en/rotera/static/models/' + sku + '-mini.glb'
const call = (url, ip) =>
  model(new Request('http://localhost:5173/api/model?url=' + encodeURIComponent(url), { headers: ip ? { 'x-nf-client-connection-ip': ip } : {} }))
const glb = (extra = {}) => {
  const json = new TextEncoder().encode(JSON.stringify({ asset: { version: '2.0' }, buffers: [{ byteLength: 0 }], ...extra }))
  const length = json.length + (4 - (json.length % 4)) % 4
  const bytes = new Uint8Array(12 + 8 + length).fill(0x20, 20 + json.length)
  const view = new DataView(bytes.buffer)
  ;[0x46546c67, 2, bytes.length, length, 0x4e4f534a].forEach((n, i) => view.setUint32(i * 4, n, true))
  bytes.set(json, 20)
  return bytes
}
const reply = (bytes, headers = {}) => new Response(Uint8Array.from(bytes), { headers: { 'content-length': String(bytes.length), ...headers } })
async function withFetch(request, respond) {
  const saved = globalThis.fetch
  const asked = []
  globalThis.fetch = (url, init) => {
    asked.push([url, init?.method])
    return Promise.resolve().then(() => respond(url))
  }
  try {
    return { asked, result: await request() }
  } finally {
    globalThis.fetch = saved
  }
}

test('the model reader accepts one official IKEA file per product number and nothing else', () => {
  assert.equal(allowedModel(file('30449908')), file('30449908'))
  for (const url of [
    file('30449908').replace('-mini.glb', '.glb'),
    file('30449908').replace('web-api.ikea.com', 'web-api.ikea.com.evil.example'),
    file('30449908').replace('https:', 'http:'),
    file('30449908') + '?x=1',
    file('30449908') + '#x',
    file('30449908').replace('/models/', '/models/../data/'),
    file('30449908s'),
    'https://user:pw@web-api.ikea.com/us/en/rotera/static/models/30449908-mini.glb',
    'https://web-api.ikea.com:8443/us/en/rotera/static/models/30449908-mini.glb',
    'file:///etc/passwd',
    'not a url',
  ])
    assert.equal(allowedModel(url), null, url)
  assert.equal(allowedModel(null), null)
})

test('an official file is passed through as a self-contained model with a day of caching', async () => {
  const bytes = glb({ extensionsUsed: ['KHR_draco_mesh_compression', 'EXT_texture_webp'] })
  const { asked, result } = await withFetch(
    () => call(file('30449908')),
    () => reply(bytes, { 'content-type': 'model/gltf-binary' }),
  )
  assert.deepEqual(asked, [[file('30449908'), undefined]])
  assert.equal(result.status, 200)
  assert.equal(result.headers.get('content-type'), 'model/gltf-binary')
  assert.equal(result.headers.get('cache-control'), 'public, max-age=86400')
  assert.deepEqual(new Uint8Array(await result.arrayBuffer()), bytes)
})

test('a product without a file, an oversized file and a broken file keep the editor model', async () => {
  const missing = await withFetch(() => call(file('00000001')), () => new Response('nope', { status: 404 }))
  assert.equal(missing.result.status, 404)
  const large = await withFetch(() => call(file('30449908')), () => new Response('x', { headers: { 'content-length': String(MODEL_MAX + 1) } }))
  assert.equal(large.result.status, 413)
  const lies = await withFetch(() => call(file('30449908')), () => new Response('x'.repeat(40)))
  assert.equal(lies.result.status, 502)
  const external = await withFetch(() => call(file('30449908')), () => reply(glb({ images: [{ uri: 'https://evil.example/t.jpg' }] })))
  assert.equal(external.result.status, 502)
  const offline = await withFetch(() => call(file('30449908')), () => Promise.reject(new Error('offline')))
  assert.equal(offline.result.status, 502)
})

test('an address outside the allowlist is never fetched and one client cannot fan out without end', async () => {
  const blocked = await withFetch(() => call('https://evil.example/a.glb'), () => reply(glb()))
  assert.equal(blocked.result.status, 404)
  assert.equal(blocked.asked.length, 0)
  const real = globalThis.fetch
  let asks = 0
  globalThis.fetch = () => {
    asks++
    return Promise.resolve(reply(glb()))
  }
  try {
    for (let n = 0; n < 601; n++) {
      const response = await call(file('30449908'), '203.0.113.7')
      assert.equal(response.status, n < 600 ? 200 : 404, 'request ' + n)
    }
    assert.equal(asks, 600)
    assert.equal((await call(file('30449908'), '203.0.113.8')).status, 200)
  } finally {
    globalThis.fetch = real
  }
})
