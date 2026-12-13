import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import '../account.css'

const date = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
async function api(path, body, method = body ? 'POST' : 'GET') {
  const payload = body ? JSON.stringify(body) : undefined
  if (payload && new Blob([payload]).size > 3_600_000)
    throw new Error('Room too large to save. Use smaller photos.')
  const response = await fetch('/api/account/' + path, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: payload,
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    const error = new Error(data?.error || 'Account service unavailable. Please try again.')
    error.status = response.status
    throw error
  }
  return data
}

export default function Account({ onUser, getProject, loadProject }) {
  const dialog = useRef(null)
  const [user, setUser] = useState(undefined)
  const [local, setLocal] = useState(false)
  const [identity, setIdentity] = useState(false)
  const [form, setForm] = useState('login')
  const [busy, setBusy] = useState(false)
  const [email, setEmail] = useState('')
  const [challenge, setChallenge] = useState(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [projects, setProjects] = useState([])
  const [name, setName] = useState('')
  const [confirm, setConfirm] = useState(null)
  const action = useRef(0)
  const userCallback = useRef(onUser)
  userCallback.current = onUser

  useEffect(() => {
    if (user !== undefined) userCallback.current?.(user)
  }, [user])
  function reset() {
    setForm('login')
    setChallenge(null)
    setCode('')
    setConfirm(null)
    setName('')
    setProjects([])
    setEmail('')
  }
  async function run(fn) {
    const id = ++action.current
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await fn(id)
    } catch (e) {
      if (id !== action.current) return
      if (e.status === 401 && user) {
        setUser(null)
        reset()
      }
      setError(e.message || 'Please try again.')
    } finally {
      if (id === action.current) setBusy(false)
    }
  }
  function refresh(open) {
    run(async (id) => {
      let info = await api('me')
      if (id !== action.current) return
      setIdentity(info.mode === 'identity')
      if (info.mode === 'identity') {
        const sdk = await import('@netlify/identity')
        if (id !== action.current) return
        if (/(?:^#|&)(confirmation|recovery|access)_token=/.test(window.location.hash)) {
          if (!dialog.current.open) dialog.current.showModal()
          const callback = await sdk.handleAuthCallback()
          info = await api('me')
          if (!info.user) throw new Error('Could not verify your account. Sign in again.')
          if (callback?.type === 'recovery') {
            setForm('password')
            setUser(null)
            return
          }
          dialog.current.close()
          open = false
        } else if (info.user) {
          await sdk.getUser() // Resume automatic session refresh after a reload.
        }
      }
      if (id !== action.current) return
      setLocal(info.local)
      setUser(info.user)
      if (!info.configured)
        throw new Error(
          'Email sign-in is unavailable on this deployment. You can still design in this browser.',
        )
      if (open && info.user) {
        const data = await api('projects')
        if (id === action.current) setProjects(data.projects)
      }
    })
  }
  function open() {
    if (dialog.current.open) return
    setConfirm(null)
    setProjects([])
    dialog.current.showModal()
    refresh(true)
  }
  useEffect(() => {
    refresh(false)
    window.addEventListener('plumb:account', open)
    return () => {
      window.removeEventListener('plumb:account', open)
      action.current++
    }
  }, [])

  const switchForm = (next) => {
    setForm(next)
    setError('')
    setMessage('')
  }
  const submitIdentity = (event) => {
    event.preventDefault()
    const password = event.currentTarget.elements.password?.value
    run(async () => {
      const sdk = await import('@netlify/identity')
      const address = email.trim()
      if (form === 'reset') {
        await sdk.requestPasswordRecovery(address)
        setForm('login')
        setMessage('Check your inbox for a password reset link.')
        return
      }
      if (form === 'password') await sdk.updateUser({ password })
      else if (form === 'signup') await sdk.signup(address, password)
      else await sdk.login(address, password)
      const info = await api('me')
      if (form === 'signup' && !info.user) {
        setForm('login')
        setMessage('Check ' + address + ' and open the confirmation link to finish signing up.')
        return
      }
      if (!info.user) throw new Error('Confirm your email, then sign in again.')
      setUser(info.user)
      reset()
      dialog.current.close()
    })
  }

  const send = () =>
    run(async () => {
      const result = await api('code', { email })
      setChallenge(result)
      setCode('')
    })
  const verify = () =>
    run(async () => {
      const info = await api('verify', { email, code })
      setUser(info.user)
      reset()
      dialog.current.close()
    })
  const save = () =>
    run(async () => {
      const project = await getProject()
      if (!project) throw new Error('Create a room before saving it.')
      const { item } = await api('projects', { name, project })
      setProjects((items) => [item, ...items])
      setName('')
      setConfirm(null)
      setMessage('Saved “' + item.name + '”.')
    })
  const apply = () =>
    run(async () => {
      const { item, remove } = confirm
      const path = 'projects/' + item.id
      if (remove) {
        await api(path, undefined, 'DELETE')
        setProjects((items) => items.filter((p) => p.id !== item.id))
        setMessage('Deleted “' + item.name + '”.')
      } else {
        const { project } = await api(path)
        await loadProject(project)
        dialog.current.close()
      }
      setConfirm(null)
    })
  const logout = () =>
    run(async () => {
      if (identity) await (await import('@netlify/identity')).logout()
      else await api('logout', {})
      setUser(null)
      reset()
      dialog.current.close()
    })

  const prompts = {
    login: ['Sign in to Inlay', 'Save room designs and open them on any device.', 'Sign in'],
    signup: [
      'Create your account',
      'Confirm your email to access your private room library.',
      'Create account',
    ],
    reset: ['Reset your password', 'Enter your email for a password reset link.', 'Send reset link'],
    password: ['Set a new password', 'Choose a password of at least eight characters.', 'Save password'],
  }
  const title = user
    ? 'Your rooms'
    : identity
      ? prompts[form][0]
      : challenge
        ? local
          ? 'Local sign-in'
          : 'Check your inbox'
        : 'Sign in to Inlay'
  return (
    <>
      <button type="button" className="pa-entry" onClick={open} aria-haspopup="dialog" title={user?.email}>
        <svg
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          viewBox="0 0 20 20"
          aria-hidden="true"
        >
          {user ? (
            <path d="M3 16V8l7-5 7 5v8h-5v-5H8v5Z" />
          ) : (
            <>
              <circle cx="10" cy="6" r="3.5" />
              <path d="M3 18a7 7 0 0114 0" />
            </>
          )}
        </svg>
        {user ? 'My rooms' : 'Sign in'}
      </button>
      {createPortal(
        <dialog
          className="pa-dialog"
          aria-labelledby="pa-title"
          ref={dialog}
          onClose={() => {
            const field = dialog.current?.querySelector('input[type="password"]')
            if (field) field.value = ''
          }}
          onCancel={(e) => {
            if (busy) e.preventDefault()
          }}
          onClick={(e) => {
            if (e.target === dialog.current && !busy) dialog.current.close()
          }}
        >
          <div className="pa-sheet">
            <header>
              <div className="pa-label">
                {local ? 'Local workspace' : user ? 'Project library' : 'Inlay studio'}
              </div>
              <button
                className="pa-close"
                type="button"
                aria-label="Close"
                disabled={busy}
                onClick={() => dialog.current.close()}
              >
                ×
              </button>
            </header>
            <h2 id="pa-title">{title}</h2>
            {!user && identity ? (
              <>
                <p>{prompts[form][1]}</p>
                <form key={form} onSubmit={submitIdentity}>
                  {form !== 'password' && (
                    <>
                      <label htmlFor="pa-email">Email address</label>
                      <input
                        id="pa-email"
                        type="email"
                        autoFocus
                        autoComplete="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        maxLength={254}
                        required
                      />
                    </>
                  )}
                  {form !== 'reset' && (
                    <>
                      <label htmlFor="pa-password">{form === 'password' ? 'New password' : 'Password'}</label>
                      <input
                        id="pa-password"
                        name="password"
                        type="password"
                        required
                        autoFocus={form === 'password'}
                        minLength={form === 'login' ? 1 : 8}
                        placeholder={form === 'login' ? '' : 'At least 8 characters'}
                        autoComplete={form === 'login' ? 'current-password' : 'new-password'}
                      />
                    </>
                  )}
                  <button className="pa-primary" type="submit" disabled={busy}>
                    {busy ? 'One moment…' : prompts[form][2]}
                  </button>
                </form>
                <div className="pa-row">
                  {form === 'login' ? (
                    <>
                      <button disabled={busy} onClick={() => switchForm('signup')}>
                        Create account
                      </button>
                      <button disabled={busy} onClick={() => switchForm('reset')}>
                        Forgot password?
                      </button>
                    </>
                  ) : (
                    <button disabled={busy} onClick={() => switchForm('login')}>
                      Back to sign in
                    </button>
                  )}
                </div>
              </>
            ) : !user ? (
              <>
                <p>
                  {challenge
                    ? local
                      ? 'Development only. Enter the code below. No email was sent.'
                      : 'We sent a six-digit code to ' + email + '. It expires in 10 minutes.'
                    : local
                      ? 'Local development mode saves projects on this computer. No email will be sent.'
                      : 'Save room designs and open them on any device.'}
                </p>
                <form
                  key={challenge ? 'otp' : 'email'}
                  onSubmit={(e) => {
                    e.preventDefault()
                    challenge ? verify() : send()
                  }}
                >
                  {challenge ? (
                    <>
                      {challenge.localCode && (
                        <output className="pa-local">
                          Local code <b>{challenge.localCode}</b>
                        </output>
                      )}
                      <label htmlFor="pa-otp">Sign-in code</label>
                      <input
                        id="pa-otp"
                        autoFocus
                        autoComplete="one-time-code"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        pattern="[0-9]{6}"
                        value={code}
                        onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                        placeholder="000000"
                      />
                    </>
                  ) : (
                    <>
                      <label htmlFor="pa-email">Email address</label>
                      <input
                        id="pa-email"
                        type="email"
                        autoFocus
                        autoComplete="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        maxLength={254}
                        required
                      />
                    </>
                  )}
                  <button className="pa-primary" type="submit" disabled={busy}>
                    {busy
                      ? 'One moment…'
                      : challenge
                        ? 'Sign in'
                        : local
                          ? 'Get local code'
                          : 'Email me a code'}
                  </button>
                </form>
                {challenge && (
                  <div className="pa-row">
                    <button
                      disabled={busy}
                      onClick={() => {
                        setChallenge(null)
                        setCode('')
                        setError('')
                      }}
                    >
                      Change email
                    </button>
                    <button disabled={busy} onClick={send}>
                      Resend code
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                <p>{user.email}</p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    save()
                  }}
                >
                  <label htmlFor="pa-name">Save a copy of this room</label>
                  <div className="pa-row">
                    <input
                      id="pa-name"
                      placeholder="My first apartment"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      maxLength={64}
                      required
                    />
                    <button className="pa-primary" type="submit" disabled={busy || !name.trim()}>
                      Save
                    </button>
                  </div>
                  <small>
                    {local
                      ? 'Saved locally on this computer.'
                      : 'This saves your design and any included room photos to your private account.'}
                  </small>
                </form>
                <div className="pa-projects">
                  {!projects.length && !error && (
                    <p>{busy ? 'Loading rooms…' : 'Your saved rooms will appear here.'}</p>
                  )}
                  {projects.map((item) => (
                    <div className="pa-project" key={item.id}>
                      <div className="pa-row">
                        <button className="pa-open" disabled={busy} onClick={() => setConfirm({ item })}>
                          <b>{item.name}</b>
                          <small>{date.format(new Date(item.savedAt))}</small>
                        </button>
                        <button
                          className="pa-delete"
                          disabled={busy}
                          onClick={() => setConfirm({ item, remove: true })}
                        >
                          Delete
                        </button>
                      </div>
                      {confirm?.item.id === item.id && (
                        <div className="pa-confirm">
                          <p>
                            {confirm.remove
                              ? 'Permanently delete this saved copy?'
                              : 'Replace your current room? Unsaved changes will be lost.'}
                          </p>
                          <div className="pa-row">
                            <button disabled={busy} onClick={() => setConfirm(null)}>
                              Cancel
                            </button>
                            <button
                              className={confirm.remove ? 'pa-delete' : ''}
                              disabled={busy}
                              onClick={apply}
                            >
                              {confirm.remove ? 'Yes, delete' : 'Open room'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div className="pa-row">
                  <small>Signing out clears the current draft. Save a copy first.</small>
                  <button disabled={busy} onClick={logout}>
                    Sign out
                  </button>
                </div>
              </>
            )}
            {error && <p role="alert">{error}</p>}
            {message && <p role="status">{message}</p>}
          </div>
        </dialog>,
        document.body,
      )}
    </>
  )
}
