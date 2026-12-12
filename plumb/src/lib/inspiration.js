import { STYLES } from './catalog.js'

export const MAX_REFERENCES = 4
export const MAX_IDEA = 400

const publishers = [
  ['Pinterest', /^(?:[a-z]{2}\.|www\.)?pinterest\.(?:com|co\.uk|ca|de|fr|com\.au)$/i,
    /^\/(?:pin\/(?:[\w%-]+--)?\d+|(?!(?:search|ideas|login|settings|pin|business|resource|oauth|shopping)\/)[\w-]+\/[\w%-]+)\/?$/i],
  ['Dezeen', /^(?:www\.)?dezeen\.com$/, /^\/\d{4}\/\d{2}\/\d{2}\/[\w%-]+\/?$/i],
  ['Architectural Digest', /^(?:www\.)?architecturaldigest\.com$/, /^\/(?:story|gallery)\/[\w%-]+\/?$/i],
  ['Apartment Therapy', /^(?:www\.)?apartmenttherapy\.com$/, /^\/[\w%-]+-\d+\/?$/i],
]

export function referencePage(value) {
  try {
    const u = new URL(value)
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.href.length > 1800) return null
    const entry = publishers.find(([, host, path]) => host.test(u.hostname) && path.test(u.pathname))
    if (!entry) return null
    if (entry[0] === 'Pinterest') {
      u.hostname = 'www.pinterest.com'
      const pin = u.pathname.match(/^\/pin\/(?:[\w%-]+--)?(\d+)\/?$/i)
      if (pin) u.pathname = '/pin/' + pin[1] + '/'
    }
    return { source: entry[0], url: u.origin + u.pathname }
  } catch { return null }
}

export function referenceImage(value, source) {
  try {
    const u = new URL(value)
    if (u.protocol !== 'https:' || u.port || u.username || u.password || u.href.length > 1800) return ''
    const domains = { Pinterest: 'pinimg.com', Dezeen: 'dezeen.com', 'Architectural Digest': 'architecturaldigest.com', 'Apartment Therapy': 'apartmenttherapy.info' }
    const domain = domains[source]
    return domain && (u.hostname === domain || u.hostname.endsWith('.' + domain)) ? u.href : ''
  } catch { return '' }
}

const cleanText = (value, max) => typeof value === 'string' ? value.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : ''
export function designReference(value) {
  const page = referencePage(value?.url)
  if (!page) return null
  return { ...page, title: cleanText(value.title, 150) || page.source, description: cleanText(value.description, 250), image: referenceImage(value.image, page.source) }
}

const themes = [
  [/\b(?:outer space|space[- ]theme\w*|space age|astral|cosmic|lunar|galaxy|celestial|astronaut|astronomy|spaceship|sci[- ]?fi)\b/i,
    'Midnight blues, brushed metal and globe lighting evoke a night sky.', ['industrial', 'minimal'], ['#182a48', '#abb3bd', '#eee7d4'], ['navy', 'chrome', 'silver', 'globe', 'metal']],
  [/\b(?:jungle|botanical|rainforest|forest|biophilic)\b/i,
    'Leafy greens, natural wood and woven textures bring in a woodland feel.', ['japandi'], ['#435640', '#967950', '#e6dfce'], ['green', 'oak', 'rattan', 'woven']],
  [/\b(?:art deco|gatsby|deco)\b/i,
    'Deep jewel tones, brass and curved silhouettes give the room an Art Deco feel.', ['classic', 'midcentury'], ['#285446', '#ab8950', '#272727'], ['brass', 'velvet', 'curved', 'fluted']],
  [/\b(?:seaside|nautical|beach|coastal|mediterranean)\b/i,
    'Sea blues, light wood and linen keep the room airy.', ['coastal'], ['#7796aa', '#e8e1d2', '#b49772'], ['linen', 'oak', 'blue', 'woven']],
  [/\b(?:cottagecore|cottage|farmhouse|country garden)\b/i,
    'Soft greens, cream and warm wood suggest a cottage interior.', ['classic'], ['#a5ac88', '#eee4d1', '#986e4f'], ['oak', 'pine', 'cream', 'floral']],
]
const stops = new Set('a an and as at be bedroom but by decor design dining for from home i in interior into is it kitchen like living me my of office on or room space style that the themed theme to very want with would'.split(' '))
const termsFrom = (text) => [...new Set((text.toLowerCase().match(/[a-z][a-z-]{2,24}/g) || []).filter(w => !stops.has(w)))].slice(0, 8)

export function localDirection(text = '', references = []) {
  const evidence = [text, ...references.flatMap(r => [r.title, r.description])].join(' ')
  const theme = themes.find(([pattern]) => pattern.test(evidence))
  const terms = termsFrom(evidence)
  if (theme) return { engine: 'local', summary: theme[1], styles: theme[2], colors: theme[3], terms: [...new Set([...theme[4], ...terms])].slice(0, 8) }
  const styles = STYLES.filter(s => evidence.toLowerCase().includes(s.name.toLowerCase()) || evidence.toLowerCase().includes(s.id)).slice(0, 2).map(s => s.id)
  return { engine: 'local', summary: terms.length ? 'Look for ' + terms.slice(0, 5).join(', ') + ' in the furniture listings.' : 'Add a color, material or motif to guide the furniture search.', styles, colors: [], terms }
}

// Only credit details actually present in a retailer listing.
export function matchingTerms(product, direction) {
  const words = new Set([product.name, product.colorName, product.variant, product.material, product.description]
    .filter(v => typeof v === 'string').join(' ').toLowerCase().match(/[a-z0-9]+/g) || [])
  return (Array.isArray(direction?.terms) ? direction.terms : []).slice(0, 8).filter(term =>
    typeof term === 'string' && /^[a-z0-9][a-z0-9 -]{1,31}$/i.test(term) &&
    term.toLowerCase().split(/[ -]+/).every(word => words.has(word)))
}

const livingPhotos = {
  minimal: '1600210492486-724fe5c67fb0',
  midcentury: '1618221195710-dd6b41faaea6',
  japandi: '1600210492493-0946911123ea',
  industrial: '1600607687920-4e2a09cf159d',
  coastal: '1616486338812-3dadae4b4ace',
  classic: '1600210491892-03d54c0aaf87',
}
export function inspirationPhoto(room, style) {
  if (room === 'living') return '/styles/' + livingPhotos[style] + '-big.jpg'
  return style === 'minimal' ? '/' + room + '.jpg' : '/styles/rooms/' + room + '-' + style + '.jpg'
}

export function referenceKey(reference) {
  return reference.url + (reference.image ? '#' + reference.image : '')
}
