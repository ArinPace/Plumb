import React, { useState } from 'react'
import { Plus, Search, X } from 'lucide-react'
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
  const [browse, setBrowse] = useState(false)
  const [query, setQuery] = useState('')
  const extras = {
    bedroom: ['wardrobe', 'desk', 'hamper', 'vanity'],
    living: ['loveseat', 'recliner', 'buffet'],
    dining: ['buffet', 'bench'],
    office: ['standing', 'officechair', 'drawers'],
    kitchen: ['island', 'barstool', 'cart'],
  }
  const suggestions = [...extras[brief.room], ...roomById[brief.room].kinds]
  const available = (k) => !brief.kinds.includes(k)
  const matches = (k) =>
    available(k) &&
    (KINDS[k].label + ' ' + KINDS[k].plural + ' ' + k).toLowerCase().includes(query.trim().toLowerCase())
  const toggle = (k) => {
    const removing = !available(k)
    const sizes = { ...brief.sizes },
      quantities = { ...brief.quantities }
    if (removing) {
      delete sizes[k]
      delete quantities[k]
    }
    setBrief({
      ...brief,
      sizes,
      quantities,
      kinds: removing ? brief.kinds.filter((x) => x !== k) : [...brief.kinds, k],
      keep: brief.keep?.filter((x) => x !== k),
    })
  }
  const add = (k) => (
    <button
      type="button"
      key={k}
      className="piece-add"
      onClick={() => toggle(k)}
      aria-label={'Add ' + KINDS[k].label}
    >
      <Plus size={13} />
      {KINDS[k].label}
    </button>
  )
  return (
    <fieldset className="field furniture-field">
      <legend>
        Furniture <span className="legend-note">{brief.kinds.length} selected</span>
      </legend>
      <div className="piece-list">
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
                  onChange={(e) =>
                    setBrief({
                      ...brief,
                      quantities: { ...brief.quantities, [k]: Number(e.target.value) },
                      keep: brief.keep?.filter((v) => v !== k),
                    })
                  }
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
                  onClick={() => toggle(k)}
                >
                  <X size={15} />
                </button>
              </div>
            </div>
          )
        })}
      </div>
      {!!suggestions.filter(available).length && !browse && (
        <div className="piece-suggestions">{suggestions.filter(available).slice(0, 4).map(add)}</div>
      )}
      <button
        className="browse-pieces"
        type="button"
        aria-expanded={browse}
        onClick={() => {
          setBrowse(!browse)
          setQuery('')
        }}
      >
        {browse ? <X size={15} /> : <Search size={15} />}{' '}
        {browse ? 'Close furniture catalog' : 'Browse all furniture'}
      </button>
      {browse && (
        <div className="piece-library">
          <input
            type="search"
            autoFocus
            aria-label="Search furniture"
            placeholder="Search furniture"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {Object.entries(groups).map(
            ([group, kinds]) =>
              kinds.some(matches) && (
                <div key={group}>
                  <h4>{group}</h4>
                  <div className="piece-suggestions">{kinds.filter(matches).map(add)}</div>
                </div>
              ),
          )}
          {!Object.keys(KINDS).some(matches) && <p className="muted small">No more matching pieces.</p>}
        </div>
      )}
    </fieldset>
  )
}
