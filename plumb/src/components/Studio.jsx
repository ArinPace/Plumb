import Brief from './Brief.jsx'
import { roomById } from '../lib/catalog.js'
import '../setup.css'
import React, { useState } from 'react'
import {
  ArrowRight,
  ArrowUp,
  Camera,
  Box,
  Upload,
  Check,
  ArrowUpRight,
} from 'lucide-react'
import { STYLES, money, KINDS } from '../lib/catalog.js'
import { profile } from '../lib/rooms.js'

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
  onStudy,
  onOffice,
  style,
  user,
  live,
  roomType,
  planAddon,
  planOnly,
}) {
  return (
    <div className="journey">
      <div className="inspiration">
        <img
          className="scene"
          src={roomType === 'living' ? stylePhoto(style) : style === 'minimal' ? '/' + roomType + '.jpg' : '/styles/rooms/' + roomType + '-' + style + '.jpg'}
          alt={(STYLES.find(s => s.id === style)?.name || '') + ' ' + roomById[roomType].name.toLowerCase() + ' inspiration'}
        />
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
              <span className="overline">Inlay studio</span>
              <h2>Plan your space.</h2>
              <p>
                Start with four photos and an optional floor plan. Compare furnished 3D rooms and shop the pieces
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
                <button onClick={onStudy}>Open original study</button>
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
                {['', 'Choose your room.', 'What do you need?', 'Set the mood.', 'Show us your room.'][step]}
              </h2>
              <p>
                {
                  [
                    '',
                    'We’ll tailor the furniture list to your space.',
                    'Set your budget, stores and delivery preferences.',
                    'Find a look you love, talk it through or bring your Pinterest board.',
                    auth
                      ? 'Add four room photos, one per wall, or use your camera. You can attach a floor plan to the same scan.'
                      : 'Upload four photos, one per wall.',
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
                  <button className="btn btn-primary btn-lg" onClick={onUpload} disabled={busy}>
                    <Upload size={17} />
                    {busy ? 'Reading photos…' : 'Upload photos'}
                  </button>
                  <button className="btn btn-lg" onClick={onCamera}>
                    <Camera size={17} />
                    Scan room
                  </button>
                  {planAddon}
                  <button className="btn btn-lg" onClick={onSample} disabled={busy}>
                    <Box size={17} /> Use an example room
                  </button>
                  <p className="field-help">Start with a 5.4 × 4.3 m example. Your furniture, theme and budget stay selected.</p>
                  {planOnly && <button className="link-btn" onClick={planOnly}>Design with floor plan only</button>}
                </div>
              )}
              {error && <p role="alert">{error}</p>}
            </>
          )}
        </div>
      </div>

    </div>
  )
}

export function Concepts({ results, index, choose, revise, busy, brief, useSaved }) {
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
      {brief.inspiration?.direction && <p className="small">{brief.inspiration.direction.summary}</p>}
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
            {current ? <>{current.description} {current.lines.length} pieces. Selecting a design replaces the current list.</>
              : 'Select a design to furnish your room. You can return to the original layout at any time.'}
          </p>
        </>
      ) : (
        <p>
          No layout fits these constraints. Try a larger budget or fewer
          pieces.
        </p>
      )}
      {results.live && (!results.designs?.length || current?.missing?.length > 0) && <button className="btn" onClick={useSaved}>Try saved prices for this brief</button>}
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
