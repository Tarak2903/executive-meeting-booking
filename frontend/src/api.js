// Client for the booking backend (see ../API.md). Every screen goes through `api()`.
import { authToken, cfg, cognitoMode, logout } from './auth'

// Read on every call so a changed config.json value is used without rebuilding.
export const apiUrl = () => (cfg.apiUrl ?? 'http://localhost:8000').replace(/\/$/, '')
// Dev-mode switch: when set, send X-Dev-Email and no Authorization header. Must be empty in shared builds.
export const DEV_EMAIL = (import.meta.env.VITE_BOOKING_DEV_EMAIL ?? '').trim()

export class ApiError extends Error {
  constructor(status, code, detail) {
    super(detail || code)
    this.status = status
    this.code = code
    this.detail = detail
  }
}

// Sign out and go to /login (once), leaving the reason for the login page to show.
async function sessionLost(reason) {
  await logout()
  sessionStorage.setItem('authError', reason || 'Your session has expired. Please sign in again.')
  if (location.pathname !== '/login') location.href = '/login'
}

export async function api(path, opts = {}) {
  const headers = { 'content-type': 'application/json' }
  if (DEV_EMAIL) headers['x-dev-email'] = DEV_EMAIL
  else {
    const token = await authToken() // fresh each call; Amplify refreshes it
    if (!token && cognitoMode()) { // never call the API without a token
      await sessionLost('Please sign in to continue.')
      throw new ApiError(401, 'unauthorized', 'Please sign in to continue.')
    }
    if (token) headers.authorization = `Bearer ${token}`
  }
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 20_000)
  let r
  try {
    r = await fetch(apiUrl() + path, {
      method: opts.method ?? (opts.body ? 'POST' : 'GET'), headers, signal: ctl.signal,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    })
  } catch (e) {
    throw new ApiError(0, e.name === 'AbortError' ? 'timeout' : 'network_error', 'Booking service unreachable, try again shortly.')
  } finally { clearTimeout(timer) }
  const j = await r.json().catch(() => ({}))
  if (r.status === 401 && !DEV_EMAIL) await sessionLost(j.detail)
  if (!r.ok) throw new ApiError(r.status, j.error ?? 'error', j.detail ?? '')
  return j
}

/** Message to show for an error, following INTEGRATION.md 4.3. */
export function errorText(e) {
  if (!(e instanceof ApiError)) return e.message
  if (e.code === 'cannot_book_self') return "You can't book a meeting with yourself."
  if (e.code === 'slot_taken') return 'That time was just taken.'
  if (e.status === 422) return e.detail || 'Please check your input.'
  if (e.status === 404) return 'That executive is no longer available.'
  if (e.status >= 500 || e.status === 0) { console.error('booking api', e.status, e.code, e.detail); return 'Booking service unavailable, try again shortly.' }
  return e.detail || e.code
}

export const searchExecutives = (topic) => api('/executives/search', { body: { topic }, timeoutMs: 60_000 })
export const getDates = (id, duration) => api(`/executives/${encodeURIComponent(id)}/dates?duration=${duration}&days=30`)
export const getSlots = (id, date, duration) => api(`/executives/${encodeURIComponent(id)}/slots?date=${date}&duration=${duration}`)
export const createBooking = (b) => api('/bookings', { body: b })
export const myBookings = () => api('/bookings/me')
export const getMe = () => api('/me')

export const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
