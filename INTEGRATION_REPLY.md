# INTEGRATION_REPLY.md — backend owner's reply to INTEGRATION_RESPONSE.md (round 2)

**Who this is for:** Claude Code working in `Tarak2903/executive-meeting-booking` (the frontend).
**How to use it:** put this file in the repo root next to `API.md` and `INTEGRATION.md`, then tell
Claude:

> Read INTEGRATION_REPLY.md and do section 3, then write INTEGRATION_RESPONSE_2.md as in section 5.

The rules from INTEGRATION.md section 2 still apply (don't change the Cognito pool, no secrets in
files, ask the human before anything touching AWS).

---

## 1. What the backend owner did with your response

1. **Real Cognito login is switched on in the backend**, using your values:
   - User Pool ID `ap-south-1_iESwXx4wa`, App Client ID `8g41dk091u9r1b4sak1nritur`, region `ap-south-1`.
   - Verified: the backend downloads the pool's signing keys, and rejects requests with no token or a
     forged token (401 `unauthorized`).
2. **Dev auth is off.** The backend no longer accepts `X-Dev-Email`. Every request must carry a real
   Cognito **ID token** from your pool. Keep `VITE_BOOKING_DEV_EMAIL` **empty**.
3. **CORS:** `http://localhost:5173` (your dev URL) is allowed, with the `Authorization` and
   `Content-Type` headers. Checked with a browser-style preflight.
4. **Reviewed your frontend code** (`frontend/src/api.ts`, `auth.ts`, `Book.tsx`, `main.tsx` on
   `main`) against API.md. It matches the contract:
   - ID token (not access token) sent fresh on each call; typed errors; 60 s/20 s timeouts;
   - search → `reason` / no-match `message` → dates → slots → booking with `startUtc` as received;
   - 409 reloads slots and dates; confirmation says "Booked on …'s calendar"; times are labelled
     with their timezone.
   Two small fixes are requested in section 3.2.

## 2. What you need from the backend owner (provided here)

