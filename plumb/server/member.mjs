import { randomBytes, timingSafeEqual } from 'node:crypto'
import { biltSessionConfigured, biltStore, digest, seal, unseal } from './bilt-state.mjs'
const MCP = 'https://mcp.bilt.com/mcp'
const TOKEN = 'https://www.bilt.com/realms/BILT/protocol/openid-connect/token'
const CLIENT = () => process.env.BILT_MCP_CLIENT_ID || 'hackathon-connector'
const reply = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
const fail = (status, error) => { throw reply({ error }, status) }
export const memberConfigured = () => biltSessionConfigured()
const cache = new Map(), refreshing = new Map()
async function rpc(token, method, params, context = {}) {
  const response = await fetch(MCP, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': context.version || '2025-03-26', ...(context.session ? { 'Mcp-Session-Id': context.session } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: randomBytes(8).toString('hex'), method, params }) })
  if (!response.ok) { await response.body?.cancel(); fail(response.status === 401 ? 401 : 502, response.status === 401 ? 'Reconnect your Bilt account.' : 'Bilt Member MCP is unavailable.') }
  context.session = response.headers.get('mcp-session-id') || context.session
  const text = await response.text()
  if (text.length > 2000000) fail(502, 'Bilt returned too much account data.')
  let data
  try {
    data = text.trim().startsWith('{') ? JSON.parse(text) : text.split('\n').filter(line => line.startsWith('data:')).map(line => {
      try { return JSON.parse(line.slice(5).trim()) } catch { return null }
    }).find(value => value?.result || value?.error)
  } catch { fail(502, 'Bilt returned an unreadable account response.') }
  if (!data || data.error || data.result?.isError) fail(502, 'Bilt could not complete this account lookup.')
  return data.result
}
async function initialize(token) {
  const context = {}
  const initialized = await rpc(token, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'Inlay move-in concierge', version: '1.0.0' } }, context)
  context.version = initialized?.protocolVersion || '2025-03-26'
  const notified = await fetch(MCP, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': context.version, ...(context.session ? { 'Mcp-Session-Id': context.session } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) })
  await notified.body?.cancel()
  if (!notified.ok) fail(502, 'Bilt could not initialize the connection.')
  return context
}
async function accountToken(user, store) {
  const key = 'member-' + digest(user.id)
  const record = await store.get(key, { type: 'json' })
  let account = record?.sealed && unseal(record.sealed)
  if (!account || account.user !== user.id) fail(409, 'Connect your Bilt account first.')
  if (account.until > Date.now() + 60000) return account.accessToken
  if (!account.refreshToken) fail(401, 'Reconnect your Bilt account.')
  if (refreshing.has(key)) return refreshing.get(key)
  const pending = (async () => {
    const response = await fetch(TOKEN, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', client_id: CLIENT(), refresh_token: account.refreshToken }) })
    if (!response.ok) { await response.body?.cancel(); fail(401, 'Reconnect your Bilt account.') }
    const next = await response.json()
    if (typeof next.access_token !== 'string') fail(401, 'Reconnect your Bilt account.')
    account = { ...account, accessToken: next.access_token, refreshToken: next.refresh_token || account.refreshToken, until: Date.now() + Math.min(900, Number(next.expires_in) || 900) * 1000 }
    await store.setJSON(key, { sealed: seal(account) })
    return account.accessToken
  })().finally(() => refreshing.delete(key))
  refreshing.set(key, pending)
  return pending
}
function payload(result) {
  if (result.structuredContent) return result.structuredContent
  const text = (result.content || []).filter(p => p.type === 'text').map(p => p.text).join('\n')
  try { return JSON.parse(text) } catch { return { text: text.slice(0, 600) } }
}
function pointsSummary(value) {
  const visit = (data, depth = 0) => {
    if (!data || typeof data !== 'object' || depth > 5) return null
    for (const [key, val] of Object.entries(data)) {
      if (/^(points_balance|pointsBalance|availablePoints|totalPoints|biltPoints|balance)$/i.test(key) && typeof val === 'number' && Number.isFinite(val) && val >= 0) return val
    }
    for (const val of Object.values(data)) { const found = visit(val, depth + 1); if (found !== null) return found }
    return null
  }
  return { balance: visit(value), text: typeof value.text === 'string' ? value.text : undefined }
}
function offersSummary(value) {
  const list = Array.isArray(value) ? value : value.offers || value.items || value.data?.offers || []
  return Array.isArray(list) ? list.slice(0, 6).map(offer => ({ title: String(offer.title || offer.name || 'Bilt offer').slice(0,150),
    description: String(offer.description || offer.summary || '').slice(0,300) })) : []
}
export async function member(request, user, store = biltStore()) {
  const url = new URL(request.url), action = url.pathname.split('/').at(-1)
  if (!memberConfigured()) return reply({ error: 'Bilt account connection is not configured.' }, 503)
  if (action === 'complete' && request.method === 'POST') {
    const raw = await request.text()
    if (raw.length > 30000) fail(400, 'Connection response is too large.')
    let body; try { body = JSON.parse(raw) } catch { fail(400, 'Invalid connection response.') }
    if (!/^[a-f0-9]{64}$/.test(body.pair || '') || typeof body.accessToken !== 'string' || body.accessToken.length > 16000 ||
      (body.refreshToken && (typeof body.refreshToken !== 'string' || body.refreshToken.length > 16000))) fail(400, 'Invalid Bilt connection.')
    const key = 'pair-' + digest(body.pair), record = await store.getWithMetadata(key, { type: 'json' })
    if (!record?.data?.user || record.data.until < Date.now() || record.data.consumed) fail(409, 'This Bilt connection has expired. Start again.')
    await initialize(body.accessToken)
    const claimed = await store.setJSON(key, { ...record.data, consumed: true }, { onlyIfMatch: record.etag })
    if (claimed?.modified === false) fail(409, 'This Bilt connection was already used.')
    const finish = randomBytes(32).toString('hex')
    await store.setJSON('finish-' + digest(finish), { user: record.data.user, until: Date.now() + 300000,
      sealed: seal({ user: record.data.user, accessToken: body.accessToken, refreshToken: body.refreshToken || null,
        until: Date.now() + Math.min(900, Math.max(1, Number(body.expiresIn) || 900)) * 1000 }) })
    return reply({ finish })
  }
  if (!user?.id) fail(401, 'Sign in to connect your Bilt account.')
  if (action === 'finish' && request.method === 'GET') {
    const ticket = url.searchParams.get('ticket')
    if (!/^[a-f0-9]{64}$/.test(ticket || '')) fail(400, 'Invalid Bilt connection.')
    const key = 'finish-' + digest(ticket), record = await store.getWithMetadata(key, { type: 'json' })
    if (!record?.data?.sealed || record.data.user !== user.id || record.data.until < Date.now() || record.data.consumed) fail(409, 'Open Bilt connection from the same signed-in room.io account.')
    const claimed = await store.setJSON(key, { user: user.id, consumed: true, until: record.data.until }, { onlyIfMatch: record.etag })
    if (claimed?.modified === false) fail(409, 'This connection was already used.')
    await store.setJSON('member-' + digest(user.id), { sealed: record.data.sealed })
    const nonce = randomBytes(16).toString('hex')
    return new Response('<!doctype html><title>Bilt connected</title><p>Bilt connected. You can return to room.io.</p><script nonce="' + nonce + '">window.opener?.postMessage({type:"inlay-bilt-connected"},location.origin);window.close()</script>', {
      headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; script-src 'nonce-" + nonce + "'; frame-ancestors 'none'" } })
  }
  if (action === 'status' && request.method === 'GET') {
    const record = await store.get('member-' + digest(user.id), { type: 'json' })
    const account = record?.sealed && unseal(record.sealed)
    return reply({ configured: true, connected: Boolean(account && account.user === user.id && (account.until > Date.now() || account.refreshToken)), connection: 'local-oauth', clientId: CLIENT() })
  }
  if (action === 'connect' && request.method === 'POST') {
    const pair = randomBytes(32).toString('hex')
    await store.setJSON('pair-' + digest(pair), { user: user.id, until: Date.now() + 600000 })
    return reply({ url: 'http://127.0.0.1:45454/connect?' + new URLSearchParams({ origin: url.origin, pair }), expiresIn: 600 })
  }
  if (action === 'disconnect' && request.method === 'POST') {
    await store.delete('member-' + digest(user.id)); cache.delete(user.id)
    return reply({ connected: false })
  }
  if (action === 'benefits' && request.method === 'GET') {
    const previous = cache.get(user.id)
    if (previous && previous.until > Date.now()) return reply(previous.data)
    const token = await accountToken(user, store), context = await initialize(token)
    const { tools = [] } = await rpc(token, 'tools/list', {}, context)
    // Only permit advertised read tools. No reservations, payments or card actions.
    const pointsTool = tools.find(tool => /^(get|list)_/.test(tool.name) && !/transaction|card|transfer|payment/i.test(tool.name) && /point.*balance|balance.*point/i.test(tool.name + ' ' + tool.description))
    const offersTool = tools.find(tool => tool.name === 'get_offers')
    const data = { source: 'Bilt Member MCP', updatedAt: new Date().toISOString(), points: null, offers: [], toolsUsed: [] }
    for (const tool of [pointsTool, offersTool].filter(Boolean)) {
      if (tool.inputSchema?.required?.length) continue
      const value = payload(await rpc(token, 'tools/call', { name: tool.name, arguments: {} }, context))
      data.toolsUsed.push(tool.name)
      if (tool === pointsTool) data.points = pointsSummary(value)
      else data.offers = offersSummary(value)
    }
    if (!data.toolsUsed.length) fail(502, 'Bilt did not advertise a supported account read tool.')
    cache.set(user.id, { data, until: Date.now() + 30000 })
    return reply(data)
  }
  return reply({ error: 'Bilt account operation not found.' }, 404)
}
