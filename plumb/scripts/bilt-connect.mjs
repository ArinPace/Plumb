// Bilt's hackathon OAuth client allows only this registered loopback callback.
// This companion exchanges the code locally, then transfers tokens directly to
// the app's backend using a one-time, account-bound pairing challenge.
import { createServer } from 'node:http'
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto'
const client = 'hackathon-connector'
const redirect = 'http://127.0.0.1:45454/callback'
const pending = new Map()
const allowed = origin => origin === 'https://plumb-0zde.netlify.app' || /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)
const html = message => '<!doctype html><meta charset="utf-8"><title>Bilt connection</title><body style="font:18px system-ui;max-width:600px;margin:80px auto;padding:24px;background:#faf9f5;color:#22352b">' + message + '</body>'
const server = createServer(async (request, response) => {
  try {
    if (!['127.0.0.1:45454','localhost:45454'].includes(request.headers.host)) { response.writeHead(403).end(); return }
    const url = new URL(request.url, 'http://127.0.0.1:45454')
    if (request.method !== 'GET') { response.writeHead(405).end(); return }
    response.setHeader('Cache-Control','no-store'); response.setHeader('Referrer-Policy','no-referrer')
    response.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
    if (url.pathname === '/connect') {
      const origin = url.searchParams.get('origin'), pair = url.searchParams.get('pair')
      if (!allowed(origin) || !/^[a-f0-9]{64}$/.test(pair || '')) { response.writeHead(400).end('Start this connection from your room.io account.'); return }
      const state = randomBytes(32).toString('hex'), verifier = randomBytes(32).toString('base64url')
      const challenge = createHash('sha256').update(verifier).digest('base64url')
      pending.set(state,{origin,pair,verifier,until:Date.now()+600000})
      for (const [key,value] of pending) if (value.until<Date.now()) pending.delete(key)
      const auth = new URL('https://www.bilt.com/realms/BILT/protocol/openid-connect/auth')
      auth.search = new URLSearchParams({client_id:client,redirect_uri:redirect,response_type:'code',scope:'openid member:account:manage',
        state,code_challenge:challenge,code_challenge_method:'S256',resource:'https://mcp.bilt.com/mcp'}).toString()
      response.writeHead(302,{Location:auth.href}).end(); return
    }
    if (url.pathname === '/callback') {
      const state = url.searchParams.get('state'), item = pending.get(state)
      pending.delete(state)
      if (!item || item.until<Date.now() || !url.searchParams.get('code') || url.searchParams.has('error')) { response.writeHead(400,{'Content-Type':'text/html'}).end(html('Bilt sign-in was canceled or expired. Return to room.io and connect again.')); return }
      const token = await fetch('https://www.bilt.com/realms/BILT/protocol/openid-connect/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
        headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:client,redirect_uri:redirect,code:url.searchParams.get('code'),code_verifier:item.verifier})})
      if (!token.ok) { await token.body?.cancel(); throw Error('OAuth exchange rejected') }
      const data = await token.json()
      const imported = await fetch(item.origin+'/api/member/complete',{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
        headers:{'Content-Type':'application/json'},body:JSON.stringify({pair:item.pair,accessToken:data.access_token,refreshToken:data.refresh_token,expiresIn:data.expires_in})})
      if (!imported.ok) { await imported.body?.cancel(); throw Error('Pairing rejected') }
      const {finish} = await imported.json()
      if (!/^[a-f0-9]{64}$/.test(finish || '')) throw Error('Invalid finish ticket')
      response.writeHead(302,{Location:item.origin+'/api/member/finish?ticket='+finish}).end(); return
    }
    response.writeHead(200,{'Content-Type':'text/html'}).end(html('The Bilt connection helper is ready. Select <strong>Connect Bilt</strong> inside room.io.'))
  } catch { response.writeHead(502,{'Content-Type':'text/html'}).end(html('Bilt could not complete the connection. Return to room.io and try again.')) }
})
server.listen(45454,'127.0.0.1',()=>console.log('Bilt connection helper ready on http://127.0.0.1:45454 (tokens are never logged).'))