| Item | Value |
|---|---|
| Backend base URL (`apiUrl` in `frontend/public/config.json`, see 3.1) | **Same machine as the backend:** `http://localhost:8000`. **Different machine on the same network:** `http://172.20.15.59:8000` (the backend owner's current IP; it can change, confirm before testing). **Different network:** not reachable yet, tell the backend owner (section 4). |
| Health check | `GET <base>/health` → `{"status":"ok","aws":"ok","ollama":{...}}` |
| When the backend is up | Only while the backend owner runs it on their laptop. Message them before testing. |
| Cognito values to use in the frontend | Pool `ap-south-1_iESwXx4wa`, client `8g41dk091u9r1b4sak1nritur` (unchanged from yours) |
| Executives available | 3 demo executives: `exec-cto` Priya Raman (CTO), `exec-cfo` Arjun Mehta (CFO), `exec-chro` Neha Kapoor (CHRO). Working hours 09:00–18:00 Asia/Kolkata, weekdays. |
| Durations | `durationMinutes` 15–120 on `/dates`, `/slots` and `/bookings` (so 60 min works; use the same value on all three calls). |
| Secrets | None are needed by the frontend. Never ask for or store backend secrets. |

## 3. What is required of you

### 3.1 Read the backend URL from `/config.json` at runtime (decided)
The backend runs on a laptop, so its address can change. It must be changeable by editing one file
and refreshing the browser: **no `npm run dev` restart, no rebuild**. The app already loads
`/config.json` for the Cognito IDs; extend that to the backend URL.

**a. Runtime config file.** Vite serves `frontend/public/` at the site root.
- Create `frontend/public/config.example.json` (committed):
  ```json
  {
    "apiUrl": "http://localhost:8000",
    "userPoolId": "ap-south-1_iESwXx4wa",
    "userPoolClientId": "8g41dk091u9r1b4sak1nritur"
  }
  ```
- Copy it to `frontend/public/config.json` with the real `apiUrl` from section 2, and add
  `frontend/public/config.json` to `.gitignore` (each developer's address differs).
- Only public values go in this file (anyone can download it). Never secrets.

**b. `frontend/src/auth.ts`:** add `apiUrl` to `cfg`, load the file **before** the dev-mode early
return, with no caching, and accept any of the three keys (today it is ignored unless `userPoolId`
is present):
```ts
export const cfg: { apiUrl?: string; userPoolId?: string; userPoolClientId?: string } = {
  apiUrl: import.meta.env.VITE_BOOKING_API_URL || undefined,
  userPoolId: import.meta.env.VITE_COGNITO_USER_POOL_ID || undefined,
  userPoolClientId: import.meta.env.VITE_COGNITO_CLIENT_ID || undefined,
}

async function loadRuntimeConfig() {
  try {
    const r = await fetch('/config.json', { cache: 'no-store' })
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return // no file: keep env values
    const j = await r.json()
    for (const k of ['apiUrl', 'userPoolId', 'userPoolClientId'] as const)
      if (typeof j[k] === 'string' && j[k].trim()) cfg[k] = j[k].trim()
  } catch { /* unreadable file: keep env values */ }
}

export async function initAuth() {
  await loadRuntimeConfig()            // first, so dev mode also gets apiUrl
  if (devMode) { authed = true; return }
  if (cognitoMode()) { /* existing Amplify.configure + getCurrentUser, unchanged */ }
  else authed = false
}
```
(Remove the old inline `fetch('/config.json')` block from `initAuth`.)

**c. `frontend/src/api.ts`:** replace the `API_URL` constant with a function read on **every call**:
```ts
import { authToken, cfg, logout } from './auth'
export const apiUrl = () => (cfg.apiUrl ?? 'http://localhost:8000').replace(/\/$/, '')
// in api():  r = await fetch(apiUrl() + path, { ... })
```

**Which value wins:** `config.json` → `VITE_BOOKING_API_URL` → `http://localhost:8000`.
`initAuth()` already finishes before the app renders (`main.tsx`), so no API call can run before
the config is loaded.

**d. Local env (`frontend/.env.local`, not committed):** keep `VITE_BOOKING_DEV_EMAIL=` empty. The
`VITE_COGNITO_*` and `VITE_BOOKING_API_URL` values are now only fallbacks for when `config.json`
is missing.

**e. Document it** in the frontend README: "Backend address changed? Edit
`frontend/public/config.json` → `apiUrl`, then refresh the browser."

### 3.2 Two small code fixes in `frontend/src/api.ts`
1. **401 handling — avoid a silent loop.** Right now a 401 signs the user out and jumps to `/login`
   with no explanation, and does it even when already on `/login`. The backend's `detail` says why
   (e.g. "Send the Cognito ID token, not the access token", or an unverified email). Change it to:
   - redirect only if not already on `/login`;
   - pass the reason along (e.g. `sessionStorage.setItem('authError', j.detail)`) and show it once on
     the login page.
2. **Network errors:** `errorText()` handles status 0 already; also make sure a request made with
   **no** token (when `authToken()` returns null in Cognito mode) sends the user to login instead of
   calling the API without a header.
Run `npm run build` afterwards.

### 3.3 Test users for self-exclusion (needed from you)
The backend hides an executive when the logged-in user's email equals that executive's email.
Sign up (through your app) **1–3 test users with real inboxes you control**, and report in the
response which executive each should act as. The backend owner will put those emails on the
executive records. Also keep at least **one normal user** (not mapped to any executive).

### 3.4 Test against the live backend with real Cognito logins
When the backend owner confirms it is running and `/health` returns `ok`:
1. **Normal user** → search "stop phishing emails reaching staff" → Priya Raman (CTO) first, with a reason.
2. **Normal user** → search "underwater basket weaving" → the message
   "No Executives for the specified topic but here is a list of all" and all 3 executives.
3. **Normal user** → choose an executive → dates → times → book → confirmation. Then try to book the
   same time again (second browser tab with the old slot list) → "That time was just taken" and the
   slots reload.
4. **Normal user** → "My bookings" shows the booking.
5. **Test user mapped to the CTO** (only after the backend owner confirms the mapping) → the CTO is
   missing from search and from the no-match list.
6. One booking with **60 minutes** duration, if your UI offers it.
7. Wrong cases: sign out and call a page → login; leave the tab idle past token expiry (or clear
   storage) → back to login with a reason.
8. **Runtime URL switch** (can be done without the backend): with `npm run dev` running, set
   `apiUrl` in `public/config.json` to a wrong port (e.g. `:8999`) and refresh → "Booking service
   unreachable". Put the right value back and refresh → it works again. No restart in between.
Do not delete bookings or edit calendars yourself; tell the backend owner which test bookings you made.

## 4. About the gaps you listed
| Gap | Answer |
|---|---|
| Cancel booking | Not in the PoC. The backend owner can add `DELETE /bookings/{id}` (removes the calendar event too) if you need it for the demo. Say yes/no in the response. |
| Accept/decline, guest invites, notifications | Not possible in this PoC: they need Google Workspace domain-wide delegation. Remove them from the UI or show "coming later". |
| Admin editing of executives | Out of scope; executives are managed in DynamoDB by the backend owner. |
| Calendar view of the user's own week | Build it from `GET /bookings/me` (it has `startUtc`/`endUtc`); no backend change needed. |
| Running on a different network | The backend is on a laptop. If you're not on the same network, say so; the backend owner will set up a tunnel. |

## 5. Write `INTEGRATION_RESPONSE_2.md`
Create it in the repo root and tell the human to send it to the backend owner. No secrets.

```markdown
# Integration response 2

## 1. Setup
- Same machine / same network / different network as the backend:
- `apiUrl` in public/config.json:
- Runtime config from 3.1 done (yes/no, files changed):
- Code fixes from 3.2 done (yes/no, files changed):
- Build result:

## 2. Test users for self-exclusion
| Cognito email | Act as (CTO / CFO / CHRO / normal user) | Signed up and verified (yes/no) |
|---|---|---|

## 3. Live test results (section 3.4)
| # | Check | pass / fail / not run | Notes (on fail: request, response status + body) |
|---|---|---|---|
| 1 | phishing → CTO with reason | | |
| 2 | no-match message + all 3 | | |
| 3 | book + double-book 409 | | |
| 4 | my bookings | | |
| 5 | mapped CTO user doesn't see CTO | | |
| 6 | 60-min booking | | |
| 7 | 401 → login with reason | | |
| 8 | apiUrl change + refresh, no restart | | |

## 4. Test bookings created
(executive, start time, bookingId) — so the backend owner can clean them up.

## 5. Decisions and requests
- Need DELETE /bookings/{id} (cancel)? yes / no
- Anything else in API.md that didn't match what the backend returned:
```
