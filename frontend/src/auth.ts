import { Amplify } from 'aws-amplify'
import { fetchAuthSession, getCurrentUser, signIn, signOut, signUp, confirmSignUp } from 'aws-amplify/auth'

// Cognito ids come from /config.json (written at deploy time) or, for local dev, from VITE_COGNITO_* env vars.
export const cfg: { userPoolId?: string; userPoolClientId?: string } = {
  userPoolId: import.meta.env.VITE_COGNITO_USER_POOL_ID || undefined,
  userPoolClientId: import.meta.env.VITE_COGNITO_CLIENT_ID || undefined,
}
// Dev mode (no Cognito): the API client sends X-Dev-Email instead of a token.
const devMode = !!(import.meta.env.VITE_BOOKING_DEV_EMAIL ?? '').trim()
let authed = false
export const isAuthed = () => authed
export const cognitoMode = () => !!cfg.userPoolId

export async function initAuth() {
  if (devMode) { authed = true; return }
  try {
    const r = await fetch('/config.json')
    if (r.ok && (r.headers.get('content-type') ?? '').includes('json')) {
      const j = await r.json(); if (j.userPoolId) Object.assign(cfg, j)
    }
  } catch { /* dev */ }
  if (cognitoMode()) {
    Amplify.configure({ Auth: { Cognito: { userPoolId: cfg.userPoolId!, userPoolClientId: cfg.userPoolClientId! } } })
    try { await getCurrentUser(); authed = true } catch { authed = false }
  } else authed = false
}

// The backend needs the ID token (it carries `email`), not the access token.
export async function authToken(): Promise<string | null> {
  if (!cognitoMode()) return null
  const s = await fetchAuthSession()
  return s.tokens?.idToken?.toString() ?? null
}

export async function login(email: string, password: string) {
  const r = await signIn({ username: email, password })
  if (!r.isSignedIn) throw new Error(`Further step required: ${r.nextStep.signInStep}`)
  authed = true
}
export const register = (email: string, password: string, name: string) =>
  signUp({ username: email, password, options: { userAttributes: { email, name } } })
export const confirm = (email: string, code: string) => confirmSignUp({ username: email, confirmationCode: code })
export async function logout() {
  if (cognitoMode()) await signOut()
  authed = false
}
