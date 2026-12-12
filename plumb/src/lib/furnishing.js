import { KINDS, roomById } from './catalog.js'
import { parseRevision } from './designs.js'

const sets = {
  living: ['sofa', 'coffee', 'rug', 'floorlamp'],
  bedroom: ['bed', 'nightstand', 'dresser', 'rug'],
  office: ['desk', 'chair', 'shelf', 'floorlamp'],
  dining: ['dtable', 'chair', 'buffet', 'rug'],
  kitchen: ['dtable', 'chair', 'cart', 'shelf'],
}

// Explicit picks, sizes and quantities always take precedence over automatic furnishing.
export function chooseFurniture(brief, room = null) {
  if (brief.kinds?.length && !brief.autoFurniture) return brief
  const savedConstraints = brief.furnitureConstraints || { quantities: brief.quantities || {}, sizes: brief.sizes || {} }
  if (brief.autoFurniture) brief = { ...brief, kinds: [], quantities: savedConstraints.quantities, sizes: savedConstraints.sizes }
  const base = sets[brief.room] || roomById[brief.room]?.kinds || []
  const compact = brief.budget < 600 || (room && room.width * room.depth < 9)
  const kinds = base.slice(0, compact ? 2 : 4)
  const idea = [brief.inspiration?.text, brief.inspiration?.direction?.summary,
    ...(brief.inspiration?.direction?.terms || [])].filter(Boolean).join(' ')
  if (!compact) {
    if (/space|celestial|globe|ambient|cosmic|reading/i.test(idea) && !kinds.includes('floorlamp')) kinds.push('floorlamp')
    if (/botanical|jungle|forest|plant|biophilic/i.test(idea) && !kinds.includes('plant')) kinds.push('plant')
  }
  const interpreted = parseRevision(brief.inspiration?.text || '', { ...brief, kinds }, [])
  const furnitureConstraints = { quantities: interpreted.quantities || {}, sizes: interpreted.sizes || {} }
  const quantities = { ...furnitureConstraints.quantities }
  if (brief.room === 'dining' && !quantities.chair) quantities.chair = brief.budget < 800 ? 2 : 4
  if (brief.room === 'bedroom' && !quantities.nightstand) quantities.nightstand = compact ? 1 : 2
  return {
    ...brief,
    autoFurniture: true,
    kinds: interpreted.kinds,
    quantities: Object.fromEntries(Object.entries(quantities).filter(([kind]) => interpreted.kinds.includes(kind))),
    sizes: interpreted.sizes,
    furnitureConstraints,
  }
}

export function applyFurnitureChoice(brief, proposed) {
  if (brief.kinds?.length && !brief.autoFurniture) return brief
  const kinds = [...new Set((proposed?.kinds || []).filter(k => Object.hasOwn(KINDS, k)))].slice(0, 6)
  if (!kinds.length) return brief
  return {
    ...brief,
    autoFurniture: true,
    furnitureConstraints: proposed.furnitureConstraints || brief.furnitureConstraints,
    kinds,
    quantities: Object.fromEntries(Object.entries(proposed.quantities || {}).filter(([kind]) => kinds.includes(kind))),
    sizes: Object.fromEntries(Object.entries(proposed.sizes || {}).filter(([kind]) => kinds.includes(kind))),
  }
}
