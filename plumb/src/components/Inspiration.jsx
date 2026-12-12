import React, { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Check, Plus, Search, X } from 'lucide-react'
import { api } from '../lib/string.js'
import { designReference, MAX_IDEA, MAX_REFERENCES } from '../lib/inspiration.js'
import { profile } from '../lib/rooms.js'

function Preview({ reference }) {
  const [failed, setFailed] = useState(false)
  return <span className="ref-preview">
    {reference.image && !failed
      ? <img src={reference.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      : <span>{reference.source}</span>}
  </span>
}

export default function Inspiration({ brief, setBrief, user, live, interpret, interpreting }) {
  const [query, setQuery] = useState('')
  const [source, setSource] = useState('all')
  const [results, setResults] = useState([])
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)
  const request = useRef(null)
  useEffect(() => () => request.current?.abort(), [])
  const idea = brief.inspiration || {}
  const refs = (idea.references || []).map(designReference).filter(Boolean)
  const attached = new Set(refs.map(r => r.url))
  const update = (patch) => setBrief({ ...brief, inspiration: { text: idea.text || '', references: refs, ...patch } })
  const isLink = /^https?:\/\//i.test(query.trim())
  const canSearch = !!(user && live)
  const resetSearch = () => {
    request.current?.abort()
    request.current = null
    setPending(false)
    setResults([])
    setMessage('')
  }
  async function search() {
    if (!query.trim()) return
    if (!user) { profile(); return }
    if (!live) return
    resetSearch()
    const ctrl = new AbortController()
    request.current = ctrl
    setPending(true)
    try {
      const body = isLink ? { action: 'link', url: query.trim() } : { action: 'search', source, query: query.trim() }
      const data = await api('inspiration', body, ctrl.signal)
      if (ctrl.signal.aborted) return
      setResults(data.results)
      setMessage(data.results.length ? '' : 'No public references found. Try a different search or source.')
    } catch (e) {
      if (!ctrl.signal.aborted) setMessage(e.message)
    } finally {
      if (request.current === ctrl) setPending(false)
    }
  }
  return <fieldset className="field design-inspiration">
    <legend>Design inspiration</legend>
    <label htmlFor="design-idea">Describe your idea</label>
    <textarea id="design-idea" rows="2" maxLength={MAX_IDEA} value={idea.text || ''}
      placeholder="A space-themed bedroom with midnight blue and brushed silver…"
      onChange={e => update({ text: e.target.value })} />
    {idea.direction
      ? <div className="design-direction" role="status">
        <strong>{idea.direction.engine === 'ai' ? 'Agent interpretation' : 'Local interpretation'}</strong>
        <p>{idea.direction.summary}</p>
        {!!idea.direction.colors?.length && <div className="direction-colors" aria-label="Suggested colors">
          {idea.direction.colors.map(hex => <i key={hex} style={{ backgroundColor: hex }} title={hex} />)}
        </div>}
      </div>
      : <button className="link-btn interpret-idea" type="button" onClick={interpret}
          disabled={interpreting || (!idea.text?.trim() && !refs.length)}>
          {interpreting ? 'Interpreting…' : 'Interpret design idea'}
        </button>}

    <label htmlFor="inspiration-query">Find a design reference</label>
    <div className="ref-search">
      <Search size={16} aria-hidden="true" />
      <input id="inspiration-query" type="search" value={query} maxLength={1800}
        placeholder="Search ideas or paste a link"
        onChange={e => {
          const value = e.target.value
          resetSearch()
          setQuery(/^https?:\/\//i.test(value.trim()) ? value : value.slice(0, 150))
        }}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (!pending) search() } }} />
      <button type="button" className="btn" onClick={search} disabled={pending || !query.trim() || (user && !live)}>
        {pending ? 'Searching…' : isLink ? 'Find link' : 'Search'}
      </button>
    </div>
    <div className="ref-sources">
      <select aria-label="Inspiration source" value={source} disabled={isLink} onChange={e => { resetSearch(); setSource(e.target.value) }}>
        <option value="all">Pinterest &amp; design magazines</option>
        <option value="pinterest">Pinterest</option><option value="magazines">Design magazines</option>
      </select>
      <small>{canSearch ? 'Via String' : user ? 'Search offline' : 'Sign in to search'}</small>
    </div>
    {message && <p className="field-help" role="status">{message}</p>}
    {!!results.length && <ul className="ref-results" aria-label="Design search results">
      {results.map(r => <li key={r.url}>
        <a href={r.url} target="_blank" rel="noreferrer">
          <Preview reference={r} /><small>{r.source} <ArrowUpRight size={11} /></small><strong>{r.title}</strong>
        </a>
        <button type="button" className="ref-attach" aria-label={`Attach ${r.title}`}
          disabled={attached.has(r.url) || refs.length >= MAX_REFERENCES} onClick={() => update({ references: [...refs, r] })}>
          {attached.has(r.url) ? <><Check size={13}/> Attached</> : <><Plus size={13}/> Attach</>}
        </button>
      </li>)}
    </ul>}
    {!!refs.length && <div className="ref-attached" aria-label="Attached references">
      <span>Attached references · {refs.length}/{MAX_REFERENCES}</span>
      {refs.map(r => <div key={r.url}>
        <Preview reference={r} /><a href={r.url} target="_blank" rel="noreferrer">{r.title}</a>
        <button type="button" className="icon-btn" aria-label={`Remove ${r.title}`}
          onClick={() => update({ references: refs.filter(other => other.url !== r.url) })}><X size={15}/></button>
      </div>)}
    </div>}
  </fieldset>
}
