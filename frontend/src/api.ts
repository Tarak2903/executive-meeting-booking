// Client for the booking backend (see ../API.md). Every screen goes through `api()`.
import { authToken, logout } from './auth'

export interface Executive {
  id: string; name: string; title: string; bio: string; topics: string[]; timezone: string
  relevance: number | null; reason: string | null
}
export interface SearchResult { matched: boolean; message: string | null; method: string; executives: Executive[] }
export interface DatesResult { executiveId: string; timezone: string; durationMinutes: number; dates: string[] }
export interface Slot { startUtc: string; endUtc: string; startLocal: string; endLocal: string }
export interface SlotsResult { executiveId: string; date: string; timezone: string; durationMinutes: number; slots: Slot[] }
export interface Booking {
  bookingId: string; executiveId: string; executiveName: string; topic: string; notes?: string | null
  startUtc: string; endUtc: string; htmlLink?: string | null; createdAt: string
}
export interface Me { sub: string; email: string; name: string | null }

export const API_URL: string = (import.meta.env.VITE_BOOKING_API_URL ?? 'http://localhost:8000').replace(/\/$/, '')
// Dev-mode switch: when set, send X-Dev-Email and no Authorization header. Must be empty in shared builds.
export const DEV_EMAIL: string = (import.meta.env.VITE_BOOKING_DEV_EMAIL ?? '').trim()

export class ApiError extends Error {
  constructor(public status: number, public code: string, public detail: string) { super(detail || code) }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (DEV_EMAIL) headers['x-dev-email'] = DEV_EMAIL
  else {
    const token = await authToken() // fresh each call; Amplify refreshes it
    if (token) headers.authorization = `Bearer ${token}`
  }
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 20_000)
  let r: Response
  try {
    r = await fetch(API_URL + path, {
      method: opts.method ?? (opts.body ? 'POST' : 'GET'), headers, signal: ctl.signal,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    })
  } catch (e) {
    throw new ApiError(0, (e as Error).name === 'AbortError' ? 'timeout' : 'network_error', 'Booking service unreachable, try again shortly.')
  } finally { clearTimeout(timer) }
  const j = await r.json().catch(() => ({}))
  if (r.status === 401 && !DEV_EMAIL) { await logout(); location.href = '/login' }
  if (!r.ok) throw new ApiError(r.status, j.error ?? 'error', j.detail ?? '')
  return j
}

/** Message to show for an error, following INTEGRATION.md 4.3. */
export function errorText(e: unknown): string {
  if (!(e instanceof ApiError)) return (e as Error).message
  if (e.code === 'cannot_book_self') return "You can't book a meeting with yourself."
  if (e.code === 'slot_taken') return 'That time was just taken.'
  if (e.status === 422) return e.detail || 'Please check your input.'
  if (e.status === 404) return 'That executive is no longer available.'
  if (e.status >= 500 || e.status === 502 || e.status === 0) { console.error('booking api', e.status, e.code, e.detail); return 'Booking service unavailable, try again shortly.' }
  return e.detail || e.code
}

export const searchExecutives = (topic: string) =>
  api<SearchResult>('/executives/search', { body: { topic }, timeoutMs: 60_000 })
export const getDates = (id: string, duration: number) =>
  api<DatesResult>(`/executives/${encodeURIComponent(id)}/dates?duration=${duration}&days=30`)
export const getSlots = (id: string, date: string, duration: number) =>
  api<SlotsResult>(`/executives/${encodeURIComponent(id)}/slots?date=${date}&duration=${duration}`)
export const createBooking = (b: { executiveId: string; start: string; durationMinutes: number; topic: string; notes?: string }) =>
  api<Booking>('/bookings', { body: b })
export const myBookings = () => api<Booking[]>('/bookings/me')
export const getMe = () => api<Me>('/me')

export const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
