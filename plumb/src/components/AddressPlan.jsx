import React, { useEffect, useRef, useState } from 'react'
import { ArrowRight, MapPin } from 'lucide-react'
import { api } from '../lib/string.js'
import { estimatedRoom, planRoom, profile } from '../lib/rooms.js'

export default function AddressPlan({ roomType, user, onBuild }) {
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
      if (plan.status === 'listed') onBuild(planRoom(plan.measure, 'listed'))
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
      <div className="address-title">
        <MapPin size={19} />
        <h3>Find my floor plan</h3>
      </div>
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
          Public listing searches send this address to String. Plumb keeps the address out of saved rooms.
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
      {busy && <p role="status">Checking public floor plans for your room.</p>}
      {error && <p role="alert">{error}</p>}
      {result && (
        <div className="plan-result" aria-live="polite">
          {result.building && <h4>{result.building}</h4>}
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
                      'NYU publishes this diagram without a reliable scale. Choose an estimated room or add photos below.',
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
                  onClick={() => onBuild(planRoom(measure, 'listed'))}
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
          {['diagram', 'estimate', 'image-estimate', 'unit', 'choose'].includes(result.status) && (
            <button
              className="btn"
              onClick={() =>
                onBuild(result.measure ? planRoom(result.measure, 'image-estimate') : estimatedRoom(roomType))
              }
            >
              {result.measure ? 'Use image estimate' : 'Design with estimated dimensions'}
            </button>
          )}
        </div>
      )}
    </section>
  )
}
