// String Web Access. Keys stay in the function process. Never forward user headers,
// credentials or POST bodies to the destination website.
const BASE = 'https://request.usestring.ai/v1/'
const MAX_BYTES = 7 * 1024 * 1024

async function boundedText(response) {
  if (+response.headers.get('content-length') > MAX_BYTES) {
    await response.body?.cancel()
    throw new Error('String response exceeded the size limit')
  }
  let size = 0
  const chunks = []
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > MAX_BYTES) throw new Error('String response exceeded the size limit')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function serviceError(status, destination = false) {
  const service = destination ? 'Retailer' : 'String'
  const message =
    !destination && [401, 403].includes(status)
      ? 'String rejected the server credential'
      : status === 429
        ? service + ' rate limit reached'
        : service + ' returned HTTP ' + status
  return Object.assign(new Error(message), { status })
}

async function request(path, body, signal) {
  const key = (process.env.STRING_API_KEY || process.env.STRING_KEY)?.trim()
  if (!key) throw new Error('Set STRING_API_KEY on the server to enable live search')
  const timeout = AbortSignal.timeout(body.url?.includes('wayfair.com') ? 20000 : 11000)
  const response = await fetch(BASE + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, solveCaptcha: false }),
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw serviceError(response.status)
  }
  const status = Number(response.headers.get('x-status-code'))
  if (status && (status < 200 || status >= 300)) {
    await response.body?.cancel()
    throw serviceError(status, true)
  }
  return { text: await boundedText(response), finalUrl: response.headers.get('x-final-url') }
}

// Caller supplies a server-validated public URL. Use validateFinal to reject
// redirection to other retailers, products, geographies or landing pages.
export async function fetchWeb(url, { signal, format = 'markdown', validateFinal } = {}) {
  if (!['raw', 'markdown'].includes(format)) throw new Error('Unsupported page format')
  const { text, finalUrl } = await request('fetch', { url, format }, signal)
  if (finalUrl && validateFinal && !validateFinal(finalUrl)) throw new Error('Unexpected retailer redirect')
  return text
}

export async function searchWeb(query, { signal } = {}) {
  if (typeof query !== 'string' || !query.trim() || query.length > 400) throw new Error('Invalid search')
  // Default one page. searchCount can trigger up to 36 billable pages.
  const { text } = await request('search', { query, engine: 'brave', country: 'US', language: 'en' }, signal)
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('Invalid String search response')
  }
  if (!Array.isArray(data?.results)) throw new Error('Invalid String result list')
  return data.results.slice(0, 12).flatMap((r) => {
    if (typeof r?.url !== 'string' || r.url.length > 2048) return []
    let url
    try {
      url = new URL(r.url)
    } catch {
      return []
    }
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return []
    return [
      {
        title: String(r.title || '').slice(0, 200),
        url: url.href,
        snippet: String(r.snippet || '').slice(0, 600),
      },
    ]
  })
}

export async function searchImages(query, { signal } = {}) {
  const { text } = await request('search', { query, engine: 'google', searchType: 'images', safeSearch: true }, signal)
  const data = JSON.parse(text)
  if (!Array.isArray(data.images)) throw Error('String did not return image results.')
  return data.images.slice(0, 60)
}
