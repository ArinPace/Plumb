import React, { useEffect, useRef, useState } from 'react'
import Inspiration from './Inspiration.jsx'
import { localDirection } from '../lib/inspiration.js'
import { api, savedStores } from '../lib/string.js'
import PiecePicker from './PiecePicker.jsx'
import { ROOMS, STYLES, STORES, SHOPPING_STORES, money } from '../lib/catalog.js'
import { BRIEF_COLORS, deltaE } from '../lib/color.js'
const palettes = {
  minimal: ['#f2ebde', '#deccb9', '#c09f7d', '#795948'],
  midcentury: ['#efdbb5', '#bc7934', '#5c746b', '#6b3925'],
  japandi: ['#efe8da', '#cfb99c', '#899379', '#3d4235'],
  industrial: ['#d2ccc3', '#948278', '#915139', '#303434'],
  coastal: ['#f1e6ce', '#dfdcd5', '#accacd', '#496b83'],
  classic: ['#eadfce', '#af9666', '#734845', '#363e51'],
}
import { today } from '../lib/rooms.js'
import { Check, ArrowRight } from 'lucide-react'

export default function Brief({
  step,
  brief,
  setBrief,
  read,
  room,
  building,
  onSearch,
  searching,
  live,
  user,
}) {
  const [interpreting, setInterpreting] = useState(false)
  const request = useRef(null)
  const current = useRef(brief)
  current.current = brief
  useEffect(() => () => request.current?.abort(), [])
  async function interpret() {
    const idea = brief.inspiration
    if (!idea || idea.direction || (!idea.text?.trim() && !idea.references?.length)) return brief
    if (request.current) return null
    const ctrl = new AbortController()
    request.current = ctrl
    setInterpreting(true)
    const text = idea.text || '', references = idea.references || []
    try {
      let direction
      if (user) {
        const data = await api('inspiration', { action: 'interpret', text, references, room: brief.room }, ctrl.signal)
          .catch(() => null)
        direction = data?.direction
      }
      if (ctrl.signal.aborted || current.current !== brief) return null
      const next = { ...brief, inspiration: { ...idea, direction: direction || localDirection(text, references) } }
      setBrief(next)
      return next
    } finally {
      request.current = null
      if (!ctrl.signal.aborted) setInterpreting(false)
    }
  }
  async function submit(useLive) {
    const next = !step || step === 3 ? await interpret() : brief
    if (next) onSearch(useLive, next)
  }
  const toggle = (key, value, max) => {
    const cur = brief[key]
    if (cur.includes(value)) setBrief({ ...brief, [key]: cur.filter((v) => v !== value) })
    else setBrief({ ...brief, [key]: max && cur.length >= max ? [...cur.slice(1), value] : [...cur, value] })
  }
  const stores = STORES.filter(s => live ? SHOPPING_STORES.includes(s.id) : savedStores.has(s.id))
  const zipOk = brief.zip === '' || /^\d{5}$/.test(brief.zip)
  const budgetOk = brief.budget >= 100
  const storesOk = brief.stores.length > 0
  const problem = !brief.kinds.length
    ? 'Choose at least one piece.'
    : !storesOk
      ? 'Pick at least one store.'
      : !budgetOk
        ? 'Set a budget of at least $100.'
        : !zipOk
          ? 'ZIP codes are 5 digits.'
          : null

  const photoSwatches = read
    ? read.palette.filter((c, i, arr) => arr.findIndex((o) => deltaE(o.hex, c.hex) < 6) === i).slice(0, 5)
    : []

  return (
    <form
      className="panel-body brief"
      onSubmit={(e) => {
        e.preventDefault()
        if ((step === 1 || !problem) && !searching && !interpreting) submit(live)
      }}
    >
      {!step && (
        <>
          <div className="brief-heading">
            <span className="overline">02 &nbsp; / &nbsp; Your preferences</span>
            <h2>Design brief</h2>
          </div>
        </>
      )}
      {read && (
        <section className="room-read" aria-label="Room read">
          <h3 className="h-sm">Room read</h3>
          <p>
            Walls read as <Swatch hex={read.wall} /> {read.wallName}, floor as <Swatch hex={read.floor} />{' '}
            {read.floorName}. {cap(read.light)}, {read.warmth} light.
          </p>
          {room ? (
            <p className="num">
              Room model: {room.width.toFixed(1)} × {room.depth.toFixed(1)} m, {room.height.toFixed(2)} m high
              {room.assumed && room.assumed.height ? ' (height assumed)' : ''}. {roomSummary(room)}
            </p>
          ) : building ? (
            <p className="muted">Building the room model…</p>
          ) : null}
        </section>
      )}

      {(!step || step === 1) && (
        <>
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
                  onClick={() =>
                    brief.room !== r.id && setBrief({
                      ...brief,
                      room: r.id,
                      kinds: [],
                      keep: [],
                      quantities: {},
                      sizes: {},
                      replace: [],
                    })
                  }
                >
                  {r.name}
                </button>
              ))}
            </div>
          </fieldset>
        </>
      )}

      {(!step || step === 3) && (
        <>
          <fieldset className="field">
            <legend>
              Style <span className="legend-note">up to 2</span>
            </legend>
            <div className="styles-grid">
              {STYLES.map((s) => (
                <button
                  type="button"
                  key={s.id}
                  aria-pressed={brief.styles.includes(s.id)}
                  className={'style-choice' + (brief.styles.includes(s.id) ? ' on' : '')}
                  onClick={() => toggle('styles', s.id, 2)}
                >
                  <span
                    className="material"
                    style={{
                      background:
                        'linear-gradient(112deg,' +
                        palettes[s.id].map((c, i) => c + ' ' + i * 25 + '% ' + (i + 1) * 25 + '%').join(',') +
                        ')',
                    }}
                  />
                  <span>{s.name}</span>
                  {brief.styles.includes(s.id) && (
                    <i>
                      <Check size={12} />
                    </i>
                  )}
                </button>
              ))}
            </div>
          </fieldset>
          <Inspiration brief={brief} setBrief={setBrief} user={user} live={live}
            interpret={interpret} interpreting={interpreting} />
        </>
      )}

      {(!step || step === 2) && (
        <>
          <div className="field-row">
            <label className="field">
              <span className="label">Budget for the room</span>
              <span className="input-affix">
                <span className="affix">$</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min="100"
                  step="any"
                  max="1000000"
                  value={brief.budget || ''}
                  onChange={(e) =>
                    setBrief({ ...brief, budget: Math.max(0, Math.round(Number(e.target.value) || 0)) })
                  }
                  aria-invalid={!budgetOk}
                />
              </span>
              <span className="quick">
                {[1500, 3000, 6000, 10000].map((b) => (
                  <button
                    type="button"
                    key={b}
                    className={'link-btn' + (brief.budget === b ? ' on' : '')}
                    onClick={() => setBrief({ ...brief, budget: b })}
                  >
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

          <PiecePicker brief={brief} setBrief={setBrief} />
          <fieldset className="field">
            <legend>
              Delivery <span className="legend-note">optional</span>
            </legend>
            <div className="size-grid dates">
              {[
                ['deliveryFrom', 'Earliest'],
                ['deliveryBy', 'Latest'],
              ].map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    type="date"
                    min={key === 'deliveryBy' ? brief.deliveryFrom || today() : today()}
                    value={brief[key] || ''}
                    onChange={(e) => setBrief({ ...brief, [key]: e.target.value })}
                  />
                </label>
              ))}
            </div>
            {(brief.deliveryBy || brief.deliveryFrom) && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={!!brief.strictDelivery}
                  onChange={(e) => setBrief({ ...brief, strictDelivery: e.target.checked })}
                />
                Only show confirmed delivery dates
              </label>
            )}
          </fieldset>
        </>
      )}
      {(!step || step === 3) && (
        <>
          <fieldset className="field">
            <legend>
              Colors{' '}
              <span className="legend-note">
                {brief.colors.length ? `${brief.colors.length} chosen` : 'any'}
              </span>
            </legend>
            {photoSwatches.length > 0 && (
              <>
                <p className="field-help">From your photo</p>
                <div className="swatches">
                  {photoSwatches.map((c) => (
                    <ColorToggle
                      key={c.hex}
                      hex={c.hex}
                      name={`Photo color ${c.hex}`}
                      on={brief.colors.includes(c.hex)}
                      onClick={() => toggle('colors', c.hex, 6)}
                    />
                  ))}
                </div>
                <p className="field-help">Or pick</p>
              </>
            )}
            <div className="swatches">
              {BRIEF_COLORS.map((c) => (
                <ColorToggle
                  key={c.hex}
                  hex={c.hex}
                  name={c.name}
                  on={brief.colors.includes(c.hex)}
                  onClick={() => toggle('colors', c.hex, 6)}
                />
              ))}
            </div>
          </fieldset>
        </>
      )}

      {(!step || step === 2) && (
        <>
          <fieldset className="field">
            <legend>
              Stores{' '}
              <span className="legend-note">
                {brief.stores.length} of {stores.length}
              </span>
            </legend>
            <ul className="store-list">
              {stores.map((s) => (
                <li key={s.id}>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={brief.stores.includes(s.id)}
                      onChange={() => toggle('stores', s.id)}
                    />
                    <span className="check-name">{s.name}</span>
                    <span className="check-band num" title="Price level">
                      {s.band}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        </>
      )}

      {!step && (
        <>
          <div className="brief-submit">
            <button
              type="submit"
              className="btn btn-primary btn-block btn-lg"
              disabled={!!problem || searching || building || interpreting}
            >
              {searching
                ? 'Searching…'
                : live
                  ? user
                    ? 'Design with String'
                    : 'Sign in for live shopping'
                  : 'Generate designs'}{' '}
              <ArrowRight size={16} />
            </button>
            {live && (
              <button
                type="button"
                className="link-btn"
                disabled={!!problem || searching || building || interpreting}
                onClick={() => submit(false)}
              >
                Use saved prices instead
              </button>
            )}
            <p className="submit-note">
              {problem ||
                (live
                  ? 'Live prices from selected retailers. Confirm delivery at the store.'
                  : 'Browsing saved listings. Prices and stock may have changed.')}
            </p>
            {!room && <p className="submit-note">No scan? Start with a 5.4 × 4.3 m example room.</p>}
          </div>
        </>
      )}
      {step && (
        <div className="next-step">
          {problem && step === 2 && <p role="alert">{problem}</p>}
          <button className="btn btn-primary btn-lg btn-block" disabled={interpreting || (step === 2 && !!problem)}>
            Continue <ArrowRight size={16} />
          </button>
        </div>
      )}
    </form>
  )
}

function Swatch({ hex }) {
  return <span className="inline-swatch" style={{ background: hex }} aria-hidden="true" />
}

function ColorToggle({ hex, name, on, onClick }) {
  return (
    <button
      type="button"
      className={'swatch' + (on ? ' on' : '')}
      style={{ '--c': hex }}
      aria-pressed={on}
      aria-label={name}
      title={name}
      onClick={onClick}
    >
      <span />
    </button>
  )
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)

function roomSummary(room) {
  const n = (k) => room.wallItems.filter((i) => i.kind === k).length
  const parts = []
  const w = n('window'),
    d = n('door')
  if (w) parts.push(`${w} window${w > 1 ? 's' : ''}`)
  if (d) parts.push(`${d} door${d > 1 ? 's' : ''}`)
  if (room.items.length)
    parts.push(`${room.items.length} piece${room.items.length > 1 ? 's' : ''} already there`)
  const guessed = ['front', 'right', 'back', 'left'].filter((k) => room.assumed && room.assumed[k]).length
  const tail = guessed
    ? ` ${guessed} wall${guessed > 1 ? 's' : ''} not photographed, shown faint and placed 1.2 m from where you stood.`
    : ''
  return (parts.length ? cap(parts.join(', ')) + '.' : '') + tail
}
