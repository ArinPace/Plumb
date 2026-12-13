import { randomUUID } from 'node:crypto'
import { handle } from '../../server/api.mjs'
// Server does not provide the legacy Function environment on every runtime.
// This entry point belongs exclusively to the existing production site.
process.env.NETLIFY ??= 'true'
process.env.URL ??= 'https://plumb-0zde.netlify.app'
const instance = randomUUID()
const startedAt = new Date().toISOString()
let requests = 0
export const config = { path: ['/api/inspiration', '/api/plans', '/api/furnish', '/api/revise', '/api/member/*', '/api/agent/status'] }
export default async function server(request) {
  requests++
  const path = new URL(request.url).pathname
  const response = path === '/api/agent/status'
    ? Response.json({ runtime: 'netlify-server', instance, startedAt, requests, features: ['inspiration', 'floor-plans', 'furnishing', 'design-revisions', 'bilt-member'] }, { headers: { 'Cache-Control': 'no-store' } })
    : await handle(request)
  response.headers.set('X-Inlay-Runtime', 'netlify-server')
  return response
}
