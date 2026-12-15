# Executive Meeting Booking: the complete flow guide (frontend + backend)

Purpose: after reading this you should be able to explain every flow in the system, point to the exact
file and function responsible, and predict what happens when something goes wrong.

**How to read it.** Diagrams are written in Mermaid. GitHub renders them. In VS Code use the
"Markdown Preview Mermaid Support" extension.

**What is verified and what is not.**
- Everything under "frontend" comes from the actual source files in `frontend/src`.
- Everything about the backend comes from `API.md`, the backend owner's replies, and real requests we
  made against it. **The backend source code was never available to us.** Where the backend's internal
  behaviour is described, it is as documented by its owner, and is marked *(documented)*.
- All JSON examples are real responses captured during testing, trimmed for length.

---

## Table of contents
1. [The system in one picture](#1-the-system-in-one-picture)
2. [Vocabulary](#2-vocabulary)
3. [Repository map](#3-repository-map)
4. [Identity: how Cognito and tokens work](#4-identity-how-cognito-and-tokens-work)
5. [Frontend startup and configuration](#5-frontend-startup-and-configuration)
6. [Sign up, confirm, sign in, sign out](#6-sign-up-confirm-sign-in-sign-out)
7. [What happens on every API call](#7-what-happens-on-every-api-call)
8. [The booking journey, screen by screen](#8-the-booking-journey-screen-by-screen)
9. [Time zones and why `startUtc` is sent back untouched](#9-time-zones-and-why-startutc-is-sent-back-untouched)
10. [Concurrency: two people, one slot](#10-concurrency-two-people-one-slot)
11. [Self-exclusion](#11-self-exclusion)
12. [My bookings page](#12-my-bookings-page)
13. [Error handling: every path](#13-error-handling-every-path)
14. [Deployment and hosting](#14-deployment-and-hosting)
15. [Line-by-line code walkthrough](#15-line-by-line-code-walkthrough)
16. [API reference with real examples](#16-api-reference-with-real-examples)
17. [Test accounts and how it was tested](#17-test-accounts-and-how-it-was-tested)
18. [Troubleshooting table](#18-troubleshooting-table)
19. [Known limits and quirks](#19-known-limits-and-quirks)

---

## 1. The system in one picture

```mermaid
flowchart LR
  subgraph Browser["User's browser"]
    UI["React app<br/>(frontend/src)"]
    LS[("localStorage<br/>Cognito tokens")]
    UI <--> LS
  end

  subgraph Host["Static hosting"]
    S3["S3 website bucket<br/>or Vite dev server"]
    CFG["config.json<br/>apiUrl + Cognito IDs"]
    S3 --- CFG
  end

  subgraph AWS["AWS account, ap-south-1"]
    COG["Cognito user pool<br/>ap-south-1_iESwXx4wa"]
    DDB[("DynamoDB<br/>Executives + Bookings")]
  end

  subgraph Laptop["Backend owner's laptop, port 8000"]
    API["FastAPI backend"]
    LLM["Ollama local LLM<br/>(embeddings + judging)"]
    API --> LLM
  end

  GCAL["Google Calendar API<br/>(each executive's calendar)"]

  S3 -- "1. HTML, JS, config.json" --> UI
  UI -- "2. sign up / sign in" --> COG
  COG -- "3. ID token" --> UI
  UI -- "4. HTTP + Authorization: Bearer ID token" --> API
  API -- "5. fetch signing keys, verify token" --> COG
  API <--> DDB
  API <--> GCAL
```

**Who owns what**

| Part | Owner | Where it runs |
|---|---|---|
| React app | you | browser (files served from S3 or the Vite dev server) |
| Cognito user pool | you (created by the old app) | AWS |
| FastAPI backend, Ollama, DynamoDB tables, Google Calendar access | backend owner (your friend) | friend's laptop + AWS |

**The three golden rules of the design**
1. **The backend decides everything about business logic.** Who matches a topic, which times are free, who you may not book, whether a slot is taken. The frontend only displays results and passes your choices back.
2. **The Cognito ID token is your identity.** The backend reads your email from the verified token, never from anything the browser types.
3. **A slot is identified by its exact UTC instant.** The frontend sends back the `startUtc` string it received, untouched.

---

## 2. Vocabulary

| Term | Meaning |
|---|---|
| **Cognito** | Amazon's user directory and login service. Stores users, checks passwords, emails verification codes, issues tokens. |
| **User pool / app client** | The pool is the directory of users. The app client is the "registration" of your frontend with that pool. The frontend must present the pool ID and client ID. |
| **ID token** | A signed JWT proving who you are. Contains `email`, `sub`, `name`, `email_verified`, and `aud` (the app client ID). **This is what the backend wants.** |
| **Access token** | Another JWT for authorizing Cognito API calls. It has no `email`. The backend rejects it. |
| **Refresh token** | Long-lived token Amplify uses to get new ID/access tokens silently. |
| **JWT** | JSON Web Token: three base64 parts (header.payload.signature). Anyone can read it, only Cognito can sign it, and the backend verifies the signature against Cognito's public keys. |
| **Amplify** | The `aws-amplify` library. Handles sign up/in/out, stores tokens in `localStorage`, refreshes them. |
| **Executive** | A bookable person stored in the DynamoDB Executives table (CTO Priya Raman `exec-cto`, CFO Arjun Mehta `exec-cfo`, CHRO Neha Kapoor `exec-chro`). |
| **Slot** | A free time window of `durationMinutes` on an executive's calendar. |
| **CORS** | Browser rule: a page from origin A may call server B only if B's response says A is allowed. The backend keeps an `ALLOWED_ORIGINS` list. |
| **Preflight** | An automatic `OPTIONS` request the browser sends before a "non-simple" cross-origin request (here: because of the `Authorization` header). |
| **Origin** | scheme + host + port, e.g. `http://localhost:5173`. The S3 site is a different origin. |
| **React Query** | `@tanstack/react-query`: caches server data and refetches it. Used for `/me` and `/bookings/me`. |
| **SPA** | Single-page app: one `index.html`, JavaScript swaps screens; the URL changes via the History API. |
| **Embedding** | A list of numbers representing the meaning of a text. Similar meanings give nearby numbers. *(documented)* |
| **UTC** | The global reference time. `2026-12-17T03:30:00Z` (the `Z`) is one exact instant worldwide. |

---

## 3. Repository map

```text
Poc/
├── README.md                 how to run / host
├── FLOW_GUIDE.md             this file
├── API.md                    the contract between frontend and backend (written by the backend owner)
├── INTEGRATION*.md           the hand-off documents between the two Claudes
└── frontend/
    ├── index.html            the single HTML page; loads /src/main.jsx
    ├── package.json          dependencies + scripts (dev, build, preview)
    ├── vite.config.js        dev server on port 5173
    ├── .env.example          fallback settings (VITE_* variables)
    ├── public/
    │   ├── config.example.json   committed template
    │   └── config.json           real values (git-ignored), served at /config.json
    └── src/
        ├── main.jsx          entry: router, Login, Shell, My bookings
        ├── auth.js           Cognito/Amplify + runtime config
        ├── api.js            the one HTTP client + endpoint helpers + error text
        ├── Book.jsx          the 4-step booking flow
        └── style.css         styles
```

```mermaid
flowchart TD
  HTML["index.html"] --> MAIN["main.jsx<br/>routes, Login, Shell, Dashboard"]
  MAIN --> AUTH["auth.js<br/>initAuth, login, register, confirm, logout, authToken, cfg"]
  MAIN --> API["api.js<br/>api(), helpers, errorText, ApiError"]
  MAIN --> BOOK["Book.jsx<br/>4-step booking"]
  BOOK --> API
  API --> AUTH
  AUTH --> AMP["aws-amplify"]
  MAIN --> RQ["@tanstack/react-query"]
  MAIN --> RR["react-router-dom"]
  BOOK --> LUX["luxon (time zones)"]
  MAIN --> LUX
```

Dependency rule: **screens never call `fetch`**. `main.jsx` and `Book.jsx` call helpers from `api.js`;
`api.js` asks `auth.js` for the token. `auth.js` imports nothing from the app (no import cycle).

---

## 4. Identity: how Cognito and tokens work

### 4.1 What is inside the ID token
A decoded ID token for our test user (shape, not the real signature):

```json
{
  "sub": "91132d2a-40d1-70df-c197-00739ed1349c",
  "email": "normal.tester@example.com",
  "email_verified": true,
  "name": "Test normal",
  "aud": "8g41dk091u9r1b4sak1nritur",
  "iss": "https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_iESwXx4wa",
  "token_use": "id",
  "exp": 1765778000
}
```
- `aud` = the app client ID. The backend checks it equals the client ID it was told.
- `token_use: "id"` vs `"access"`. The backend refuses `access` with the message
  `Send the Cognito ID token, not the access token`.
- `iss` identifies the pool whose public keys must verify the signature.

### 4.2 How the backend verifies a token *(documented, behaviour confirmed by tests)*

```mermaid
sequenceDiagram
  autonumber
  participant B as Backend
  participant C as Cognito JWKS endpoint
  Note over B: At startup or first use
  B->>C: GET .well-known/jwks.json for the pool
  C-->>B: public signing keys
  Note over B: On every request
  B->>B: read Authorization header, split "Bearer " and token
  B->>B: signature valid for one of the keys?
  B->>B: not expired? aud equals client ID? token_use is id?
  B->>B: email_verified is true?
  B->>B: take email from the token claims
  Note over B: Any failure returns 401 with error unauthorized
```

Confirmed behaviours (real tests):
| Request | Response |
|---|---|
| No `Authorization` header | `401 {"error":"unauthorized","detail":"Missing or invalid bearer token"}` |
| `X-Dev-Email: tester@example.com` only | `401` (dev auth is switched off) |
| Access token instead of ID token | `401 {"error":"unauthorized","detail":"Send the Cognito ID token, not the access token"}` |
| Valid ID token | `200` |

### 4.3 Where tokens live in the browser
Amplify stores them in `localStorage` (we observed 6 keys after login: the three tokens plus bookkeeping
such as last-user and the device/clock-drift keys). `localStorage.clear()` therefore logs you out silently.
Amplify reads storage on every `fetchAuthSession()`, so clearing it takes effect on the very next API call.

---

## 5. Frontend startup and configuration

### 5.1 Startup sequence

```mermaid
sequenceDiagram
  autonumber
  participant U as Browser
  participant H as Host (S3 or Vite)
  participant A as auth.js initAuth()
  participant R as React

  U->>H: GET /  (index.html)
  H-->>U: index.html referencing the JS bundle
  U->>H: GET JS bundle and CSS
  Note over U: main.jsx runs. It calls initAuth() BEFORE rendering anything
  U->>A: initAuth()
  A->>H: fetch /config.json with cache no-store
  H-->>A: apiUrl, userPoolId, userPoolClientId (or 404/HTML if missing)
  A->>A: merge valid string keys into cfg, config.json wins over env vars
  alt devMode (VITE_BOOKING_DEV_EMAIL set)
    A->>A: authed = true, skip Cognito
  else Cognito IDs available
    A->>A: Amplify.configure(pool, client)
    A->>A: getCurrentUser() succeeds? authed = true else false
  else no Cognito IDs
    A->>A: authed = false
  end
  A-->>R: promise resolves
  R->>U: createRoot().render(app) then router picks the page
```

Why `initAuth()` finishes before rendering: every later `api()` call reads `cfg.apiUrl`. Rendering first
could fire a request before the config is loaded and hit the wrong address.

### 5.2 Configuration precedence

```mermaid
flowchart TD
  S["Need a setting:<br/>apiUrl / userPoolId / userPoolClientId"] --> A{"non-empty string<br/>in /config.json?"}
  A -- yes --> W["use config.json value (trimmed)"]
  A -- no --> B{"VITE_* env var set?<br/>(baked in at build time)"}
  B -- yes --> W2["use the env value"]
  B -- no --> C{"which setting?"}
  C -- apiUrl --> D["http://localhost:8000"]
  C -- Cognito IDs --> E["undefined, so the login page says Cognito is not configured"]
```

| Setting | config.json key | Env var | Default |
|---|---|---|---|
| Backend address | `apiUrl` | `VITE_BOOKING_API_URL` | `http://localhost:8000` |
| Pool ID | `userPoolId` | `VITE_COGNITO_USER_POOL_ID` | none |
| App client ID | `userPoolClientId` | `VITE_COGNITO_CLIENT_ID` | none |
| Dev shortcut | n/a | `VITE_BOOKING_DEV_EMAIL` | empty (off) |

Details that matter:
- `config.json` is fetched with `{cache: 'no-store'}` on **every page load**. Edit it, refresh, done: no rebuild.
- If the file is missing, Vite's dev server answers with `index.html`. The code checks the response's
  `content-type` contains `json` before parsing, so HTML is ignored and env values stay.
- Only public values belong in `config.json`. Anyone can download it.
- `VITE_*` variables are **baked into the JS at build time**; `config.json` is read **at run time**.
  That difference is why the runtime file was introduced.
- Dev mode (`X-Dev-Email`) is now useless against the real backend because the backend turned dev auth off.

---

## 6. Sign up, confirm, sign in, sign out

All of this talks **only to Cognito**. The booking backend is not involved.

### 6.1 Sign up and confirm

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant L as Login component (main.jsx)
  participant AU as auth.js
  participant CG as Cognito
  participant M as User's mailbox

  User->>L: click "Create account", fill email, name, password
  L->>AU: register(email, password, name)
  AU->>CG: signUp(username=email, password, attributes email+name)
  CG-->>M: email with 6-digit code
  CG-->>AU: success (user is UNCONFIRMED)
  L->>L: setMode('confirm') shows the code box
  User->>L: type the code, click "Confirm & sign in"
  L->>AU: confirm(email, code)
  AU->>CG: confirmSignUp
  CG-->>AU: ok (email marked verified)
  L->>AU: login(email, password)
  AU->>CG: signIn
  CG-->>AU: ID, access, refresh tokens (stored by Amplify)
  AU->>AU: authed = true
  L->>L: navigate('/')
```

Why the email gets `email_verified = true`: the pool has `AutoVerifiedAttributes: ['email']`, so entering the
emailed code verifies it. An unverified user would be rejected by the backend with 401.

### 6.2 The Login component as a state machine

```mermaid
stateDiagram-v2
  [*] --> in
  in --> up: click Create account
  up --> in: click Back
  up --> confirm: Sign up succeeded
  confirm --> [*]: Confirm succeeded, then login(), then go to /
  in --> [*]: Sign in succeeded, then go to /
```
Every button runs through `run(fn)`: clear the error, `await fn()`, and on exception put `e.message` into the red error line.
Which fields show: email always; name only in `up`; password in `in` and `up`; code only in `confirm`.
If Cognito isn't configured the component returns only an explanatory message.

### 6.3 Sign in with an existing account
`login()` → Cognito `signIn`. If Cognito demands another step (for example MFA) `r.isSignedIn` is false and
the code throws `Further step required: …` (shown in red). Otherwise `authed = true` and the app navigates to `/`.

### 6.4 Sign out
`logout()` → `signOut()` clears Amplify's stored tokens, `authed = false`. The Shell's button also calls
`qc.clear()` (empties React Query's cache so the next user can't briefly see your bookings) and goes to `/login`.
In dev mode the Sign out button is hidden.

### 6.5 Route guard

```mermaid
flowchart TD
  R["Any URL"] --> M{"Matching route"}
  M -- "/login" --> LOGIN["Login component"]
  M -- "/ or /book" --> SH["Shell"]
  M -- "anything else" --> NAV["redirect to /"]
  SH --> G{"isAuthed()?"}
  G -- no --> TOLOGIN["redirect to /login"]
  G -- yes --> OK["render nav bar + page"]
```
`isAuthed()` reads a plain module variable, not React state (see limits in section 19).

---

## 7. What happens on every API call

### 7.1 The full sequence (including CORS preflight)

```mermaid
sequenceDiagram
  autonumber
  participant S as Screen (Book.jsx or main.jsx)
  participant AP as api.js api()
  participant AU as auth.js authToken()
  participant AM as Amplify
  participant BR as Browser fetch
  participant BE as Backend

  S->>AP: e.g. getDates("exec-cfo", 30)
  AP->>AU: authToken()
  AU->>AM: fetchAuthSession()
  AM->>AM: tokens valid? else refresh with refresh token
  AM-->>AU: session with idToken
  AU-->>AP: ID token string (or null)
  alt token is null and Cognito mode
    AP->>AP: sessionLost("Please sign in to continue.")
    AP-->>S: throw ApiError 401
  end
  AP->>AP: build headers, start 20s abort timer (60s for search)
  AP->>BR: fetch(apiUrl() + path)
  BR->>BE: OPTIONS preflight, Origin + Access-Control-Request-Headers
  BE-->>BR: 200 only if Origin is in ALLOWED_ORIGINS
  BR->>BE: the real GET/POST with Authorization: Bearer token
  BE->>BE: verify token, read email
  BE-->>BR: JSON body + status
  BR-->>AP: Response
  AP->>AP: clearTimeout, parse JSON (empty object if it fails)
  alt status 401
    AP->>AP: sessionLost(detail)
  end
  alt status not 2xx
    AP-->>S: throw ApiError(status, code, detail)
  else 2xx
    AP-->>S: parsed JSON
  end
```

### 7.2 Decision flow inside `api()`

```mermaid
flowchart TD
  START["api(path, opts)"] --> DEV{"DEV_EMAIL set?"}
  DEV -- yes --> H1["header x-dev-email"]
  DEV -- no --> TOK["token = await authToken()"]
  TOK --> NT{"token null AND Cognito mode?"}
  NT -- yes --> SL1["sessionLost('Please sign in to continue.')<br/>throw ApiError 401"]
  NT -- no --> H2["header Authorization: Bearer token"]
  H1 --> F
  H2 --> F["fetch(apiUrl() + path) with AbortController"]
  F --> NET{"fetch threw?"}
  NET -- yes --> E0["ApiError status 0<br/>code timeout if aborted else network_error<br/>detail: Booking service unreachable"]
  NET -- no --> J["json = await r.json() or {}"]
  J --> S401{"status 401 and not dev mode?"}
  S401 -- yes --> SL2["sessionLost(json.detail)"]
  S401 -- no --> OK{"r.ok?"}
  SL2 --> OK
  OK -- no --> ER["throw ApiError(status, json.error, json.detail)"]
  OK -- yes --> RET["return json"]
```

`sessionLost(reason)`: sign out, store the reason in `sessionStorage['authError']`, and set
`location.href = '/login'` **only if not already on `/login`** (avoids a redirect loop). The Login component
reads that key once on first render and removes it, so the message shows exactly once.

### 7.3 Timeouts
| Call | Timeout | Why |
|---|---|---|
| `POST /executives/search` | 60 s | local LLM takes about 5-10 s *(documented)* |
| everything else | 20 s | calendar lookups |
Implemented with `AbortController` + `setTimeout(() => ctl.abort(), ms)`, cleared in `finally`.

### 7.4 `errorText()`: the mapping from error to what the user sees
| Condition | Message shown |
|---|---|
| not an `ApiError` | `e.message` |
| code `cannot_book_self` | "You can't book a meeting with yourself." |
| code `slot_taken` | "That time was just taken." |
| status 422 | backend `detail`, or "Please check your input." |
| status 404 | "That executive is no longer available." |
| status 0 or >= 500 | "Booking service unavailable, try again shortly." (and the real code/detail go to `console.error`) |
| anything else | `detail` or the code |

---

## 8. The booking journey, screen by screen

### 8.1 Overview

```mermaid
flowchart LR
  T["1. Topic<br/>type topic, pick 30 or 60 min"] -->|"POST /executives/search"| X["2. Executive<br/>matches or all executives"]
  X -->|"GET /executives/id/dates"| D["3. Date<br/>buttons for free dates"]
  D -->|"GET /executives/id/slots"| TM["4. Time<br/>buttons for free times"]
  TM -->|"POST /bookings"| C["Confirmation<br/>Booked on NAME's calendar"]
  X -- Back --> T
  D -- Back --> X
  TM -- Back --> D
  TM -- "409 slot_taken" --> TM
  TM -- "404 executive_not_found" --> T
```

### 8.2 `Book.jsx` state, and what each piece of state is for

| State | Holds | Reset when |
|---|---|---|
| `step` | `'topic' \| 'executives' \| 'date' \| 'time'` | navigation |
| `topic`, `notes`, `duration` | what you typed/chose; duration is 30 or 60 and is the **same value used on dates, slots and booking** | never (until reload) |
| `res` | the search result | each search |
| `exec` | the executive you chose | each choice |
| `dates` / `date` | free dates for that executive / the chosen date | each executive choice |
| `slots` / `pick` | free slots that day / the chosen slot | each date choice, and after a 409 |
| `busy` | a request is running; disables buttons | `run()` finally block |
| `err` / `msg` | red error banner / softer message such as "just taken" | start of each `run()` / on pick |
| `done` | the booking object; when set, the confirmation replaces the whole screen | never |

`run(fn)` is the wrapper used by every action:
```js
const run = async (fn) => { setErr(''); setBusy(true);
  try { await fn() } catch (e) { setErr(errorText(e)) } finally { setBusy(false) } }
```

### 8.3 Screen 1: topic, then search

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant B as Book.jsx
  participant AP as api.js
  participant BE as Backend
  participant DB as DynamoDB
  participant LL as Ollama

  U->>B: types topic, picks 30 or 60 min, clicks "Find the right person"
  Note over B: button disabled unless topic.trim().length >= 2 and not busy
  B->>B: run(find)
  B->>AP: searchExecutives(topic.trim()), timeout 60s
  AP->>BE: POST /executives/search {"topic": "..."}
  BE->>BE: verify token, get caller email
  BE->>DB: load active executives (cached about 60s)
  BE->>BE: remove the caller if their email equals an executive's email
  BE->>LL: embeddings of topic and executive profiles, shortlist by similarity
  BE->>LL: ask: which of these truly fit? give a one-line reason each
  LL-->>BE: chosen executives + reasons
  alt at least one fits
    BE-->>AP: matched true, message null, executives with relevance and reason
  else nobody fits
    BE-->>AP: matched false, fixed message, ALL executives (minus caller), reason null
  end
  AP-->>B: result
  B->>B: setRes(result), setStep('executives')
```

Real response, topic "stop phishing emails reaching staff":
```json
{"matched":true,"message":null,"method":"llm","executives":[{
  "id":"exec-cto","name":"Priya Raman","title":"Chief Technology Officer",
  "bio":"Oversees engineering, platform reliability, security engineering and the technology roadmap.",
  "topics":["cloud architecture","AI and machine learning","product engineering","DevOps","technical roadmap","cybersecurity","network security"],
  "timezone":"Asia/Kolkata","relevance":0.9,
  "reason":"The CTO is responsible for cybersecurity, which includes preventing phishing attacks."}]}
```
Real response, topic "underwater basket weaving":
```json
{"matched":false,"message":"No Executives for the specified topic but here is a list of all",
 "method":"llm","executives":[{"id":"exec-cfo","name":"Arjun Mehta", "...":"..."}, "... 3 executives, relevance/reason null"]}
```

The topic does not need the executive's keywords: "phishing emails" finds the CTO whose tags say "cybersecurity".
The frontend decides what to show using **`matched`**, never `method` (which is informational only).

### 8.4 Screen 2: executives
Render logic in `Book.jsx`:
- If `res.matched` is false and a `message` exists, show it in bold above the list.
- Heading: "Best matches" or "All executives".
- Each row: name, title, bio; and "Why this executive: <reason>" **only when `res.matched` and `reason` exist**.
- "Choose" is disabled while `busy`.

Clicking Choose runs `choose(x)`: fetch dates first, and only then change screen. This means that if the date fetch fails
you stay on the executive list with a red error, not on a blank date screen.

### 8.5 Screens 3 and 4: dates and slots

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant B as Book.jsx
  participant BE as Backend
  participant DB as DynamoDB
  participant G as Google Calendar

  U->>B: clicks Choose on an executive
  B->>BE: GET /executives/exec-cfo/dates?duration=30&days=30
  BE->>G: free/busy for the next 30 days
  BE->>DB: existing bookings for that executive
  BE->>BE: keep weekdays, 09:00-18:00 in executive's zone, at least 60 min from now, minus busy and booked
  BE-->>B: {"dates":["2026-12-15","2026-12-16","2026-12-17", ...]}
  B->>B: setStep('date') shows one button per date
  U->>B: clicks a date, e.g. Thu 17 Dec
  B->>BE: GET /executives/exec-cfo/slots?date=2026-12-17&duration=30
  BE->>G: free/busy for that day
  BE->>DB: bookings that day
  BE-->>B: slots with startUtc, endUtc, startLocal, endLocal
  B->>B: setStep('time') shows one button per slot
```

Real dates response (trimmed):
```json
{"executiveId":"exec-cfo","timezone":"Asia/Kolkata","durationMinutes":30,
 "dates":["2026-12-15","2026-12-16","2026-12-17","2026-12-18","2026-12-21","2026-12-22","2026-12-23","2026-12-24","2026-12-25"]}
```
Real slots response (trimmed):
```json
{"executiveId":"exec-cfo","date":"2026-12-15","timezone":"Asia/Kolkata","durationMinutes":30,
 "slots":[{"startUtc":"2026-12-15T06:30:00Z","endUtc":"2026-12-15T07:00:00Z",
           "startLocal":"2026-12-15T12:00:00+05:30","endLocal":"2026-12-15T12:30:00+05:30"}]}
```
Notice the date list stepped over the weekend (Fri 18 Dec to Mon 21 Dec): the backend returns weekdays only, and
the frontend shows exactly what it is given. The first slot on 15 Dec is 12:00 IST because "at least 60 minutes from
now" removed the earlier ones.

### 8.6 The booking itself

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant B as Book.jsx confirm()
  participant BE as Backend
  participant DB as DynamoDB
  participant G as Google Calendar

  U->>B: selects a time button then clicks "Book meeting"
  B->>BE: POST /bookings {executiveId, start: slot.startUtc, durationMinutes, topic, notes}
  BE->>BE: verify token, get caller email, reject if caller IS this executive (403)
  BE->>G: re-check the slot is still free
  alt slot no longer free
    BE-->>B: 409 slot_taken
  else free
    BE->>DB: conditional write (fails if another booking took the slot)
    alt conditional write fails
      BE-->>B: 409 slot_taken
    else saved
      BE->>G: create event on executive's calendar (user's email in description)
      alt Google fails
        BE->>DB: delete the booking just saved (rollback)
        BE-->>B: 502 calendar_error
      else event created
        BE-->>B: 201 booking with bookingId and htmlLink
      end
    end
  end
```

Request body the frontend sends:
```json
{"executiveId":"exec-cfo","start":"2026-12-15T06:30:00Z","durationMinutes":30,
 "topic":"Integration test booking (safe to delete)"}
```
(`notes` is included only when non-empty: `notes: notes.trim() || undefined`, and `JSON.stringify` drops `undefined`.)

201 response:
```json
{"bookingId":"2bb7dba9-0bab-4195-a812-e2e3e681908c","executiveId":"exec-cfo","executiveName":"Arjun Mehta",
 "topic":"Integration test booking (safe to delete)","notes":"",
 "startUtc":"2026-12-15T06:30:00Z","endUtc":"2026-12-15T07:00:00Z",
 "htmlLink":"https://www.google.com/calendar/event?eid=...","createdAt":"2026-12-15T05:04:26.460385Z"}
```

Outcome handling in `confirm()`:
```mermaid
flowchart TD
  C["createBooking(...)"] --> R{"result"}
  R -- "201" --> D["setDone(booking): confirmation screen"]
  R -- "ApiError slot_taken" --> T["setMsg('That time was just taken...')<br/>setPick(null)<br/>reloadSlots(): refetch slots AND dates"]
  R -- "ApiError executive_not_found" --> N["setStep('topic'), rethrow so run() shows the message"]
  R -- "any other error" --> O["rethrow so run() shows errorText(e) in red"]
```
Why `reloadSlots` refetches dates too: if the slot just lost was the last one of that day, the date should disappear from the date list.

The confirmation screen wording is deliberate: **"Booked on <name>'s calendar."** The user is not sent a Google invite (that needs Google
Workspace admin delegation); their email is only in the event description.

---

## 9. Time zones and why `startUtc` is sent back untouched

Three clocks are in play: the **executive's** zone (Asia/Kolkata, UTC+05:30), the **user's** browser zone, and **UTC**.

| Field | Example | Used for |
|---|---|---|
| `startUtc` | `2026-12-17T03:30:00Z` | the identity of the slot. Sent back in `POST /bookings` **exactly as received**. |
| `startLocal` | `2026-12-17T09:00:00+05:30` | displayed as the executive's wall-clock time |
| `tz` (frontend) | `Intl.DateTimeFormat().resolvedOptions().timeZone` | the user's own zone |

Display code:
```js
const fmtTime = (iso, zone) => DateTime.fromISO(iso, { setZone: true }).setZone(zone).toFormat('h:mm a')
```
- `{ setZone: true }` keeps the offset inside the string (`+05:30`) instead of converting to the machine's zone.
- Buttons show the executive's time. Under the buttons: "Selected: 9:00 AM Asia/Kolkata (your time: 3:30 AM Europe/London)".
- Why never recompute `startUtc` in the browser: round-trips through local time can shift by the offset or a DST change.
  By passing the backend's own string back, the backend sees the identical instant it created.
- Cosmetic gotcha: browsers' `Intl` output may put a **non-breaking space** before AM/PM. Test scripts that match "9:00 AM" with a normal space fail; use `\s`.

```mermaid
flowchart LR
  BE["Backend slot<br/>startUtc 03:30Z"] --> FE1["button text via startLocal<br/>9:00 AM Asia/Kolkata"]
  BE --> FE2["user's own time via startUtc and tz<br/>e.g. 3:30 AM Europe/London"]
  BE --> KEEP["kept verbatim in pick.startUtc"]
  KEEP --> POST["POST /bookings start = 03:30Z"]
```

---

## 10. Concurrency: two people, one slot

The "slot list" in a browser tab is a snapshot. It can be stale the moment it's drawn.

```mermaid
sequenceDiagram
  autonumber
  actor A as User A (tab 1)
  actor B as User B (tab 2)
  participant FA as Frontend A
  participant FB as Frontend B
  participant BE as Backend
  participant DB as DynamoDB

  FA->>BE: GET slots (09:00 is free)
  FB->>BE: GET slots (09:00 is free)
  A->>FA: select 09:00, Book
  FA->>BE: POST /bookings start=03:30Z
  BE->>DB: conditional write succeeds
  BE-->>FA: 201
  B->>FB: select 09:00 (stale list), Book
  FB->>BE: POST /bookings start=03:30Z
  BE->>BE: re-check free? no
  BE-->>FB: 409 slot_taken
  FB->>FB: show "That time was just taken", clear selection
  FB->>BE: GET slots + dates again
  BE-->>FB: fresh list without 09:00
```
The protection is **in the backend**: re-check against the calendar, then a DynamoDB conditional write. The frontend's only
job is to handle the 409 gracefully. We tested this in a real browser with two tabs: tab B showed the message, the slot disappeared, and the
Book button became disabled again.

---

## 11. Self-exclusion

Rule *(documented)*: if the logged-in user's email equals an executive's email in the Executives table, that executive is
removed from search results and from the "all executives" list, and booking them returns `403 cannot_book_self`.

```mermaid
flowchart TD
  REQ["Authenticated request"] --> EM["email from verified token"]
  EM --> LOAD["load executives from DynamoDB"]
  LOAD --> CMP{"any executive.email == token email?<br/>(case-insensitive assumption)"}
  CMP -- yes --> HIDE["remove that executive from every list and search"]
  CMP -- no --> SHOW["list unchanged"]
  HIDE --> BOOKCHK["POST /bookings for that executive"]
  BOOKCHK --> E403["403 cannot_book_self"]
```
The **frontend has no self-exclusion code at all**. In our browser test, `cto.tester@example.com` (mapped to `exec-cto` by the
backend owner) searched the phishing topic and got the no-match message with only the CFO and CHRO.

This works only because the Cognito email and the Executives-table email are identical. The demo executives' own emails
(`@demo-exec.example`) cannot receive verification mail, which is why a real test user had to be mapped onto one.

---

## 12. My bookings page

```mermaid
sequenceDiagram
  participant D as Dashboard (main.jsx)
  participant RQ as React Query
  participant AP as api.js
  participant BE as Backend
  D->>RQ: useQuery(['bookings'], myBookings)
  RQ->>AP: myBookings()
  AP->>BE: GET /bookings/me
  BE->>BE: filter bookings by the token's email
  BE-->>AP: array of booking objects, oldest first
  AP-->>RQ: data
  RQ-->>D: data, isLoading, error
  D->>D: render rows: topic with executive, time in user's zone
```
States rendered: `isLoading` shows "Loading…", `error` shows "Booking service unavailable, try again shortly.",
empty list shows "You haven't booked any meetings." There is no cancel button, because the backend has no `DELETE` endpoint.

React Query defaults set in `main.jsx`: `refetchOnWindowFocus: false`, `retry: false` (errors show immediately, nothing retries silently).
The header name comes from `useQuery(['me'], getMe)` with `enabled: isAuthed()`.

---

## 13. Error handling: every path

### 13.1 Backend errors (all shaped `{"error": code, "detail": text}`)

| Status | `error` | Cause | What the frontend does |
|---|---|---|---|
| 401 | `unauthorized` | no/invalid/expired token, access token, unverified email | `sessionLost(detail)`: sign out, remember reason, go to `/login` |
| 403 | `cannot_book_self` | caller is that executive | red message "You can't book a meeting with yourself." |
| 404 | `executive_not_found` | unknown/inactive executive | message; on booking, go back to the topic step |
| 409 | `slot_taken` | slot busy or booked first | "That time was just taken", clear pick, reload slots and dates |
| 422 | `validation_error`, `slot_not_bookable`, `date_in_past`, `date_too_far`, `start_needs_timezone` | bad input | show `detail` |
| 502 | `calendar_error`, `calendar_not_accessible` | Google problem (booking not saved) | "Booking service unavailable, try again shortly." |
| 503 | `aws_session_expired`, `aws_error`, `auth_unavailable` | backend-side outage (e.g. owner's AWS login expired) | same unavailable message |
| 500 | `calendar_not_configured`, `auth_not_configured`, `internal_error` | misconfiguration/bug | same unavailable message |

### 13.2 Network-level failures (never reached the backend)

| What happened | Cause | `ApiError` | User sees |
|---|---|---|---|
| fetch throws, error name `AbortError` | timeout (20 s or 60 s) | status 0, code `timeout` | "Booking service unavailable, try again shortly." |
| fetch throws, other | backend off, wrong IP, no network, **CORS blocked** | status 0, code `network_error` | same |

CORS blocks look identical to "backend down" from JavaScript (the browser hides the details). Look in DevTools → Console/Network for
"blocked by CORS policy" to tell them apart.

### 13.3 Session expiry path

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant S as Any screen
  participant AP as api.js
  participant AM as Amplify
  participant L as Login page

  Note over U,AM: Storage was cleared, or refresh token expired
  U->>S: performs an action (e.g. clicks Find)
  S->>AP: api(...)
  AP->>AM: fetchAuthSession()
  AM-->>AP: no tokens
  AP->>AP: token null and Cognito mode
  AP->>AM: signOut() / authed = false
  AP->>AP: sessionStorage.authError = "Please sign in to continue."
  AP->>L: location.href = "/login" (only if not already there)
  L->>L: on first render read authError, remove it, show once in red
  AP-->>S: throws ApiError(401) (screen's catch shows nothing harmful, page is navigating away)
```
Subtle but tested: just **opening** `/book` after clearing storage does not redirect (the Book page makes no request when it loads). The redirect
happens at the next API call, e.g. pressing Find, or visiting My bookings.

---

## 14. Deployment and hosting

### 14.1 Where things are
```mermaid
flowchart LR
  subgraph Dev["Your machine"]
    SRC["frontend/src"] -->|"npm run build"| DIST["frontend/dist<br/>index.html, assets, config.json"]
  end
  DIST -->|"aws s3 sync / cp"| BUCKET[("S3 bucket<br/>executive-meeting-booking-frontend-053578820578<br/>website hosting ON, public read of objects")]
  BUCKET -->|"http://...s3-website.ap-south-1.amazonaws.com"| USER["User's browser"]
  USER -->|"API calls (HTTP)"| BE["Backend 172.20.15.59:8000"]
```

### 14.2 Why S3 website hosting and not an HTTPS host
S3 **website endpoints are HTTP only**. The backend is also plain HTTP on a private IP. A page served over HTTPS may not call
an HTTP API (browsers block "mixed content"), so Vercel/Netlify would not work until the backend gets HTTPS (e.g. a tunnel).
Two plain-HTTP sides work together.

### 14.3 Cache policy used on upload
| Object | `Cache-Control` | Why |
|---|---|---|
| `assets/*` (hashed file names) | `public,max-age=31536000,immutable` | name changes whenever content changes |
| `index.html` | `no-cache` | must always revalidate to pick up new bundle names |
| `config.json` | `no-store` | the backend address must be read fresh |

### 14.4 Changing the backend address
```mermaid
flowchart TD
  A["Backend IP changed"] --> B["edit config.json apiUrl"]
  B --> C{"hosting?"}
  C -- "local dev" --> D["edit frontend/public/config.json, refresh"]
  C -- "S3" --> E["aws s3 cp config.json to the bucket with no-store"]
  D --> F["browser refresh: config re-fetched, no rebuild, no restart"]
  E --> F
  F --> G["ask the backend owner to add the new FRONTEND origin to ALLOWED_ORIGINS if the frontend address changed"]
```
Two different addresses are involved, and people mix them up:
- **`apiUrl`** = where the *backend* lives. It lives in the frontend's `config.json`.
- **`ALLOWED_ORIGINS`** = which *frontend* addresses the backend accepts. It lives in the backend's settings.

| Frontend origin (where the page is served) | Must be in the backend's `ALLOWED_ORIGINS` |
|---|---|
| `http://localhost:5173` | yes (already) |
| `http://172.20.14.80:5173` (LAN preview) | **to be added** (currently 400) |
| `http://executive-meeting-booking-frontend-053578820578.s3-website.ap-south-1.amazonaws.com` | **to be added** (currently 400) |

### 14.5 CORS handshake in detail
```mermaid
sequenceDiagram
  participant P as Page at origin O
  participant BR as Browser
  participant BE as Backend
  P->>BR: fetch(apiUrl/executives/search, Authorization header)
  BR->>BE: OPTIONS /executives/search<br/>Origin: O<br/>Access-Control-Request-Method: POST<br/>Access-Control-Request-Headers: authorization,content-type
  alt O is in ALLOWED_ORIGINS
    BE-->>BR: 200 + access-control-allow-origin: O + allow-headers + allow-methods
    BR->>BE: the real POST
    BE-->>BR: response
    BR-->>P: response readable by JavaScript
  else O not allowed
    BE-->>BR: 400 without allow-origin
    BR-->>P: fetch rejects (TypeError) => ApiError network_error
  end
```

---

## 15. Line-by-line code walkthrough

### 15.1 `index.html`
```html
<div id="root"></div>                                  <!-- React mounts the whole app here -->
<script type="module" src="/src/main.jsx"></script>    <!-- Vite bundles this and everything it imports -->
```

### 15.2 `auth.js`
| Lines | Code idea |
|---|---|
| imports | `Amplify` (setup) plus `fetchAuthSession, getCurrentUser, signIn, signOut, signUp, confirmSignUp` |
| `cfg = {apiUrl, userPoolId, userPoolClientId}` | initial values from `import.meta.env.VITE_*`; `\|\| undefined` converts `''` to "unset" |
| `devMode` | `!!(VITE_BOOKING_DEV_EMAIL ?? '').trim()`: true only if non-blank |
| `let authed = false` | module-level flag (not React state) |
| `isAuthed()`, `cognitoMode()` | read the flag / `!!cfg.userPoolId` |
| `loadRuntimeConfig()` | `fetch('/config.json', {cache:'no-store'})`; ignore if not ok or not JSON; for each of the 3 keys copy a non-empty trimmed string into `cfg`; swallow any exception |
| `initAuth()` | (1) await `loadRuntimeConfig()`; (2) devMode: `authed=true`, return; (3) Cognito: `Amplify.configure`, then `getCurrentUser()` in try/catch to set `authed`; (4) else `authed=false` |
| `authToken()` | null when not Cognito; otherwise `(await fetchAuthSession()).tokens?.idToken?.toString() ?? null` |
| `login()` | `signIn`; if `!isSignedIn` throw; else `authed = true` |
| `register()` | `signUp` with `userAttributes: {email, name}` |
| `confirm()` | `confirmSignUp({username, confirmationCode})` |
| `logout()` | `signOut()` if Cognito; `authed=false` |

### 15.3 `api.js`
| Piece | Explanation |
|---|---|
| `import { authToken, cfg, cognitoMode, logout } from './auth'` | the only dependency; `cfg` is a live object so changes after load are seen |
| `apiUrl()` | `(cfg.apiUrl ?? 'http://localhost:8000').replace(/\/$/, '')`: a **function**, evaluated per call, trailing `/` removed |
| `DEV_EMAIL` | trimmed env var; when set, `x-dev-email` is sent instead of a token |
| `class ApiError` | `status`, `code`, `detail`; `message = detail \|\| code` |
| `sessionLost(reason)` | `logout()`, store reason, redirect unless already on `/login` |
| `api()` | the algorithm in section 7.2 |
| `errorText()` | section 7.4 |
| `searchExecutives`, `getDates`, `getSlots`, `createBooking`, `myBookings`, `getMe` | one-liners that build the path (`encodeURIComponent(id)`), pass body/timeouts, and return the JSON |
| `tz` | the user's IANA zone |

Note the `getDates(id, duration)` URL: `/executives/{id}/dates?duration=${duration}&days=30`. API allows `days` 1 to 60; the UI asks for 30.

### 15.4 `main.jsx`
| Piece | What it does |
|---|---|
| `qc = new QueryClient({defaultOptions:{queries:{refetchOnWindowFocus:false, retry:false}}})` | one shared cache with quiet defaults |
| `Login()` | form + the 3-mode state machine of 6.2; initial `err` is read from `sessionStorage.authError` and removed |
| `useMe()` | `useQuery(['me'], getMe, enabled: isAuthed())` |
| `Shell({children})` | guard + nav (My bookings, Book a meeting, user name/email, Sign out) |
| `fmt(iso)` | `DateTime.fromISO(iso).setZone(tz).toFormat('ccc d LLL, h:mm a')` |
| `Dashboard()` | `useQuery(['bookings'], myBookings)` and the list/empty/loading/error rendering |
| bottom: `initAuth().then(() => createRoot(...).render(...))` | provider chain `QueryClientProvider > BrowserRouter > Routes` with routes `/login`, `/`, `/book`, and `*` redirect |

### 15.5 `Book.jsx`
Already described state by state in 8.2 and action by action in 8.3 to 8.6. Extra reading notes:
- `STEPS = [['topic','Topic'],...]` drives the progress bar; the current step gets class `on`.
- `choose`, `chooseDate`, `confirm`, `find` all go through `run`, so loading and error handling are uniform.
- `Promise.all([getSlots(...), getDates(...)])` in `reloadSlots` fetches both in parallel.
- `key={s.startUtc}` gives React a stable identity per slot button.
- The Book button is `disabled={!pick || busy}`; the Find button `disabled={busy || topic.trim().length < 2}`.

---

## 16. API reference with real examples

All requests carry `Authorization: Bearer <ID token>` except `/health`. Base URL = `apiUrl`.

| Method + path | Body / query | Success | Used by |
|---|---|---|---|
| `GET /health` | none, no auth | `{"status":"ok","aws":"ok","ollama":{"chat":true,"fallbackChat":true,"embed":true}}` | manual checks |
| `GET /me` | | `{"sub":"...","email":"normal.tester@example.com","name":"Test normal"}` | header name |
| `GET /executives` | | all active executives except the caller | not used by the UI |
| `POST /executives/search` | `{"topic":"2-500 chars"}` | `{matched, message, method, executives[]}` | Screen 1 |
| `GET /executives/{id}/dates` | `?duration=15..120&days=1..60` | `{executiveId,timezone,durationMinutes,dates[]}` | Screen 2 to 3 |
| `GET /executives/{id}/slots` | `?date=YYYY-MM-DD&duration=` | `{...,slots:[{startUtc,endUtc,startLocal,endLocal}]}` | Screen 3 to 4 |
| `POST /bookings` | `{executiveId,start,durationMinutes,topic,notes?}` | `201` booking object | Screen 4 |
| `GET /bookings/me` | | array of booking objects, oldest first | My bookings |

Example error bodies seen in testing:
```json
{"error":"unauthorized","detail":"Missing or invalid bearer token"}
{"error":"unauthorized","detail":"Send the Cognito ID token, not the access token"}
{"error":"slot_taken","detail":"That time is no longer free; pick another slot"}
```

---

## 17. Test accounts and how it was tested

| Account | Role | Notes |
|---|---|---|
| `normal.tester@example.com` | normal user | admin-created in the pool, `email_verified=true` |
| `cto.tester@example.com` | mapped to `exec-cto` | the backend owner mapped it, so the CTO is hidden from this user |

The passwords were never written to any file in the repo.

What was run:
- **API level (curl, real ID tokens):** auth failures, search (match and no-match), dates, slots, booking 201, duplicate 409,
  60-minute booking, my bookings, access-token rejection, CORS preflight.
- **Browser level (headless Microsoft Edge driven by Playwright, against `npm run dev`):** self-exclusion in the UI, the full
  click-through booking, the 60-minute toggle, double-book in two tabs, the login-page reason after cleared storage, and the
  runtime `apiUrl` switch (wrong port shows the unavailable message; restore + refresh works without restarting the server).
- **Not yet tested:** the live S3 site and the LAN address, because their origins are not yet in the backend's `ALLOWED_ORIGINS`.

---

## 18. Troubleshooting table

| Symptom | Most likely cause | How to confirm | Fix |
|---|---|---|---|
| Every action shows "Booking service unavailable" | backend not running / laptop asleep | open `<apiUrl>/health` in a browser | ask the owner to start it |
| Same, only on the S3 or LAN site | CORS: the site's origin isn't allowed | DevTools console: "blocked by CORS policy"; `curl -X OPTIONS` with that `Origin` returns 400 | owner adds the origin to `ALLOWED_ORIGINS` |
| Same, everything worked yesterday | backend IP changed | `ipconfig` on the backend machine | update `apiUrl` in `config.json`, refresh |
| Redirected to login with "Please sign in to continue." | no/expired Cognito session | `localStorage` empty | sign in again |
| Login page shows "Send the Cognito ID token, not the access token" | something sent the access token | the Authorization header's JWT has `token_use: access` | make sure code uses `idToken` (it does) |
| 503 `aws_session_expired` | owner's AWS login expired | response body | owner runs `aws login` |
| "Cognito is not configured" on the login page | `config.json` missing/empty and no `VITE_COGNITO_*` | open `/config.json` in the browser | restore the file |
| Search takes forever then fails | LLM slow or Ollama down | `/health` shows `ollama` flags | owner restarts Ollama; timeout is 60 s |
| No dates offered | executive busy/holiday window, or calendar not accessible | owner checks Google calendar sharing | owner fixes calendar access |
| After deploy, the old page still shows | CDN/browser cache of `index.html` | hard refresh | upload with `no-cache` (documented in README) |

---

## 19. Known limits and quirks

- **Backend is a laptop.** Reachable only on the same network, only while running. Plain HTTP only.
- **No cancel/reschedule, no emailed invite to the user.** Their email is in the Google event description only.
- **Anyone who signs up in the pool can book.** There's no allow-list.
- **Search takes 5-10 seconds** (local LLM).
- **`authed` is a plain variable, not React state.** Changing it does not re-render. It works because every change is followed by a navigation
  (`nav('/')` after login, `nav('/login')` after logout, `location.href` in `sessionLost`). Any future code that changes it without navigating
  needs to move it into state.
- **`Shell` is reused between `/` and `/book`.** React keeps the same instance, so moving between those pages doesn't re-run `useMe`.
  That's why opening `/book` after clearing storage doesn't redirect until the next API call.
- **`confirm` is a shadowed name.** In `main.jsx` it is Cognito's confirm function; in `Book.jsx` it is the booking action. Both hide `window.confirm`.
- **Dev mode is obsolete.** `VITE_BOOKING_DEV_EMAIL` only works if the backend owner re-enables dev auth.
- **`style.css` has leftover rules** from the old app (`chips`, `bar`, etc.). They are harmless.
- **Duration 30 or 60 only** in the UI; the API allows 15 to 120.
- **Backend internals are described from its documentation**, not from its source.
