import React, { useEffect, useRef, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { api } from '../lib/string.js'
import { floorPlanAttachment, floorPlanLabel, profile } from '../lib/rooms.js'

function AddressPlan({ roomType, user, onAttach, onEstimate }) {
  const [address, setAddress] = useState('')
  const [detail, setDetail] = useState('')
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const controller = useRef(null)
  const stop = () => {
    controller.current?.abort()
    controller.current = null
    setBusy(false)
  }
  useEffect(() => () => controller.current?.abort(), [])
  const clear = () => {
    stop()
    setResult(null)
    setError('')
  }
  async function lookup(unit) {
    if (!user) return profile()
    clear()
    const request = new AbortController()
    controller.current = request
    setBusy(true)
    try {
      const plan = await api('plans', { address, detail: unit, room: roomType }, request.signal)
      if (request.signal.aborted) return
      if (plan.status === 'listed') onAttach(floorPlanAttachment('listed', plan.measure), plan)
      else setResult(plan)
    } catch (e) {
      if (!request.signal.aborted) {
        setError(e.message)
        setResult({ status: 'estimate' })
      }
    } finally {
      if (controller.current === request) setBusy(false)
    }
  }
  return (
    <section className="address-plan" aria-label="Find a floor plan">
      {(!result || result.status === 'address' || result.status === 'unit') && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            lookup(detail)
          }}
        >
          <label>
            Street address and city
            <input
              required
              minLength={6}
              maxLength={160}
              autoComplete="off"
              placeholder="5 University Place, New York, NY"
              value={address}
              onChange={(e) => {
                clear()
                setAddress(e.target.value)
              }}
            />
          </label>
          <label>
            Unit, floor or room <span className="muted">optional</span>
            <input
              maxLength={52}
              autoComplete="off"
              placeholder="e.g. East 2 or Apt 4B"
              value={detail}
              onChange={(e) => {
                clear()
                setDetail(e.target.value)
              }}
            />
          </label>
          <p className="small muted">
            Public listing searches send this address to String. Inlay keeps the address out of saved rooms.
          </p>
          <div className="plan-actions">
            <button className="btn btn-primary" disabled={busy}>
              {busy ? 'Finding your floor plan…' : user ? 'Find my plan' : 'Sign in to find my plan'}{' '}
              <ArrowRight size={15} />
            </button>
            {busy && (
              <button className="link-btn" type="button" onClick={stop}>
                Cancel lookup
              </button>
            )}
          </div>
        </form>
      )}
      {busy && <p role="status">Checking public floor plans for your room.</p>}
      {error && <p role="alert">{error}</p>}
      {result && (
        <div className="plan-result" aria-live="polite">
          {result.building && <h4>{result.building}</h4>}
          {result.status !== 'address' && result.status !== 'unit' && (
            <button className="link-btn" onClick={clear}>
              Change address or floor
            </button>
          )}
          <p>{result.message}</p>
          {result.status === 'choose' && (
            <label>
              Floor and tower
              <select
                aria-label="Floor and tower"
                defaultValue=""
                onChange={(e) => {
                  const selected = result.choices[Number(e.target.value)]
                  setResult({
                    ...result,
                    ...selected,
                    status: 'diagram',
                    message:
                      'NYU publishes this diagram without a reliable scale. Attach it as a reference for your room photos.',
                  })
                }}
              >
                <option value="" disabled>
                  Select a floor
                </option>
                {result.choices.map((c, i) => (
                  <option key={c.image} value={i}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {result.status === 'room' && (
            <div className="piece-suggestions">
              {result.choices.map(({ label, measure }) => (
                <button
                  className="piece-add"
                  key={label}
                  onClick={() => onAttach(floorPlanAttachment('listed', measure), result)}
                >
                  {label} · {measure.quote}
                </button>
              ))}
            </div>
          )}
          {result.status === 'unit' && (
            <div className="piece-suggestions">
              {result.choices.map((unit) => (
                <button
                  className="piece-add"
                  key={unit}
                  onClick={() => {
                    setDetail(unit)
                    lookup(unit)
                  }}
                >
                  Unit {unit}
                </button>
              ))}
            </div>
          )}
          {result.image && (
            <figure>
              <img
                src={result.image}
                alt={result.label || 'Public floor plan for this listing'}
                referrerPolicy="no-referrer"
              />
              <figcaption>
                {result.label || result.source} ·{' '}
                {result.status === 'image-estimate' ? 'Image-derived estimate' : 'Scale unconfirmed'}
              </figcaption>
            </figure>
          )}
          {result.sourceUrl && (
            <a className="link-btn" href={result.sourceUrl} target="_blank" rel="noreferrer">
              Source · {result.source}
              {result.retrievedWith === 'String' ? ' via String' : ''}
            </a>
          )}
          {['diagram', 'image-estimate'].includes(result.status) && (
            <button
              className="btn btn-primary"
              onClick={() =>
                onAttach(
                  result.measure
                    ? floorPlanAttachment('image-estimate', result.measure)
                    : floorPlanAttachment('unscaled'),
                  result,
                )
              }
            >
              Attach floor plan
            </button>
          )}
          {result.status === 'estimate' && onEstimate && (
            <button className="btn" onClick={onEstimate}>
              Design with estimated dimensions
            </button>
          )}
        </div>
      )}
    </section>
  )
}

export default function FloorPlanSheet({
  plan,
  reference,
  roomType,
  user,
  onAttach,
  onRemove,
  onClose,
  onEstimate,
}) {
  const dialog = useRef(null)
  const [searching, setSearching] = useState(!plan)
  useEffect(() => {
    dialog.current.showModal()
  }, [])
  return (
    <dialog ref={dialog} className="plan-sheet" aria-labelledby="floor-plan-heading" onCancel={onClose}>
      <div className="row">
        <h2 id="floor-plan-heading">{searching ? 'Find my floor plan' : 'Floor plan'}</h2>
        <button className="btn" onClick={onClose} aria-label="Close floor plan">
          Close
        </button>
      </div>
      {plan && !searching ? (
        <>
          <p>{floorPlanLabel(plan)}</p>
          <p>
            {plan.kind === 'unscaled'
              ? 'Your photos determine the room shape. This diagram is a visual reference.'
              : 'Your photos supply the surfaces, openings and furniture within these floor dimensions.'}
          </p>
          {reference?.image && (
            <figure>
              <img
                src={reference.image}
                alt={reference.label || 'Attached floor plan'}
                referrerPolicy="no-referrer"
              />
              <figcaption>{reference.label || reference.source}</figcaption>
            </figure>
          )}
          <div className="plan-actions">
            <button className="btn" onClick={() => setSearching(true)}>
              Find another plan
            </button>
            <button className="link-btn" onClick={onRemove}>
              Remove floor plan
            </button>
          </div>
        </>
      ) : (
        <AddressPlan roomType={roomType} user={user} onAttach={onAttach} onEstimate={onEstimate} />
      )}
    </dialog>
  )
}
