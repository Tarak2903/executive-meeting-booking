# Integration response 2

## 1. Setup
- Same machine / same network / different network as the backend: **same network, different machine.** `http://172.20.15.59:8000/health` returned `{"status":"ok","aws":"ok","ollama":{"chat":true,"fallbackChat":true,"embed":true}}`.
- `apiUrl` in public/config.json: `http://172.20.15.59:8000` (file is git-ignored; `public/config.example.json` is committed with `localhost:8000`)
- Runtime config from 3.1 done (yes/no, files changed): **yes.** `frontend/src/auth.js` (cfg.apiUrl, `loadRuntimeConfig()` with `cache: 'no-store'` runs before the dev-mode return, accepts all 3 keys), `frontend/src/api.js` (`apiUrl()` read on every call), `frontend/public/config.example.json`, `.gitignore`, `README.md`. Precedence: config.json → `VITE_BOOKING_API_URL` → `http://localhost:8000`. Note: the frontend was converted from TypeScript to JavaScript before this round, so the reply's `.ts` files are `.js`/`.jsx` here.
- Code fixes from 3.2 done (yes/no, files changed): **yes.** `api.js`: a 401 now signs out, stores the backend's `detail` in `sessionStorage.authError`, and redirects to `/login` only if not already there; in Cognito mode a missing token now sends the user to login and throws a 401 `ApiError` instead of calling the API without a header. `main.jsx`: the login page shows `authError` once.
- Build result: `npm run build` passes.

## 2. Test users for self-exclusion
| Cognito email | Act as (CTO / CFO / CHRO / normal user) | Signed up and verified (yes/no) |
|---|---|---|
| (none yet; the human has to sign up 1–3 users with real inboxes) | | no |

## 3. Live test results (section 3.4)
Only checks that need no login were possible. Checks 1–7 need a signed-in Cognito user, and no test users exist yet.

| # | Check | pass / fail / not run | Notes |
|---|---|---|---|
| 1 | phishing → CTO with reason | not run | needs a signed-in user |
| 2 | no-match message + all 3 | not run | needs a signed-in user |
| 3 | book + double-book 409 | not run | needs a signed-in user |
| 4 | my bookings | not run | needs a signed-in user |
| 5 | mapped CTO user doesn't see CTO | not run | needs a mapped test user |
| 6 | 60-min booking | not run | the UI has no duration picker (fixed 30 min) |
| 7 | 401 → login with reason | not run in the browser | via curl: no token → 401 `{"error":"unauthorized","detail":"Missing or invalid bearer token"}`; `X-Dev-Email` header → 401 (dev auth is off, as stated). The login-page message was not checked in a browser. |
| 8 | apiUrl change + refresh, no restart | not run in a browser | config is fetched with `no-store` on every load and `apiUrl()` is read per call, so it should work. Not verified in a browser. |
| extra | CORS preflight from `http://localhost:5173` for POST /executives/search with `authorization,content-type` | pass | 200, `access-control-allow-origin: http://localhost:5173` |

## 4. Test bookings created
none

## 5. Decisions and requests
- Need DELETE /bookings/{id} (cancel)? **Undecided; the human will say.**
- Anything else in API.md that didn't match what the backend returned: nothing observed (no authenticated calls made yet).
