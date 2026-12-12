// Use the same handlers in Vite and Netlify. Never serve the server source or config.
import { Readable } from 'node:stream'
export function apiMiddleware(server) {
  server.middlewares.use(async (req, res, next) => {
    if (!req.url.startsWith('/api/')) return next()
    if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host)) {
      res.writeHead(403).end()
      return
    }
    try {
      const { handle } = await import('./api.mjs')
      const abort = new AbortController()
      res.once('close', () => {
        if (!res.writableFinished) abort.abort()
      })
      const request = new Request('http://' + req.headers.host + req.url, {
        method: req.method,
        headers: req.headers,
        signal: abort.signal,
        ...(['POST', 'PUT', 'PATCH'].includes(req.method) ? { body: Readable.toWeb(req), duplex: 'half' } : {}),
      })
      const response = await handle(request)
      res.writeHead(response.status, Object.fromEntries(response.headers))
      if (response.body) Readable.fromWeb(response.body).pipe(res)
      else res.end()
    } catch {
      if (!res.headersSent) res.writeHead(500)
      res.end('{"error":"Local service unavailable."}')
    }
  })
}
