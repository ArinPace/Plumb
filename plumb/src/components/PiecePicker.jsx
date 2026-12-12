import React, { useState } from 'react'
import { Minus, Plus, Search, X } from 'lucide-react'
import { KINDS, roomById, SET_QTY } from '../lib/catalog.js'
import { sizeOptions } from '../lib/sizes.js'

const groups = {
  'Beds & seating': [
    'bed',
    'daybed',
    'sofa',
    'sleeper',
    'loveseat',
    'armchair',
    'recliner',
    'chaise',
    'chair',
    'officechair',
    'folding',
    'bench',
    'pouf',
    'stool',
    'barstool',
  ],
  'Tables & desks': [
    'desk',
    'standing',
    'gaming',
    'dtable',
    'coffee',
    'side',
    'nightstand',
    'bartable',
    'vanity',
    'island',
  ],
  'Storage & organization': [
    'wardrobe',
    'dresser',
    'drawers',
    'cabinet',
    'display',
    'buffet',
    'media',
    'shelf',
    'rack',
    'shoe',
    'shoerack',
    'coat',
    'cart',
    'hamper',
  ],
  'Finishing touches': ['rug', 'floorlamp', 'mirror', 'plant', 'divider'],
}
export default function PiecePicker({ brief, setBrief }) {
  const [query, setQuery] = useState('')
  const extras = {
    bedroom: ['wardrobe', 'desk', 'hamper', 'vanity'],
    living: ['loveseat', 'recliner', 'buffet'],
    dining: ['buffet', 'bench'],
    office: ['standing', 'officechair', 'drawers'],
    kitchen: ['island', 'barstool', 'cart'],
  }
  const suggested = new Set([...roomById[brief.room].kinds, ...(extras[brief.room] || [])])
  const search = query.trim().toLowerCase()
  const matches = k => (KINDS[k].label + ' ' + KINDS[k].plural + ' ' + k).toLowerCase().includes(search)
  const sections = search ? Object.entries(groups) : [
    ['For your ' + roomById[brief.room].name.toLowerCase(), [...suggested]],
    ...Object.entries(groups).map(([title, kinds]) => [title, kinds.filter(k => !suggested.has(k))]),
  ]
  const quantityFor = kind => brief.quantities?.[kind] || SET_QTY[brief.room]?.[kind] || 1
  function setQuantity(kind, value) {
    const quantity = Math.min(12, Math.max(0, value))
    const sizes = { ...brief.sizes }
    const quantities = { ...brief.quantities }
    if (quantity === 0) {
      delete sizes[kind]
      delete quantities[kind]
    } else quantities[kind] = quantity
    const kinds = quantity === 0 ? brief.kinds.filter(k => k !== kind)
      : brief.kinds.includes(kind) ? brief.kinds : [...brief.kinds, kind]
    setBrief({
      ...brief,
      autoFurniture: false,
      furnitureConstraints: undefined,
      sizes,
      quantities,
      kinds,
      keep: brief.keep?.filter(k => k !== kind),
    })
  }
  function choice(kind) {
    const label = KINDS[kind].label
    if (!brief.kinds.includes(kind)) return <button type="button" key={kind}
      className="piece-add" aria-label={'Add ' + label} onClick={() => setQuantity(kind, 1)}>
      <Plus size={13} aria-hidden="true" />{label}
    </button>
    const quantity = quantityFor(kind)
    return <div key={kind} className="piece-add piece-stepper" role="group" aria-label={label + ' quantity controls'}>
      <span>{label}</span>
      <button type="button" aria-label={'Decrease ' + label + ' quantity'} onClick={() => setQuantity(kind, quantity - 1)}>
        <Minus size={14} aria-hidden="true" />
      </button>
      <output aria-label={label + ' selected quantity'} aria-live="polite">{quantity}</output>
      <button type="button" aria-label={'Increase ' + label + ' quantity'} disabled={quantity >= 12}
        onClick={() => setQuantity(kind, quantity + 1)}>
        <Plus size={14} aria-hidden="true" />
      </button>
    </div>
  }
  return (
    <fieldset className="field furniture-field">
      <legend>
        Furniture <span className="legend-note">{brief.autoFurniture ? 'Plumb’s picks' : brief.kinds.length ? brief.kinds.length + ' selected' : 'optional'}</span>
      </legend>
      {!brief.kinds.length && <p className="field-help furniture-auto-note">
        Leave this empty and Plumb will choose furniture to fit your room, theme and budget.
      </p>}
      {!!brief.kinds.length && <div className="piece-list">
        {brief.kinds.map((k) => {
          const options = sizeOptions(k)
          return (
            <div className="piece-row" key={k}>
              <strong>{KINDS[k].label}</strong>
              <div className="piece-controls">
                {!!options.length && (
                  <select
                    aria-label={KINDS[k].label + ' size'}
                    value={brief.sizes?.[k] || 'any'}
                    onChange={(e) =>
                      setBrief({
                        ...brief,
                        autoFurniture: false,
                        furnitureConstraints: undefined,
                        sizes: { ...brief.sizes, [k]: e.target.value },
                        keep: brief.keep?.filter((v) => v !== k),
                      })
                    }
                  >
                    <option value="any">
                      {k === 'bed' ? 'Any size' : k === 'rug' ? 'Any length' : 'Any width'}
                    </option>
                    {options.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  aria-label={KINDS[k].label + ' quantity'}
                  value={brief.quantities?.[k] || SET_QTY[brief.room]?.[k] || 1}
                  onChange={e => setQuantity(k, Number(e.target.value))}
                >
                  {Array.from({ length: 12 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      ×{i + 1}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="piece-remove"
                  aria-label={'Remove ' + KINDS[k].label}
                  onClick={() => setQuantity(k, 0)}
                >
                  <X size={15} />
                </button>
              </div>
            </div>
          )
        })}
      </div>}
      <label className="piece-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" aria-label="Search furniture" placeholder="Search all furniture"
          value={query} onChange={e => setQuery(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }} />
      </label>
      <div className="piece-library" aria-label="Available furniture">
        {sections.map(([group, kinds]) => {
          const visible = kinds.filter(matches)
          return visible.length > 0 && <div key={group}>
            <h4>{group}</h4>
            <div className="piece-suggestions">{visible.map(choice)}</div>
          </div>
        })}
        {!Object.keys(KINDS).some(matches) && <p className="muted small">No furniture matches “{query}”.</p>}
      </div>
    </fieldset>
  )
}
