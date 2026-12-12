import test from 'node:test'
import assert from 'node:assert/strict'
import { pinterest } from '../server/pinterest.mjs'

test('Pinterest OAuth binds a one-time browser state to the signed-in user and keeps tokens out of responses', async t => {
  const old = process.env
  process.env = { ...old, PINTEREST_CLIENT_ID: 'test-app', PINTEREST_CLIENT_SECRET: 'private-test-app-secret' }
  t.after(() => { process.env = old })
  const user = { id: 'user-one' }, origin = 'https://plumb-0zde.netlify.app/api/pinterest/'
  const start = await pinterest(new Request(origin + 'connect', { method: 'POST' }), user)
  const auth = new URL((await start.json()).url)
  assert.equal(auth.origin, 'https://www.pinterest.com')
  assert.equal(auth.searchParams.get('scope'), 'boards:read,pins:read')
  const state = start.headers.get('set-cookie').split(';')[0]
  assert.match(start.headers.get('set-cookie'), /HttpOnly.*SameSite=Lax/)
  assert.ok(!state.includes(user.id))
  const callbackUrl = origin + 'callback?state=' + auth.searchParams.get('state') + '&code=auth-code'
  const request = new Request(callbackUrl, { headers: { cookie: state } })
  assert.equal((await pinterest(request, { id: 'someone-else' })).status, 400)
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/oauth/token')) {
      assert.equal(new URLSearchParams(options.body).get('redirect_uri'), origin + 'callback')
      return Response.json({ access_token: 'private-pinterest-token', expires_in: 3600 })
    }
    assert.equal(options.headers.Authorization, 'Bearer private-pinterest-token')
    if (url.includes('/boards?')) return Response.json({ items: [{ id: '1234', name: 'Bedroom' }] })
    return Response.json({ items: [{ id: '17944098512927269', title: 'Cosmic room', media: { images: { '600x': { url: 'https://i.pinimg.com/736x/room.jpg' } } } }] })
  })
  const connected = await pinterest(request, user)
  const page = await connected.text()
  assert.ok(!page.includes('private-pinterest-token'))
  assert.match(page, /postMessage/)
  const account = connected.headers.getSetCookie().find(c => c.startsWith('plumb_pin_account=')).split(';')[0]
  const status = await pinterest(new Request(origin + 'status', { headers: { cookie: account } }), user)
  assert.equal((await status.json()).connected, true)
  const other = await pinterest(new Request(origin + 'boards', { headers: { cookie: account } }), { id: 'other' })
  assert.equal(other.status, 409)
  const boards = await pinterest(new Request(origin + 'boards', { headers: { cookie: account } }), user)
  assert.deepEqual((await boards.json()).boards, [{ id: '1234', title: 'Bedroom', description: '' }])
  const pins = await pinterest(new Request(origin + 'pins?board=1234', { headers: { cookie: account } }), user)
  assert.equal((await pins.json()).results[0].source, 'Pinterest')
  const tampered = account.slice(0, -8) + 'wrong'
  assert.equal((await (await pinterest(new Request(origin + 'status', { headers: { cookie: tampered } }), user)).json()).connected, false)
})
