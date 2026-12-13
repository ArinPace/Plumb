import React from 'react'
import { ROOMS, STYLES, STORES, money } from '../lib/catalog.js'
import { BRIEF_COLORS, deltaE } from '../lib/color.js'
import { STRING_MODE } from '../lib/string.js'

export default function Brief({ brief, setBrief, read, room, building, onSearch, searching, hasPhoto }) {
  const toggle = (key, value, max) => {
    const cur = brief[key]
    if (cur.includes(value)) setBrief({ ...brief, [key]: cur.filter((v) => v !== value) })
    else setBrief({ ...brief, [key]: max && cur.length >= max ? [...cur.slice(1), value] : [...cur, value] })
  }
  const zipOk = brief.zip === '' || /^\d{5}$/.test(brief.zip)
  const budgetOk = brief.budget >= 100
  const storesOk = brief.stores.length > 0
  const problem = !storesOk ? 'Pick at least one store.' : !budgetOk ? 'Set a budget of at least $100.' : !zipOk ? 'ZIP codes are 5 digits.' : null

  const photoSwatches = read
    ? read.palette.filter((c, i, arr) => arr.findIndex((o) => deltaE(o.hex, c.hex) < 6) === i).slice(0, 5)
    : []

  return (
    <form
      className="panel-body brief"
      onSubmit={(e) => {
        e.preventDefault()
        if (!problem && !searching) onSearch()
      }}
    >
      {read && (
        <section className="room-read" aria-label="Room read">
          <h3 className="h-sm">Room read</h3>
          <p>
            Walls read as <Swatch hex={read.wall} /> {read.wallName}, floor as <Swatch hex={read.floor} /> {read.floorName}.{' '}
            {cap(read.light)}, {read.warmth} light.
          </p>
          {room ? (
            <p className="num">
              Room model: {room.width.toFixed(1)} × {room.depth.toFixed(1)} m, {room.height.toFixed(2)} m high
              {room.assumed && room.assumed.height ? ' (height assumed)' : ''}.{' '}
              {roomSummary(room)}
            </p>
          ) : building ? (
            <p className="muted">Building the room model…</p>
          ) : null}
        </section>
      )}

      <fieldset className="field">
        <legend>Room</legend>
        <div className="segmented" role="radiogroup">
          {ROOMS.map((r) => (
            <button
              type="button"
              key={r.id}
              role="radio"
              aria-checked={brief.room === r.id}
              className={brief.room === r.id ? 'on' : ''}
              onClick={() => setBrief({ ...brief, room: r.id })}
            >
              {r.name}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="field">
        <legend>
          Style <span className="legend-note">up to 2</span>
        </legend>
        <div className="chips">
          {STYLES.map((s) => (
            <button type="button" key={s.id} aria-pressed={brief.styles.includes(s.id)} className={'chip' + (brief.styles.includes(s.id) ? ' on' : '')} onClick={() => toggle('styles', s.id, 2)}>
              {s.name}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="field">
        <legend>
          Colors <span className="legend-note">{brief.colors.length ? `${brief.colors.length} chosen` : 'any'}</span>
        </legend>
        {photoSwatches.length > 0 && (
          <>
            <p className="field-help">From your photo</p>
            <div className="swatches">
              {photoSwatches.map((c) => (
                <ColorToggle key={c.hex} hex={c.hex} name={`Photo color ${c.hex}`} on={brief.colors.includes(c.hex)} onClick={() => toggle('colors', c.hex, 6)} />
              ))}
            </div>
            <p className="field-help">Or pick</p>
          </>
        )}
        <div className="swatches">
          {BRIEF_COLORS.map((c) => (
            <ColorToggle key={c.hex} hex={c.hex} name={c.name} on={brief.colors.includes(c.hex)} onClick={() => toggle('colors', c.hex, 6)} />
          ))}
        </div>
      </fieldset>

      <div className="field-row">
        <label className="field">
          <span className="label">Budget for the room</span>
          <span className="input-affix">
            <span className="affix">$</span>
            <input
              type="number"
              inputMode="numeric"
              min="100"
              step="50"
              value={brief.budget || ''}
              onChange={(e) => setBrief({ ...brief, budget: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
              aria-invalid={!budgetOk}
            />
          </span>
          <span className="quick">
            {[1500, 3000, 6000, 10000].map((b) => (
              <button type="button" key={b} className={'link-btn' + (brief.budget === b ? ' on' : '')} onClick={() => setBrief({ ...brief, budget: b })}>
                {money(b)}
              </button>
            ))}
          </span>
        </label>
        <label className="field field-zip">
          <span className="label">Deliver to ZIP</span>
          <input
            type="text"
            inputMode="numeric"
            maxLength={5}
            placeholder="10003"
            value={brief.zip}
            onChange={(e) => setBrief({ ...brief, zip: e.target.value.replace(/\D/g, '').slice(0, 5) })}
            aria-invalid={!zipOk}
          />
          {!zipOk && <span className="field-error">5 digits</span>}
        </label>
      </div>

      <fieldset className="field">
        <legend>
          Stores <span className="legend-note">{brief.stores.length} of {STORES.length}</span>
        </legend>
        <ul className="store-list">
          {STORES.map((s) => (
            <li key={s.id}>
              <label className="check">
                <input type="checkbox" checked={brief.stores.includes(s.id)} onChange={() => toggle('stores', s.id)} />
                <span className="check-name">{s.name}</span>
                <span className="check-band num" title="Price level">{s.band}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>

      <div className="brief-submit">
        <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={!!problem || searching}>
          {searching ? 'String is searching…' : hasPhoto ? 'Design my room' : 'Find furniture'}
        </button>
        <p className="submit-note">
          {problem ||
            (STRING_MODE === 'live'
              ? `String will search ${brief.stores.length} ${brief.stores.length === 1 ? 'store' : 'stores'} live.`
              : `Demo mode: String searches a sample catalog from ${brief.stores.length} ${brief.stores.length === 1 ? 'store' : 'stores'}.`)}
          {!hasPhoto && !problem ? ' Add a photo to see pieces in your room.' : ''}
        </p>
      </div>
    </form>
  )
}

function Swatch({ hex }) {
  return <span className="inline-swatch" style={{ background: hex }} aria-hidden="true" />
}

function ColorToggle({ hex, name, on, onClick }) {
  return (
    <button type="button" className={'swatch' + (on ? ' on' : '')} style={{ '--c': hex }} aria-pressed={on} aria-label={name} title={name} onClick={onClick}>
      <span />
    </button>
  )
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)

function roomSummary(room) {
  const n = (k) => room.wallItems.filter((i) => i.kind === k).length
  const parts = []
  const w = n('window'), d = n('door')
  if (w) parts.push(`${w} window${w > 1 ? 's' : ''}`)
  if (d) parts.push(`${d} door${d > 1 ? 's' : ''}`)
  if (room.items.length) parts.push(`${room.items.length} piece${room.items.length > 1 ? 's' : ''} already there`)
  const guessed = ['front', 'right', 'back', 'left'].filter((k) => room.assumed && room.assumed[k]).length
  const tail = guessed ? ` ${guessed} wall${guessed > 1 ? 's' : ''} not photographed, shown faint and placed 1.2 m from where you stood.` : ''
  return (parts.length ? cap(parts.join(', ')) + '.' : '') + tail
}
