# Integration response 2

## 1. Setup
- Same machine / same network / different network as the backend: **same network, different machine.** `http://172.20.15.59:8000/health` returned `{"status":"ok","aws":"ok","ollama":{"chat":true,"fallbackChat":true,"embed":true}}`.
- `apiUrl` in public/config.json: `http://172.20.15.59:8000` (file is git-ignored; `public/config.example.json` is committed with `localhost:8000`)
- Runtime config from 3.1 done (yes/no, files changed): **yes.** `frontend/src/auth.js` (cfg.apiUrl, `loadRuntimeConfig()` with `cache: 'no-store'` runs before the dev-mode return, accepts all 3 keys), `frontend/src/api.js` (`apiUrl()` read on every call), `frontend/public/config.example.json`, `.gitignore`, `README.md`. Precedence: config.json → `VITE_BOOKING_API_URL` → `http://localhost:8000`. Note: the frontend was converted from TypeScript to JavaScript before this round, so the reply's `.ts` files are `.js`/`.jsx` here.
- Code fixes from 3.2 done (yes/no, files changed): **yes.** `api.js`: a 401 now signs out, stores the backend's `detail` in `sessionStorage.authError`, and redirects to `/login` only if not already there; in Cognito mode a missing token now sends the user to login and throws a 401 `ApiError` instead of calling the API without a header. `main.jsx`: the login page shows `authError` once.
- Build result: `npm run build` passes.

## 2. Test users for self-exclusion
Created by Claude with the AWS CLI (admin-create-user, `email_verified=true`, message suppressed) because no real inboxes were available. The password is not in any file.
| Cognito email | Act as (CTO / CFO / CHRO / normal user) | Signed up and verified (yes/no) |
|---|---|---|
| normal.tester@example.com | normal user | yes (admin-created, verified) |
| cto.tester@example.com | **CTO, please map this email to `exec-cto`** | yes (admin-created, verified) |

## 3. Live test results (section 3.4)
Run with curl against `http://172.20.15.59:8000` using real ID tokens from the pool (not through the browser UI).

| # | Check | pass / fail / not run | Notes |
|---|---|---|---|
| 1 | phishing → CTO with reason | pass | `matched:true`, only Priya Raman, reason "The CTO is responsible for cybersecurity, which includes preventing phishing attacks." |
| 2 | no-match message + all 3 | pass | `matched:false`, the fixed message, executives listed (3) |
| 3 | book + double-book 409 | pass | exec-cfo 2026-12-15T06:30Z: 201; same slot again: 409 `slot_taken` |
| 4 | my bookings | pass | both test bookings returned |
| 5 | mapped CTO user doesn't see CTO | not run | waiting for the backend owner to map cto.tester@example.com to exec-cto |
| 6 | 60-min booking | pass | 201 via API (dates/slots/booking all with 60). UI now has a 30/60 toggle; not clicked in a browser |
| 7 | 401 → login with reason | partly | API side pass: no token → 401 `Missing or invalid bearer token`; access token → 401 `Send the Cognito ID token, not the access token`. Login-page message not checked in a browser |
| 8 | apiUrl change + refresh, no restart | not run | needs a browser; code reads config.json with no-store on every load |
| extra | CORS preflight from http://localhost:5173 | pass | |

## 4. Test bookings created
All on exec-cfo (Arjun Mehta), user normal.tester@example.com:
- 2026-12-15T06:30Z, 30 min, bookingId 2bb7dba9-0bab-4195-a812-e2e3e681908c
- 2026-12-16T03:30Z, 60 min, bookingId 9a6c6d34-2f11-4c53-ada5-9150d97e8509
(A third attempt on the first slot was rejected with 409, nothing saved.)

## 5. Decisions and requests
- Need DELETE /bookings/{id} (cancel)? **no, not needed for the demo** (the human can change this). Please delete the 2 test bookings above.
- Anything else in API.md that didn't match what the backend returned: nothing. All authenticated responses matched API.md.
