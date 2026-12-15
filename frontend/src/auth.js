import { Amplify } from 'aws-amplify'
import { fetchAuthSession, getCurrentUser, signIn, signOut, signUp, confirmSignUp } from 'aws-amplify/auth'

// Runtime config. Precedence: /config.json (public/config.json) -> VITE_* env vars -> defaults.
export const cfg = {
  apiUrl: import.meta.env.VITE_BOOKING_API_URL || undefined,
  userPoolId: import.meta.env.VITE_COGNITO_USER_POOL_ID || undefined,
  userPoolClientId: import.meta.env.VITE_COGNITO_CLIENT_ID || undefined,
}
// Dev mode (no Cognito): the API client sends X-Dev-Email instead of a token.
const devMode = !!(import.meta.env.VITE_BOOKING_DEV_EMAIL ?? '').trim()
let authed = false
export const isAuthed = () => authed
export const cognitoMode = () => !!cfg.userPoolId

// Loaded on every page load, never cached, so editing public/config.json + refresh is enough (no restart/rebuild).
async function loadRuntimeConfig() {
  try {
    const r = await fetch('/config.json', { cache: 'no-store' })
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return // no file: keep env values
    const j = await r.json()
    for (const k of ['apiUrl', 'userPoolId', 'userPoolClientId'])
      if (typeof j[k] === 'string' && j[k].trim()) cfg[k] = j[k].trim()
  } catch { /* unreadable file: keep env values */ }
}

export async function initAuth() {
  await loadRuntimeConfig() // first, so dev mode also gets apiUrl
  if (devMode) { authed = true; return }
  if (cognitoMode()) {
    Amplify.configure({ Auth: { Cognito: { userPoolId: cfg.userPoolId, userPoolClientId: cfg.userPoolClientId } } })
    try { await getCurrentUser(); authed = true } catch { authed = false }
  } else authed = false
}

// The backend needs the ID token (it carries `email`), not the access token.
export async function authToken() {
  if (!cognitoMode()) return null
  const s = await fetchAuthSession()
  return s.tokens?.idToken?.toString() ?? null
}

export async function login(email, password) {
  const r = await signIn({ username: email, password })
  if (!r.isSignedIn) throw new Error(`Further step required: ${r.nextStep.signInStep}`)
  authed = true
}
export const register = (email, password, name) =>
  signUp({ username: email, password, options: { userAttributes: { email, name } } })
export const confirm = (email, code) => confirmSignUp({ username: email, confirmationCode: code })
export async function logout() {
  if (cognitoMode()) await signOut()
  authed = false
}
