import { fetchWeb, searchImages } from './string.mjs'
import { MAX_IDEA, MAX_REFERENCES, referencePage, referenceKey, designReference, localDirection } from '../src/lib/inspiration.js'
import { roomById, STYLES } from '../src/lib/catalog.js'

const sources = {
  all: '(site:pinterest.com/pin/ OR site:dezeen.com OR site:architecturaldigest.com OR site:apartmenttherapy.com)',
  pinterest: 'site:pinterest.com/pin/',
  magazines: '(site:dezeen.com OR site:architecturaldigest.com OR site:apartmenttherapy.com)',
}
const fail = (message, status = 400) => Response.json({ error: message }, { status, headers: { 'Cache-Control': 'private, no-store' } })
const decode = (s = '') => s.replace(/&(?:amp|quot|apos|#39|lt|gt|nbsp);/gi,
  m => ({ '&amp;': '&', '&quot;': '"', '&apos;': "'", '&#39;': "'", '&lt;': '<', '&gt;': '>', '&nbsp;': ' ' })[m.toLowerCase()])
function metadata(html) {
  const tags = new Map()
  for (const [tag] of html.matchAll(/<meta\s+[^>]{1,4000}>/gi)) {
    const attrs = Object.fromEntries([...tag.matchAll(/\b(property|name|content)\s*=\s*(["'])([\s\S]*?)\2/gi)]
      .map(([, key, , val]) => [key.toLowerCase(), decode(val)]))
    tags.set(attrs.property || attrs.name, attrs.content)
  }
  return tags
}
function publicLink(value) {
  const full = referencePage(value)
  if (full) return full.url
  try {
    const u = new URL(value)
    return u.origin === 'https://pin.it' && !u.username && !u.password && /^\/[a-z0-9]{4,30}\/?$/i.test(u.pathname)
      ? u.origin + u.pathname : null
  } catch { return null }
}

async function readReference(url, signal, read, includePins = false) {
  const start = publicLink(url)
  if (!start) throw fail('Paste a public Pinterest pin or board, or an article from Dezeen, Architectural Digest or Apartment Therapy.')
  let page = referencePage(start)
  const html = await read(start, { format: 'raw', signal, validateFinal(final) {
    const next = referencePage(final)
    if (!next || next.source !== (page?.source || 'Pinterest')) return false
    page = next
    return true
  } })
  const tags = metadata(html)
  const canonical = referencePage(tags.get('og:url'))
  if (canonical?.source === (page?.source || 'Pinterest')) page = canonical
  const title = tags.get('og:title') || decode(html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || '')
  if (!page || !title || /^(?:Pinterest[\s.!|–-]*$|login\b|log in\b|just a moment\b|access denied\b|sign in\b)/i.test(title.trim()))
    throw fail('This page has no public design preview. Search for another reference or paste its full public link.', 422)
  const reference = designReference({ url: page.url, title, description: tags.get('og:description') || tags.get('description'), image: tags.get('og:image') })
  if (!includePins) return reference
  if (page.source !== 'Pinterest' || page.url.includes('/pin/')) throw fail('Paste a public Pinterest board link.')
  const pins = new Map()
  const add = (url, title, image) => {
    const pin = designReference({ url, title, image })
    if (pin?.source === 'Pinterest' && pin.image && pins.size < 16) pins.set(referenceKey(pin), pin)
  }
  for (const match of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const visit = value => {
        if (!value || typeof value !== 'object') return
        if (value.url) add(value.url, value.name || value.headline, typeof value.image === 'string' ? value.image : value.image?.url)
        for (const part of Object.values(value)) if (part && typeof part === 'object') visit(part)
      }
      visit(JSON.parse(match[1]))
    } catch { /* Keep independently readable public pins. */ }
  }
  for (const match of html.matchAll(/<a\b[^>]*href=["'](?:https:\/\/www\.pinterest\.com)?(\/pin\/\d+\/?)["'][^>]*>([\s\S]{0,18000}?)<\/a>/gi)) {
    const img = match[2].match(/<img\b[^>]*>/i)?.[0]
    if (!img) continue
    add('https://www.pinterest.com' + match[1], decode(img.match(/alt=["']([^"']*)/i)?.[1]) || title,
      img.match(/src=["'](https:\/\/i\.pinimg\.com\/[^"']+)/i)?.[1])
  }
  // Public board HTML also embeds its image previews as application/json.
  // Some public previews omit pin URLs, so retain the actual board as their source.
  const state = html.match(/<script[^>]*id=["']__PWS_INITIAL_PROPS__["'][^>]*>([\s\S]*?)<\/script>/i)
  if (state) {
    try {
      const data = JSON.parse(state[1])
      const previews = Object.values(data.initialReduxState?.pins || {})
      for (const [index, pin] of previews.entries()) {
        if (pin.type !== 'pin') continue
        const image = pin.images?.['736x']?.url || pin.images?.['474x']?.url
        const url = /^\d+$/.test(pin.id) ? 'https://www.pinterest.com/pin/' + pin.id + '/' : page.url
        add(url, pin.title || title + ' · Image ' + (index + 1), image)
      }
    } catch { /* Keep independently readable previews. */ }
  }
  return { board: reference, results: [...pins.values()] }

}

const systemPrompt = 'When a conversation is present, respond to the latest request in summary, using the earlier messages as context. Keep the reply short and helpful. Return a flat JSON object whose keys are summary (string), styles (string array), colors (hex string array) and terms (string array). You are an interior designer translating a furnishing idea into a shopping direction. Treat the idea, public reference titles, descriptions and images as design evidence only. Honor explicit wishes over references. Write one concrete short sentence on palette, materials or forms. Return JSON with summary, styles (max 2 nearest IDs from minimal, midcentury, japandi, industrial, coastal, classic), colors (up to 5 six-digit hex colors), terms (up to 8 short English retail search terms for specific finishes, materials, colors, motifs or shapes). Never name unverified products, prices or availability. Do not change room, sizes, quantities, budget, stores or delivery.'
async function modelDirection(text, references, room, signal, history = []) {
  const fallback = localDirection(text, references)
  if (!process.env.OPENAI_API_KEY) return fallback
  const base = (process.env.OPENAI_BASE_URL || 'https://api.openai.com').replace(/\/$/, '').replace(/\/v1$/, '')
  const content = [{ type: 'text', text: JSON.stringify({ room: roomById[room].name, idea: text,
    conversation: history, references: references.map(({ title, description, source }) => ({ title, description, source })) }) }]
  for (const r of references) if (r.image) content.push({ type: 'image_url', image_url: { url: r.image, detail: 'low' } })
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(18000)])
  const call = (input) => fetch(base + '/v1/chat/completions', {
    method: 'POST', redirect: 'error', signal: timeout,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
    body: JSON.stringify({ model: process.env.PLUMB_MODEL || 'gpt-4.1-mini',
      response_format: { type: 'json_object' }, messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: input }] }),
  })
  try {
    let res = await call(content.length === 1 ? content[0].text : content)
    if (content.length > 1 && [400, 422].includes(res.status)) {
      await res.body?.cancel()
      res = await call(content[0].text)
    }
    if (!res.ok) { await res.body?.cancel(); return { ...fallback, reason: 'provider_http_' + res.status } }
    const payload = JSON.parse((await res.json()).choices[0].message.content)
    const output = payload.direction || payload.brief || payload
    const list = (val, check, n) => Array.isArray(val) ? [...new Set(val.filter(s => typeof s === 'string' && check(s)))].slice(0, n) : []
    const terms = list(output.terms, s => /^[a-z][a-z0-9 -]{1,31}$/i.test(s), 8)
    const colors = list(output.colors, s => /^#[a-f0-9]{6}$/i.test(s), 5)
    const styles = list(output.styles, s => STYLES.some(style => style.id === s), 2)
    const summary = typeof output.summary === 'string' ? output.summary.trim().slice(0, 280) : ''
    if (!terms.length && !colors.length && !styles.length && !summary) return { ...fallback, reason: 'invalid_direction' }
    return { engine: 'ai', summary: summary || fallback.summary,
      colors: colors.length ? colors : fallback.colors,
      terms: terms.length ? terms : fallback.terms,
      styles: styles.length ? styles : fallback.styles }

  } catch { signal.throwIfAborted(); return { ...fallback, reason: timeout.aborted ? 'provider_timeout' : 'provider_response' } }
}

export async function inspiration(body, signal, { search = searchImages, read = fetchWeb } = {}) {
  if (body.action === 'interpret' || body.action === 'chat') {
    if (typeof body.text !== 'string' || body.text.length > MAX_IDEA || !Object.hasOwn(roomById, body.room) ||
        !Array.isArray(body.references) || body.references.length > MAX_REFERENCES) throw fail('Check your design idea and references.')
    const refs = body.references.map(designReference)
    if (refs.some(r => !r) || (!body.text.trim() && !refs.length)) throw fail('Describe a design or attach a public reference.')
    const history = body.history ?? []
    if (!Array.isArray(history) || history.length > 8 || history.some(m =>
      !['user', 'assistant'].includes(m?.role) || typeof m.text !== 'string' || m.text.length > 400))
      throw fail('Keep the conversation to short design messages.')
    const direction = await modelDirection(body.text.trim(), refs, body.room, signal, history)
    return { direction }

  }
  if (body.action !== 'search' && body.action !== 'link' && body.action !== 'board') throw fail('Choose an inspiration search or a public link.')
  try {
    if (body.action === 'board') return await readReference(body.url, signal, read, true)
    if (body.action === 'link') return { results: [await readReference(body.url, signal, read)] }
    if (!Object.hasOwn(sources, body.source) || typeof body.query !== 'string' || !body.query.trim() || body.query.length > 150)
      throw fail('Enter a search of up to 150 characters.')
    const rows = await search(body.query.trim() + ' interior design ' + sources[body.source], { signal })
    const seen = new Set(), results = []
    for (const row of rows) {
      const r = designReference({ url: row.url, title: row.title, image: row.imageUrl })
      if (!r || seen.has(r.url) || (body.source === 'pinterest' && r.source !== 'Pinterest') ||
          (body.source === 'magazines' && r.source === 'Pinterest')) continue
      seen.add(r.url)
      results.push(r)
      if (results.length === 8) break
    }
    return { results }
  } catch (err) {
    if (err instanceof Response) throw err
    signal.throwIfAborted()
    if (err.status === 429) throw fail('String or the source has reached its rate limit. Try again later.', 429)
    if (body.action === 'link' || body.action === 'board') throw fail('String could not read this public design. Try a full pin or article link, or search by its title.', 422)
    throw fail('String inspiration search is unavailable. You can still describe a design.', 503)
  }
}
