import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlobsServer } from '@netlify/blobs/server'
import { setEnvironmentContext } from '@netlify/blobs'
import { account, authMode, requireUser } from '../server/account.mjs'

const origin = 'https://plumb.example.org'
let jwt = 'untrusted'
const req = (path, body) =>
  new Request(origin + '/api/account/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      origin,
      'Content-Type': 'application/json',
      authorization: 'Bearer untrusted',
      cookie: 'nf_jwt=' + jwt,
    },
    body: JSON.stringify(body),
  })
process.env.NETLIFY = 'true'
process.env.URL = origin
delete process.env.RESEND_API_KEY
delete process.env.PLUMB_NETLIFY_IDENTITY

test('Netlify uses Identity over HTTPS unless disabled or a mail sender is configured', () => {
  assert.equal(authMode(req('me')), 'identity')
  assert.equal(authMode(new Request('http://localhost')), null)
  delete process.env.NETLIFY
  process.env.SITE_ID = 'identity-test'
  assert.equal(authMode(req('me')), 'identity')
  process.env.PLUMB_NETLIFY_IDENTITY = '0'
  assert.equal(authMode(req('me')), null)
  delete process.env.PLUMB_NETLIFY_IDENTITY
})

test('only a confirmed, API-verified Netlify Identity session can open a private project', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'plumb-identity-'))
  const server = new BlobsServer({ directory, token: 'test' })
  const { port } = await server.start()
  t.after(async () => {
    delete globalThis.netlifyIdentityContext
    await server.stop()
    rmSync(directory, { recursive: true, force: true })
  })
  const edgeURL = 'http://127.0.0.1:' + port
  setEnvironmentContext({ edgeURL, uncachedEdgeURL: edgeURL, siteID: 'test', token: 'test' })
  const identity = origin + '/.netlify/identity'
  const nativeFetch = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (String(url) === identity + '/user') {
      const token = opts.headers.Authorization
      assert.equal(opts.redirect, 'error')
      if (token === 'Bearer test.invalid.signature') return new Response(null, { status: 401 })
      return Response.json({
        id: 'test',
        email: 'member@example.com',
        confirmed_at: token === 'Bearer test.member.signature' ? new Date().toISOString() : null,
      })
    }
    assert.equal(new URL(url).origin, edgeURL)
    return nativeFetch(url, opts)
  })
  const me = async () => (await account(req('me'))).json()
  assert.equal((await me()).user, null)
  assert.equal((await account(req('code', { email: 'member@example.com' }))).status, 405)
  globalThis.netlifyIdentityContext = {
    url: identity,
    token: 'operator-not-a-session',
    user: { sub: 'test', email: 'member@example.com' },
  }
  assert.equal((await me()).user, null)
  jwt = 'test.invalid.signature'
  await assert.rejects(requireUser(req('me')), (e) => e.status === 401)
  jwt = 'test.unconfirmed.signature'
  assert.equal((await account(req('projects'))).status, 401)
  jwt = 'test.member.signature'
  assert.equal((await requireUser(req('me'))).email, 'member@example.com')
  const saved = await account(req('projects', { name: 'Oak', project: { lines: [] } }))
  assert.equal(saved.status, 201)
  const listed = await account(req('projects'))
  assert.equal((await listed.json()).projects[0].name, 'Oak')
})
