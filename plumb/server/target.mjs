// Target identifies each sellable variant by TCIN. A family page can contain several
// different colors, prices and dimensions, even when it has just one visible title.
export function targetIdentity(url) {
  if (url.hostname.replace(/^www\./, '') !== 'target.com') return null
  const match = url.pathname.match(/^\/p\/(?:[a-z0-9-]+\/)?-\/A-(\d{8,10})\/?$/i)
  if (!match) return null
  const selected = url.searchParams.get('preselect')
  if (selected !== null && !/^\d{8,10}$/.test(selected)) return null
  const sku = selected || match[1]
  return { store: 'target', sku, url: 'https://www.target.com/p/-/A-' + sku }
}

function exactRows(doc, sku) {
  const rows = []
  const visit = value => {
    if (!value || typeof value !== 'object') return
    if (String(value.tcin) === sku && (value.item?.product_description || value.price)) rows.push(value)
    for (const part of Object.values(value)) if (part && typeof part === 'object') visit(part)
  }
  visit(doc)
  return rows
}

export function targetDetails(id, html, products, plain) {
  const source = html.match(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i)
  let rows = []
  if (source) {
    try { rows = exactRows(JSON.parse(source[1]), id.sku) } catch { /* Public structured offers can still supply the listing. */ }
  }
  const node = rows.find(r => r.item?.product_description?.title)
  const item = node?.item
  const product = products.find(p => {
    if (p.sku != null && String(p.sku) !== id.sku) return false
    try { return String(p.sku) === id.sku || targetIdentity(new URL(p.url || p.offers?.url))?.sku === id.sku }
    catch { return false }
  })
  const visible = plain(html)
  const specSku = visible.match(/\bTCIN\s*:\s*(\d{8,10})\b/i)?.[1]
  const selected = specSku === id.sku
  if (!item && !product && !selected) return null
  const title = item?.product_description.title || product?.name || (selected && html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1])
  if (!title) return null

  const offers = [].concat(product?.offers || []).filter(offer => {
    if (offer['@type'] === 'AggregateOffer' || (offer.priceCurrency && offer.priceCurrency !== 'USD')) return false
    if (!offer.url) return String(product?.sku) === id.sku
    try { return targetIdentity(new URL(offer.url))?.sku === id.sku } catch { return false }
  })
  const prices = new Set(offers.map(o => Number(o.price)).filter(v => v > 0))
  for (const r of rows) {
    if (r.price?.currency_code && r.price.currency_code !== 'USD') continue
    if (Number(r.price?.current_retail) > 0) prices.add(Number(r.price.current_retail))
  }
  // Restrict DOM prices to the actual item price element of the selected TCIN.
  // Cart thresholds, protection plans, related products and installments also show dollar figures.
  if (!prices.size && selected) {
    const priceElement = html.match(/<([a-z\d]+)\b[^>]*\bdata-test=["']product-price["'][^>]*>([\s\S]{1,450}?)<\/\1>/i)
    const match = priceElement && plain(priceElement[2]).match(/^\$([\d,]+(?:\.\d{2})?)(?:\s+reg\.?\s+\$[\d,.]+)?$/i)
    if (match) prices.add(Number(match[1].replaceAll(',', '')))
  }
  const [price] = prices
  if (prices.size !== 1 || !Number.isFinite(price) || price > 100000) return null
  const availability = offers.map(o => String(o.availability || '')).join(' ')
  if (/OutOfStock|PreOrder|BackOrder|Discontinued|SoldOut/i.test(availability) ||
      (selected && /data-test=["'](?:soldOutBlock|outOfStockButton)["']/i.test(html))) return null
  const detail = item?.product_description
  const specs = (detail?.bullet_descriptions || []).map(plain)
  const overall = specs.find(s => /^Dimensions \(Overall\):/i.test(s)) ||
    (selected && visible.match(/Dimensions \(Overall\):\s*([^:]{1,140})/i)?.[0]) || ''
  const axes = {}
  for (const m of overall.matchAll(/([\d.]+)\s*(Inches?|cm|["″])\s*\(([HWDL])\)/gi)) {
    const axis = { h: 'height', w: 'width', d: 'depth', l: 'length' }[m[3].toLowerCase()]
    axes[axis] = m[1] + ' ' + m[2]
  }
  const themes = item?.variation_info?.themes || []
  const color = themes.find(v => v.name === 'color')?.value || product?.color
  const image = item?.enrichment?.image_info?.primary_image?.url || [].concat(product?.image || [])[0]
  return { ...product, ...axes, name: plain(title).replace(/&#8482;|&trade;/gi, '™'), color, image: image?.url || image?.contentUrl || image,
    material: specs.find(s => /^Material:/.test(s))?.slice(9) || product?.material,
    offers: { price, availability: /InStock\b/i.test(availability) ? 'InStock' : 'unknown' } }
}
