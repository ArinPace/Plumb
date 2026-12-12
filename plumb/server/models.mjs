// Official retailer 3D files for the room editor. A browser cannot read them from
// the retailer's host, so this reads a fixed allowlist of public files and nothing else.
// Only the files are fetched here; products are still found through String.
export const MODEL_MAX = 6 * 1024 * 1024
const MODEL_TIMEOUT = 9000

// IKEA keeps one file per product number. Not every product has one; the editor
// keeps its own model when the answer is missing.
export const IKEA_MODEL = 'https://web-api.ikea.com/us/en/rotera/static/models/'
export function ikeaModelUrl(sku) {
  return /^\d{8}$/.test(String(sku ?? '')) ? IKEA_MODEL + sku + '-mini.glb' : null
}

// The only addresses this will read: one IKEA file per product number.
export function allowedModel(input) {
  try {
    const url = new URL(input)
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.search || url.hash) return null
    const ikea =
      url.hostname === 'web-api.ikea.com' &&
      url.pathname.match(/^\/us\/en\/rotera\/static\/models\/(\d{8}-mini\.glb)$/)
    return ikea && ikeaModelUrl(ikea[1].slice(0, 8)) === url.href ? url.href : null
  } catch {
    return null
  }
}

// Files are public, so this has no account to count against. Keep a per-client
// ceiling on each instance instead of letting one browser fan out without limit.
const served = new Map()
function allowClient(request) {
  const key = request.headers.get('x-nf-client-connection-ip') || 'local'
  const now = Date.now()
  const record = served.get(key)
  const current = record && record.until > now ? record : { n: 0, until: now + 3600000 }
  if (current.n >= 600) return false
  current.n++
  served.delete(key)
  served.set(key, current)
  if (served.size > 5000) served.delete(served.keys().next().value)
  return true
}

export async function model(request) {
  const source = allowedModel(new URL(request.url).searchParams.get('url'))
  if (!source || !allowClient(request)) return Response.json({ error: 'Unsupported model.' }, { status: 404 })
  try {
    const response = await fetch(source, {
      redirect: 'error',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(MODEL_TIMEOUT)]),
    })
    if (!response.ok) {
      await response.body?.cancel()
      return Response.json({ error: 'Model unavailable.' }, { status: response.status === 404 ? 404 : 502 })
    }
    // Netlify caps a function response at 6 MB; larger files keep the generated model.
    if (Number(response.headers.get('content-length')) > MODEL_MAX) {
      await response.body?.cancel()
      return Response.json({ error: 'Model too large.' }, { status: 413 })
    }
    const file = new Uint8Array(await response.arrayBuffer())
    if (file.length > MODEL_MAX || file.length < 20) return Response.json({ error: 'Model too large.' }, { status: 413 })
    const view = new DataView(file.buffer)
    const json = new TextDecoder().decode(file.subarray(20, 20 + view.getUint32(12, true)))
    const document = JSON.parse(json)
    if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== file.length)
      throw new Error('Invalid GLB')
    // Self-contained files only: nothing the browser would fetch from somewhere else.
    if ([...(document.images || []), ...(document.buffers || [])].some((resource) => resource.uri != null))
      throw new Error('External resource')
    return new Response(file, {
      headers: {
        'Content-Type': 'model/gltf-binary',
        'Content-Length': String(file.length),
        'Cache-Control': 'public, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    return Response.json({ error: 'Model unavailable.' }, { status: 502 })
  }
}
