import React, { useEffect, useRef, useState } from 'react'
import { ArrowUp, ArrowUpRight, Check, MessageCircle, Plus, Search, X } from 'lucide-react'
import { api } from '../lib/string.js'
import { designReference, referenceKey, inspirationPhoto, localDirection, MAX_IDEA, MAX_REFERENCES } from '../lib/inspiration.js'
import { STYLES } from '../lib/catalog.js'
import { profile } from '../lib/rooms.js'

function Preview({ reference }) {
  const [failed, setFailed] = useState(false)
  return <span className="ref-preview">
    {reference.image && !failed
      ? <img src={reference.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      : <span>{reference.source}</span>}
  </span>
}

export default function Inspiration({ brief, setBrief, user, live, interpret, interpreting, onBusy }) {
  const [mode, setMode] = useState('ideas')
  const [query, setQuery] = useState('')
  const [source, setSource] = useState('all')
  const [results, setResults] = useState([])
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)
  const [chat, setChat] = useState('')
  const [talking, setTalking] = useState(false)
  const [boardUrl, setBoardUrl] = useState('')
  const [connection, setConnection] = useState({})
  const [boards, setBoards] = useState([])
  const request = useRef(null)
  const chatRequest = useRef(null)
  const popup = useRef(null)
  const current = useRef(brief)
  current.current = brief
  const idea = brief.inspiration || {}
  const refs = (idea.references || []).map(designReference).filter(Boolean)
  const attached = new Set(refs.map(referenceKey))
  const messages = Array.isArray(idea.messages) ? idea.messages : []
  const update = patch => {
    const latest = current.current
    setBrief({ ...latest, inspiration: { ...latest.inspiration, ...patch } })
  }
  useEffect(() => { onBusy?.(pending || talking) }, [pending, talking, onBusy])
  useEffect(() => () => { request.current?.abort(); chatRequest.current?.abort(); onBusy?.(false) }, [onBusy])
  useEffect(() => {
    if (!user) return
    let active = true
    const status = () => api('pinterest/status').then(data => {
      if (active) setConnection(data)
      if (data.connected) api('pinterest/boards').then(data => { if (active) setBoards(data.boards) }).catch(() => {})
    }).catch(() => {})
    status()
    const onConnect = e => {
      if (e.origin !== window.location.origin || e.source !== popup.current || e.data?.type !== 'plumb-pinterest') return
      if (e.data.ok) status()
      else setMessage('Pinterest sign-in was canceled. You can still paste a public board.')
    }
    window.addEventListener('message', onConnect)
    return () => { active = false; window.removeEventListener('message', onConnect) }
  }, [user?.id])

  const resetSearch = () => {
    request.current?.abort()
    request.current = null
    setPending(false)
    setResults([])
    setMessage('')
  }
  async function search(value = query, board = false) {
    const text = value.trim()
    if (!text) return
    if (!user) {
      if (board || /^https?:\/\//i.test(text)) { profile(); return }
      update({ text, references: refs, direction: localDirection(text, refs) })
      setMessage('Your idea is ready. Sign in to search public images with String.')
      return
    }
    if (!live && !board) { setMessage('Live image search is temporarily unavailable. Try talking to the agent.'); return }
    resetSearch()
    const ctrl = new AbortController()
    request.current = ctrl
    setPending(true)
    try {
      const body = board ? { action: 'board', url: text }
        : /^https?:\/\//i.test(text) ? { action: 'link', url: text }
        : { action: 'search', source, query: text.slice(0, 150) }
      const data = await api('inspiration', body, ctrl.signal)
      if (ctrl.signal.aborted) return
      setResults(data.results)
      if (data.board) {
        update({ board: data.board })
        setMessage(data.results.length ? data.board.title : 'This board has no readable public pins. Try another public board or an individual pin.')
      } else setMessage(data.results.length ? '' : 'No public images found. Try another look.')
    } catch (e) {
      if (!ctrl.signal.aborted) setMessage(e.message)
    } finally {
      if (request.current === ctrl) setPending(false)
    }
  }
  async function send(value = chat) {
    const text = value.trim().slice(0, MAX_IDEA)
    if (!text || talking) return
    const history = messages.slice(-8)
    const ctrl = new AbortController()
    chatRequest.current = ctrl
    setTalking(true)
    setChat('')
    setMessage('')
    try {
      const combined = [...history.filter(m => m.role === 'user').map(m => m.text), text].join('. ').slice(-MAX_IDEA)
      let direction
      if (user) {
        const data = await api('inspiration', { action: 'chat', text, history, references: refs, room: brief.room }, ctrl.signal)
        direction = data.direction
      } else direction = localDirection(combined, refs)
      if (ctrl.signal.aborted || current.current.room !== brief.room) return
      update({ text: combined, references: refs, direction,
        messages: [...history, { role: 'user', text }, { role: 'assistant', text: direction.summary }].slice(-8) })
    } catch (e) {
      if (!ctrl.signal.aborted) { setChat(text); setMessage(e.message) }
    } finally {
      if (!ctrl.signal.aborted) setTalking(false)
    }
  }
  async function connect() {
    if (!user) { profile(); return }
    if (connection.configured === false) {
      setMessage('Account sign-in will be available after Pinterest approves Plumb’s app. You can import a public board below.')
      return
    }
    const win = window.open('about:blank', 'plumb-pinterest', 'popup,width=600,height=720')
    if (!win) { setMessage('Allow pop-ups to connect Pinterest.'); return }
    popup.current = win
    try {
      const data = await api('pinterest/connect', {})
      win.location.href = data.url
    } catch (e) { win.close(); setMessage(e.message) }
  }
  async function openBoard(id) {
    if (!id) return
    setPending(true)
    setMessage('')
    try {
      const data = await api('pinterest/pins?board=' + encodeURIComponent(id))
      setResults(data.results)
      setMessage(boards.find(b => b.id === id)?.title || '')
    } catch (e) { setMessage(e.message) }
    finally { setPending(false) }
  }
  function attach(r) {
    if (!attached.has(referenceKey(r)) && refs.length < MAX_REFERENCES) update({ references: [...refs, r], direction: undefined })
  }

  return <section className="mood-editor" aria-label="Design inspiration">
    <div className="mood-modes" role="group" aria-label="Find your style">
      <button type="button" aria-pressed={mode === 'ideas'} onClick={() => { resetSearch(); setMode('ideas') }}><Search size={15}/> Explore ideas</button>
      <button type="button" aria-pressed={mode === 'chat'} onClick={() => { resetSearch(); setMode('chat') }}><MessageCircle size={15}/> Talk to Plumb</button>
      <button type="button" aria-pressed={mode === 'pinterest'} onClick={() => { resetSearch(); setMode('pinterest') }}>
        <span className="pinterest-mark" aria-hidden="true">P</span> Pinterest
      </button>
    </div>

    {mode === 'ideas' && <>
      <label className="sr-only" htmlFor="inspiration-query">Search room inspiration</label>
      <div className="mood-search">
        <Search size={20} aria-hidden="true"/>
        <input id="inspiration-query" type="search" value={query} maxLength={1800}
          placeholder="Search a style, room or idea…"
          onChange={e => { resetSearch(); setQuery(e.target.value) }}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (!pending) search() } }} />
        <button type="button" aria-label="Search inspiration" disabled={pending || !query.trim()} onClick={() => search()}>
          {pending ? <span className="mood-searching">…</span> : <ArrowUpRight size={20}/>}
        </button>
      </div>
      <div className="mood-prompts" aria-label="Ideas to try">
        {['Space-themed', 'Cozy Japandi', 'Parisian apartment'].map(text => <button type="button" key={text} onClick={() => { setQuery(text); search(text) }}>{text} ↗</button>)}
      </div>
      <div className="ref-sources">
        <select aria-label="Inspiration source" value={source} onChange={e => { resetSearch(); setSource(e.target.value) }}>
          <option value="all">Pinterest &amp; design magazines</option><option value="pinterest">Pinterest</option><option value="magazines">Design magazines</option>
        </select>
        {user && live && <small>Search with String</small>}
      </div>
      {!results.length && !pending && <div className="mood-examples" aria-label="Style examples">
        {STYLES.map(style => <button type="button" key={style.id} aria-pressed={brief.styles.includes(style.id)}
          aria-label={style.name} onClick={() => {
            const styles = brief.styles.includes(style.id) ? brief.styles.filter(s => s !== style.id) : [...brief.styles.slice(-1), style.id]
            setBrief({ ...brief, styles })
          }}>
          <img src={inspirationPhoto(brief.room, style.id)} alt={style.name + ' ' + brief.room + ' inspiration'} loading="lazy"/>
          <span>{style.name}</span>{brief.styles.includes(style.id) && <i><Check size={14}/></i>}
        </button>)}
      </div>}
    </>}

    {mode === 'chat' && <div className="mood-chat">
      <div className="mood-conversation" role="log" aria-label="Design conversation" aria-live="polite">
        {!messages.length && <div className="mood-reply"><strong>Plumb</strong><p>What would make this room feel like you? Tell me about a look, a color or a place you love.</p></div>}
        {messages.map((m, i) => <div key={i} className={m.role === 'user' ? 'mood-user' : 'mood-reply'}>
          <strong>{m.role === 'user' ? 'You' : 'Plumb'}</strong><p>{m.text}</p>
        </div>)}
        {talking && <p className="muted small">Plumb is thinking…</p>}
      </div>
      <div className="mood-compose">
        <textarea aria-label="Message the design agent" rows="2" maxLength={MAX_IDEA} value={chat}
          placeholder="A space-themed room, but warm and grown-up…"
          onChange={e => setChat(e.target.value)} onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
          }}/>
        <button type="button" aria-label="Send message" disabled={!chat.trim() || talking} onClick={() => send()}><ArrowUp size={18}/></button>
      </div>
      {!user && <small className="muted">Preview ideas here. Sign in for a conversation with the AI designer.</small>}
    </div>}

    {mode === 'pinterest' && <div className="mood-pinterest">
      <h3>Your boards, your point of view.</h3>
      <p>Bring your saved spaces together and turn them into a room you can shop.</p>
      {connection.connected ? <>
        <div className="row"><strong>Pinterest connected</strong><button type="button" className="link-btn" onClick={async () => {
          try { await api('pinterest/disconnect', {}); setConnection({ configured: true, connected: false }); setBoards([]); setResults([]) }
          catch (e) { setMessage(e.message) }
        }}>Disconnect</button></div>
        <label htmlFor="pinterest-board">Choose a board</label>
        <select id="pinterest-board" defaultValue="" onChange={e => openBoard(e.target.value)}>
          <option value="">Your Pinterest boards</option>{boards.map(b => <option value={b.id} key={b.id}>{b.title}</option>)}
        </select>
      </> : <>
        <button type="button" className="btn pinterest-connect" onClick={connect}>Connect Pinterest account <ArrowUpRight size={15}/></button>
        {!user ? <small>Sign in to connect your Pinterest account.</small> : connection.configured === false && <small>Account connection is awaiting Pinterest app setup. Public boards work below.</small>}
      </>}
      <label htmlFor="public-pinterest-board">Or import a public board</label>
      <div className="mood-board-input">
        <input id="public-pinterest-board" type="url" value={boardUrl} placeholder="pinterest.com/you/your-board/"
          onChange={e => setBoardUrl(e.target.value)} maxLength={1800}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); search(/^https:\/\//i.test(boardUrl) ? boardUrl : 'https://' + boardUrl, true) } }}/>
        <button type="button" className="btn" disabled={pending || !boardUrl.trim()} onClick={() => search(/^https:\/\//i.test(boardUrl) ? boardUrl : 'https://' + boardUrl, true)}>Import board</button>
      </div>
    </div>}

    {message && <p className="field-help" role="status">{message}</p>}
    {pending && <p role="status" className="field-help">Finding your inspiration…</p>}
    {!!results.length && <ul className="ref-results mood-results" aria-label="Design search results">
      {results.map(r => <li key={referenceKey(r)}>
        <a href={r.url} target="_blank" rel="noreferrer"><Preview reference={r}/><small>{r.source} <ArrowUpRight size={11}/></small><strong>{r.title}</strong></a>
        <button type="button" className="ref-attach" aria-label={`Attach ${r.title}`} disabled={talking || attached.has(referenceKey(r)) || refs.length >= MAX_REFERENCES} onClick={() => attach(r)}>
          {attached.has(referenceKey(r)) ? <><Check size={13}/> Added</> : <><Plus size={13}/> Add to mood board</>}
        </button>
      </li>)}
    </ul>}

    {!!refs.length && <div className="mood-board" aria-label="Your mood board">
      <div className="row"><h3>Your mood board</h3><small>{refs.length}/{MAX_REFERENCES}</small></div>
      <div className="mood-board-grid">{refs.map(r => <div key={referenceKey(r)}>
        <a href={r.url} target="_blank" rel="noreferrer" title={r.title}><Preview reference={r}/><span>{r.title}</span></a>
        <button type="button" className="icon-btn" aria-label={`Remove ${r.title}`} onClick={() => update({ references: refs.filter(v => referenceKey(v) !== referenceKey(r)), direction: undefined })}><X size={13}/></button>
      </div>)}</div>
      {!idea.direction && <button type="button" className="link-btn" onClick={() => interpret()} disabled={interpreting}>{interpreting ? 'Reading your board…' : 'Ask Plumb to interpret this board'} <ArrowUpRight size={13}/></button>}
    </div>}
    {idea.direction && <div className="design-direction" role="status">
      <strong>Your design direction</strong><p>{idea.direction.summary}</p>
      {!!idea.direction.colors?.length && <div className="direction-colors" aria-label="Suggested colors">{idea.direction.colors.map(hex => <i key={hex} style={{ backgroundColor: hex }} title={hex}/>)}</div>}
      {idea.direction.engine === 'local' && <small>Preview based on your words and references</small>}
    </div>}
  </section>
}
