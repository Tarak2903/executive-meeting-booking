import React from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { DateTime } from 'luxon'
import { Booking, DEV_EMAIL, getMe, Me, myBookings, tz } from './api'
import { cognitoMode, confirm, initAuth, isAuthed, login, logout, register } from './auth'
import { Book } from './Book'
import './style.css'


const qc = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: false } } })

function Login() {
  const nav = useNavigate()
  const [mode, setMode] = React.useState<'in' | 'up' | 'confirm'>('in')
  const [f, setF] = React.useState({ email: '', password: '', name: '', code: '' })
  const [err, setErr] = React.useState('')
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const run = async (fn: () => Promise<void>) => { setErr(''); try { await fn() } catch (e) { setErr((e as Error).message) } }
  if (!cognitoMode()) return <div className="card narrow"><h1>Smart Meetings</h1>
    <p>Cognito is not configured. Set VITE_COGNITO_USER_POOL_ID and VITE_COGNITO_CLIENT_ID, or VITE_BOOKING_DEV_EMAIL for dev mode.</p></div>
  return <div className="card narrow"><h1>Smart Meetings</h1>{err && <p className="error">{err}</p>}
    <input className="full" placeholder="Email" value={f.email} onChange={set('email')} />
    {mode === 'up' && <input className="full" placeholder="Name" value={f.name} onChange={set('name')} />}
    {mode !== 'confirm' && <input className="full" type="password" placeholder="Password (8+ chars, upper, lower, number)" value={f.password} onChange={set('password')} />}
    {mode === 'confirm' && <input className="full" placeholder="Verification code from email" value={f.code} onChange={set('code')} />}
    {mode === 'in' && <><button className="btn primary block" onClick={() => run(async () => { await login(f.email, f.password); nav('/') })}>Sign in</button>
      <button className="btn block" onClick={() => setMode('up')}>Create account</button></>}
    {mode === 'up' && <><button className="btn primary block" onClick={() => run(async () => { await register(f.email, f.password, f.name); setMode('confirm') })}>Sign up</button>
      <button className="btn block" onClick={() => setMode('in')}>Back</button></>}
    {mode === 'confirm' && <button className="btn primary block" onClick={() => run(async () => { await confirm(f.email, f.code); await login(f.email, f.password); nav('/') })}>Confirm & sign in</button>}</div>
}

export const useMe = () => useQuery<Me>({ queryKey: ['me'], queryFn: getMe, enabled: isAuthed() })

function Shell({ children }: { children: React.ReactNode }) {
  const { data: me } = useMe(); const nav = useNavigate()
  if (!isAuthed()) return <Navigate to="/login" />
  return <>
    <nav><b>Smart Meetings</b><Link to="/">My bookings</Link><Link to="/book">Book a meeting</Link>
      <span className="sp" />
      <span>{me?.name ?? me?.email}</span>
      {!DEV_EMAIL && <button className="btn" onClick={async () => { await logout(); qc.clear(); nav('/login') }}>Sign out</button>}</nav>
    <main>{children}</main></>
}

const fmt = (iso: string) => DateTime.fromISO(iso).setZone(tz).toFormat('ccc d LLL, h:mm a')

function Dashboard() {
  const { data: bookings = [], isLoading, error } = useQuery<Booking[]>({ queryKey: ['bookings'], queryFn: myBookings })
  return <section className="card"><h2>My bookings <small>({tz})</small></h2>
    {error && <p className="error">Booking service unavailable, try again shortly.</p>}
    {isLoading ? <p className="muted">Loading…</p> : bookings.length ? bookings.map(b => <div className="row" key={b.bookingId}>
      <div><b>{b.topic}</b> with {b.executiveName}<br /><small>{fmt(b.startUtc)}</small></div></div>)
      : <p className="muted">You haven't booked any meetings.</p>}</section>
}

initAuth().then(() => createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={qc}><BrowserRouter><Routes>
    <Route path="/login" element={<Login />} />
    <Route path="/" element={<Shell><Dashboard /></Shell>} />
    <Route path="/book" element={<Shell><Book /></Shell>} />
    <Route path="*" element={<Navigate to="/" />} />
  </Routes></BrowserRouter></QueryClientProvider>))
