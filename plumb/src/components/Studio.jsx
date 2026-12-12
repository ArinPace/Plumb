import Brief from './Brief.jsx'
import { roomById } from '../lib/catalog.js'
import '../setup.css'
import React, { useState } from 'react'
import {
  ArrowRight,
  ArrowUp,
  Camera,
  Upload,
  Ruler,
  MapPin,
  ScanLine,
  Check,
  X,
  ArrowUpRight,
} from 'lucide-react'
import { STYLES, money, KINDS } from '../lib/catalog.js'
import { api } from '../lib/string.js'
import { boxRoom, profile } from '../lib/rooms.js'

const photos = {
  minimal: '1600210492486-724fe5c67fb0',
  midcentury: '1618221195710-dd6b41faaea6',
  japandi: '1600210492493-0946911123ea',
  industrial: '1600607687920-4e2a09cf159d',
  coastal: '1616486338812-3dadae4b4ace',
  classic: '1600210491892-03d54c0aaf87',
}
export const stylePhoto = (id) => '/styles/' + photos[id] + '-big.jpg'

export function Start({
  step,
  go,
  brief,
  setBrief,
  auth,
  busy,
  error,
  onCamera,
  onUpload,
  onSample,
  onOffice,
  onScan,
  style,
  manual,
  user,
  live,
  roomType,
}) {
  const [dialog, show] = useState('')
  const [sizes, set] = useState([5, 4, 2.7])
  const [unit, units] = useState('m')
  const [address, enter] = useState('')
  const [plans, found] = useState(null)
  const [loading, load] = useState(false)
  const [failure, warn] = useState('')
  const scale = unit === 'm' ? 1 : 0.3048
  const measure = () => {
    const d = sizes.map((n) => Number(n) * scale)
    if (d.every((v) => v >= 1.49 && v <= 20.01)) manual(boxRoom(...d))
    else warn('Enter measurements between 1.5 and 20 meters.')
  }
  const lookup = async () => {
    if (!user) {
      profile()
      return
    }
    load(true)
    warn('')
    found(null)
    try {
      found((await api('plans', { address, room: roomType })).matches)
    } catch (e) {
      warn(e.message)
    } finally {
      load(false)
    }
  }
  return (
    <div className="journey">
      <div className="inspiration">
        <img
          className="scene"
          src={roomType === 'living' ? stylePhoto(style) : '/' + roomType + '.jpg'}
          alt={roomById[roomType].name + ' inspiration'}
        />
        <span className="overline">Plumb &nbsp; / &nbsp; {roomById[roomType].name}</span>
        {!step && (
          <h1>
            Measure twice.
            <br />
            <em>Buy once.</em>
          </h1>
        )}
      </div>
      <div className="setup-steps" key={step}>
        <div className="step-inner">
          {!step ? (
            <>
              <span className="overline">Plumb studio</span>
              <h2>Plan your space.</h2>
              <p>
                Turn photos or measurements into a furnished 3D room. Compare layouts and shop the pieces
                within your budget.
              </p>
              {auth && (
                <>
                  {auth === 'identity' && (
                    <a
                      className="btn btn-primary btn-lg btn-block"
                      href="/.netlify/identity/authorize?provider=google"
                    >
                      Continue with Google <ArrowRight size={17} />
                    </a>
                  )}
                  <button className="btn btn-lg btn-block" onClick={profile}>
                    Sign in with email
                  </button>
                </>
              )}
              <button className="link-btn" onClick={() => go(1)}>
                Explore with saved prices
              </button>
              <div className="examples">
                <button onClick={onSample}>Try a furnished room</button>
                <button onClick={onOffice}>Try a home office</button>
              </div>
            </>
          ) : (
            <>
              <div className="progress-label">
                <button onClick={() => (step === 1 && user ? profile() : go(step - 1))}>
                  {step === 1 && user ? 'My rooms' : '← Back'}
                </button>
                <span className="overline">Step {step} of 4</span>
              </div>
              <div className="progress-track">
                {[1, 2, 3, 4].map((i) => (
                  <span key={i} className={step >= i ? 'done' : ''} />
                ))}
              </div>
              <h2>
                {['', 'Choose your room.', 'What do you need?', 'Set the mood.', 'Size your space.'][step]}
              </h2>
              <p>
                {
                  [
                    '',
                    'We’ll tailor the furniture list to your space.',
                    'Set your budget, pieces and delivery preferences.',
                    'Choose up to two styles and any colors you love.',
                    live && user
                      ? 'Find a floor plan by address, upload photos or enter measurements.'
                      : 'Upload photos or enter your measurements.',
                  ][step]
                }
              </p>
              {step < 4 ? (
                <Brief
                  step={step}
                  brief={brief}
                  setBrief={setBrief}
                  live={user && live}
                  user={user}
                  onSearch={() => go(step + 1)}
                />
              ) : (
                <div className="methods">
                  {live && user && (
                    <button className="btn btn-lg" onClick={() => show('plan')}>
                      <MapPin size={17} />
                      Find floor plan by address
                    </button>
                  )}
                  <button className="btn btn-primary btn-lg" onClick={onUpload} disabled={busy}>
                    <Upload size={17} />
                    {busy ? 'Reading photos…' : 'Upload photos'}
                  </button>
                  <button className="btn btn-lg" onClick={onCamera}>
                    <Camera size={17} />
                    Scan room
                  </button>
                  <button className="btn btn-lg" onClick={() => show('measure')}>
                    <Ruler size={17} />
                    Enter dimensions
                  </button>
                  <button className="link-btn" onClick={() => manual(boxRoom(5.4, 4.3))}>
                    Use a 5.4 × 4.3 m room
                  </button>
                  <button className="link-btn" onClick={onScan}>
                    <ScanLine size={16} /> Test a four-photo scan
                  </button>
                </div>
              )}
              {error && <p role="alert">{error}</p>}
            </>
          )}
        </div>
      </div>
      {dialog && (
        <div className="sheet-backdrop" onClick={() => show('')}>
          <div
            className="sheet starter-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Room dimensions"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row">
              <h2>{dialog === 'plan' ? 'Find a floor plan' : 'Room dimensions'}</h2>
              <button className="icon-btn" aria-label="Close" onClick={() => show('')}>
                <X />
              </button>
            </div>
            {dialog === 'plan' && (
              <>
                <p>
                  Search public listings with String. Only the address you enter here is sent for this search.
                  Check the floor and unit before using any measurements.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    lookup()
                  }}
                  className="row"
                >
                  <input
                    className="studio-input"
                    placeholder="Street, unit, city"
                    aria-label="Address"
                    autoComplete="off"
                    maxLength={160}
                    minLength={6}
                    required
                    value={address}
                    onChange={(e) => enter(e.target.value)}
                  />
                  <button className="btn btn-primary" disabled={loading || !live}>
                    {loading ? 'Looking…' : user ? 'Search' : 'Sign in'}
                  </button>
                </form>
                {!live && (
                  <small>
                    Address search requires a connected String server. You can enter dimensions below.
                  </small>
                )}
                {plans?.length === 0 && (
                  <p>No floor plans found. Use your own measurements or scan the room.</p>
                )}
                {plans?.map((p, i) => (
                  <div key={i} className="plan-hit">
                    <a href={p.url} target="_blank" rel="noreferrer">
                      {p.title || 'Open listing'} <ArrowUpRight size={13} />
                    </a>
                    <p>{p.snippet.slice(0, 220)}</p>
                    {p.measure && (
                      <button
                        className="link-btn"
                        onClick={() => {
                          units('m')
                          set([p.measure.width, p.measure.depth, 2.7])
                        }}
                      >
                        Copy {p.measure.quote} for review
                      </button>
                    )}
                  </div>
                ))}
              </>
            )}
            <div className="row">
              <strong>Rectangular room</strong>
              <div className="seg">
                {['m', 'ft'].map((u) => (
                  <button
                    className={'seg-btn ' + (u === unit ? 'on' : '')}
                    key={u}
                    onClick={() => {
                      set(sizes.map((n) => +((n * scale) / (u === 'm' ? 1 : 0.3048)).toFixed(3)))
                      units(u)
                    }}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
            <div className="size-grid">
              {['Width', 'Depth', 'Height'].map((v, i) => (
                <label key={v}>
                  {v} ({unit})
                  <input
                    type="number"
                    className="studio-input"
                    step="any"
                    value={sizes[i]}
                    onChange={(e) => set(sizes.map((x, j) => (j === i ? e.target.value : x)))}
                  />
                </label>
              ))}
            </div>
            {failure && <p className="form-error">{failure}</p>}
            <button className="btn btn-primary btn-lg" onClick={measure}>
              Build room <ArrowRight size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export function Concepts({ results, index, choose, revise, busy, brief }) {
  const [prompt, type] = useState('')
  if (!results) return null
  const current = results.designs?.[index]
  const alerts = [...(results.warnings || []), ...(current?.warnings || [])]
  return (
    <div className="concepts">
      <div className="row">
        <h2>Room designs</h2>
        <span className="small muted">{results.live ? 'String results' : 'Dec 12, 2026 prices'}</span>
      </div>
      {results.designs?.length ? (
        <>
          <div className="concept-grid">
            {results.designs.map((d, i) => (
              <button disabled={busy} key={d.id} aria-pressed={i === index} onClick={() => choose(i)}>
                <span className="row">
                  0{i + 1} {i === index && <Check size={14} />}
                </span>
                <span className="colors">
                  {d.lines.slice(0, 6).map((l) => (
                    <i key={l.uid} style={{ background: l.product.color }} />
                  ))}
                </span>
                <strong>{d.name}</strong>
                <span>{money(d.total)} est.</span>
              </button>
            ))}
          </div>
          <p className="muted small">
            {current?.description} {current?.lines.length} pieces. Selecting a design replaces the current
            list.
          </p>
        </>
      ) : (
        <p>
          No layout fits these constraints. Your previous room is unchanged. Try a larger budget or fewer
          pieces.
        </p>
      )}
      <form
        className="edit-row"
        onSubmit={async (e) => {
          e.preventDefault()
          if (prompt.trim() && (await revise(prompt))) type('')
        }}
      >
        <input
          placeholder="Keep the sofa, spend $200 less…"
          value={prompt}
          aria-label="Edit design"
          maxLength={400}
          onChange={(e) => type(e.target.value)}
        />
        <button aria-label="Apply design edit" disabled={!prompt.trim() || busy}>
          <ArrowUp size={17} />
        </button>
      </form>
      {brief.keep?.length > 0 && (
        <p className="small">Keeping {brief.keep.map((k) => KINDS[k].label).join(', ')}</p>
      )}
      {results.note && (
        <p className="small" role="status">
          {results.note}
        </p>
      )}
      {alerts.length > 0 && (
        <div className="notice">
          {alerts.map((w, i) => (
            <p key={i}>{w}</p>
          ))}
        </div>
      )}
    </div>
  )
}
