import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlobsServer } from '@netlify/blobs/server'
import { setEnvironmentContext } from '@netlify/blobs'
import { account, requireUser } from '../server/account.mjs'

// No email or requests to cloud services. Each test file runs in an isolated Node process.
const directory = mkdtempSync(join(tmpdir(), 'plumb-account-'))
after(() => rmSync(directory, { recursive: true, force: true }))
delete process.env.NETLIFY
delete process.env.SITE_ID
delete process.env.RESEND_API_KEY
process.env.HOME = directory
process.env.PLUMB_LOCAL_AUTH = '1'

function call(path, body, cookie = '', options = {}) {
  const url = options.url ?? 'http://localhost:5173'
  return account(
    new Request(url + '/api/account/' + path, {
      method: options.method || (body ? 'POST' : 'GET'),
      headers: { 'Content-Type': 'application/json', origin: options.origin || url, cookie },
      body: JSON.stringify(body),
    }),
  )
}

async function signIn(email) {
  const { localCode: code } = await (await call('code', { email })).json()
  assert.match(code, /^\d{6}$/)
  const verified = await call('verify', { email, code })
  assert.equal(verified.status, 200)
  const session = verified.headers.get('set-cookie')
  assert.match(session, /HttpOnly; SameSite=Lax/)
  return session.split(';')[0]
}

test('local mode requires an explicit opt-in on loopback, refuses remote requests', async () => {
  const email = 'alex@example.com'
  for (const url of ['https://plumb.test', 'http://localhost.bad.test', 'http://192.168.1.10']) {
    assert.equal((await call('code', { email }, '', { url })).status, 503)
  }
  assert.equal((await call('code', { email }, '', { origin: 'https://untrusted.example.com' })).status, 403)
  assert.equal((await call('code', { email: 'a@example.com,b@example.com' })).status, 400)
  assert.equal((await call('projects')).status, 401)
  await assert.rejects(requireUser(new Request('http://localhost/api/cart')), (e) => e.status === 401)
})

test('atomic single-use codes, attempt limit and short resend delay', async () => {
  const email = 'single@example.com'
  const { localCode: code } = await (await call('code', { email })).json()
  assert.equal((await call('code', { email })).status, 429)
  const results = await Promise.all([call('verify', { email, code }), call('verify', { email, code })])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 401])
  const other = 'blocked@example.com'
  const { localCode: realCode } = await (await call('code', { email: other })).json()
  for (let i = 0; i < 5; i++) {
    const wrongCode = realCode === '000000' ? '111111' : '000000'
    assert.equal((await call('verify', { email: other, code: wrongCode })).status, 401)
  }
  assert.equal((await call('verify', { email: other, code: realCode })).status, 401)
})

test('projects are private and signing out invalidates the session', async () => {
  const a = await signIn('Owner@Example.com')
  const b = await signIn('visitor@example.com')
  assert.equal(
    (await requireUser(new Request('http://localhost/api/cart', { headers: { cookie: a } }))).email,
    'owner@example.com',
  )
  const project = { room: { width: 350 }, brief: { budget: 2400 } }
  const save = await call('projects', { project, name: 'My studio' }, a)
  assert.equal(save.status, 201)
  const { item } = await save.json()
  assert.deepEqual((await (await call('projects', undefined, a)).json()).projects, [item])
  assert.deepEqual((await (await call('projects', undefined, b)).json()).projects, [])
  const path = 'projects/' + item.id
  assert.equal((await call(path, undefined, b)).status, 404)
  await call(path, undefined, b, { method: 'DELETE' })
  assert.deepEqual(await (await call(path, undefined, a)).json(), { project })
  assert.equal(
    (await call('projects', { project: { padding: 'x'.repeat(3_600_000) }, name: 'too big' }, a)).status,
    413,
  )
  await call(path, undefined, a, { method: 'DELETE' })
  assert.equal((await call(path, undefined, a)).status, 404)
  assert.equal((await call('logout', {}, a)).status, 200)
  assert.equal((await call('projects', undefined, a)).status, 401)
  assert.equal((await call('projects', undefined, b)).status, 200)
})

test('Netlify Blobs emulator and intercepted email exercise production sign-in without exposing a code', async (t) => {
  const server = new BlobsServer({ directory, token: 'test' })
  const { port } = await server.start()
  t.after(() => server.stop())
  const edgeURL = 'http://127.0.0.1:' + port
  setEnvironmentContext({ edgeURL, uncachedEdgeURL: edgeURL, siteID: 'test', token: 'test' })
  process.env.PLUMB_AUTH_SECRET = 's'.repeat(48)
  process.env.PLUMB_EMAIL_FROM = 'Plumb <test@example.org>'
  process.env.RESEND_API_KEY = 'test'
  const email = 'jane@example.org'
  const url = 'https://plumb.example.org'
  const nativeFetch = globalThis.fetch
  let mail
  t.mock.method(globalThis, 'fetch', async (target, options) => {
    if (String(target) === 'https://api.resend.com/emails') {
      mail = JSON.parse(options.body)
      return Response.json({ id: 'test' })
    }
    assert.equal(new URL(target).origin, edgeURL)
    return nativeFetch(target, options)
  })
  const sent = await call('code', { email }, '', { url })
  assert.deepEqual(await sent.json(), { sent: true })
  assert.deepEqual(mail.to, [email])
  const code = mail.text.match(/\d{6}/)[0]
  const verified = await call('verify', { email, code }, '', { url })
  const session = verified.headers.get('set-cookie')
  assert.match(session, /^__Host-plumb=.*; Secure$/)
  const cookie = session.split(';')[0]
  const saved = await call('projects', { name: 'Crème', project: { room: { width: 3 } } }, cookie, { url })
  assert.equal(saved.status, 201)
  const listed = await call('projects', undefined, cookie, { url })
  assert.deepEqual((await listed.json()).projects, [(await saved.json()).item])
})
