# INTEGRATION.md — connect your frontend + Cognito to the new booking backend

**Who this is for:** Claude Code (or any coding agent) working in the teammate's full-stack repo.
**How to use it:** put this file and `API.md` in the root of your repo, then tell Claude:

> Read INTEGRATION.md and API.md and follow INTEGRATION.md.

---

## 1. Context (read first)

- The teammate built a full-stack meeting-booking app (frontend + their own backend + a Cognito
  user pool).
- A separate, finished backend now replaces **their backend**. It is a FastAPI service owned by the
  backend owner, and it already handles:
  - semantic topic → executive matching with a local LLM;
  - executives stored in DynamoDB;
  - free dates and times from each executive's Google Calendar;
  - bookings, which create the event on the executive's Google Calendar;
  - hiding the logged-in user from the executive list.
- **The goal:** keep the teammate's **frontend** and **Cognito user pool**, and point the frontend at
  the new backend so login → search → pick executive → pick date → pick time → book works end to end.
- `API.md` is the contract for the new backend. It is the source of truth for every URL, request,
  response and error code. Do not guess shapes; read it. Part 2 of API.md also lists the UI
  behaviour the backend expects.

## 2. Rules

1. **Keep the Cognito user pool exactly as it is.** Do not create, delete or reconfigure the pool,
   app client, domain or users unless the human explicitly asks. Only read its settings.
2. **Keep the frontend's look and existing login flow.** Change only what is needed to talk to the
   new backend.
3. **Do not delete the old backend code.** Disconnect the frontend from it. Work on a new git branch
   (e.g. `integrate-new-backend`) so everything can be reverted. Tell the human which old backend
   pieces are no longer used; they decide whether to delete them later.
4. **Never put secrets in code or in the response file:** no app-client secret, passwords, AWS keys
   or tokens. The User Pool ID and App Client ID are not secrets and are needed in the response.
5. **Do not change the backend contract on your side.** If the frontend needs something API.md does
   not offer, list it in the response file (section 7) instead of faking it in the frontend.
6. Ask the human before any step that touches AWS, deploys anything, or deletes files.

## 3. Step 1 — Understand the existing app (no changes yet)

Find and note (you will report these in the response file):
- Framework and build tool (React/Vite, Next.js, Angular, …) and the dev URL/port.
- How login works: Amplify (`aws-amplify`), `amazon-cognito-identity-js`, `oidc-client`/Hosted UI,
  or something else. Where tokens are stored and refreshed.
- The Cognito **User Pool ID**, **App Client ID** and **region** the frontend is configured with
  (usually in env files or the Amplify config).
- Whether the app client has a **client secret**. A browser app should use a client **without** a
  secret; just report yes/no, never the value.
- Every place the frontend calls the old backend (fetch/axios calls, API service files, base URL env
  vars).
- The screens/components for: topic entry, executive list, date choice, time choice, booking
  confirmation, "my bookings" (if any).
- Any feature in the old app that the new backend does **not** support (e.g. cancelling a booking,
  editing executives, admin pages). See API.md for what exists.

## 4. Step 2 — Wire the frontend to the new backend

### 4.1 One API client module
Create (or rewrite) a single module, e.g. `src/api/bookingApi.(ts|js)`, that every screen uses:
- **Base URL from an env var**, e.g. `VITE_BOOKING_API_URL` / `NEXT_PUBLIC_BOOKING_API_URL`.
  Default for local dev: `http://localhost:8000`. The backend owner will tell you the real address.
- **Auth header on every call except `/health`:**
  `Authorization: Bearer <Cognito ID token>`.
  - Use the **ID token**, not the access token. The access token has no email and is rejected (401).
  - Amplify v6: `(await fetchAuthSession()).tokens?.idToken?.toString()`.
  - Amplify v5: `(await Auth.currentSession()).getIdToken().getJwtToken()`.
  - `amazon-cognito-identity-js`: `session.getIdToken().getJwtToken()`.
  - Get the token fresh before each call (the library refreshes it), never cache it yourself.
- **Dev-mode switch:** env var `…_DEV_EMAIL`. When it is set, send `X-Dev-Email: <value>` and **no**
  Authorization header. This lets the UI be tested before the backend owner turns on Cognito
  verification. When it is empty, use the real ID token. Make sure it is empty in any shared build.
- **Errors:** every error body is `{"error": "<code>", "detail": "<text>"}`. Throw a typed error
  carrying `status`, `error` and `detail`, so screens can branch on the code.
- Timeouts: 60 s for `POST /executives/search` (the local LLM takes 5–10 s); 20 s for the rest.

### 4.2 Screens (follow API.md "Flow" and Part 2)
1. **Topic search** → `POST /executives/search {topic}` (2–500 chars).
   - Show a spinner while it runs.
   - `matched: true` → list executives, each with `title`, `bio` and the `reason` ("Why this executive").
   - `matched: false` → show the backend's `message` text above the list it returns (all executives).
   - Use `matched`, not `method`, to decide.
   - Remember the topic; it is sent again when booking.
2. **Executive chosen** → `GET /executives/{id}/dates?duration=30` → show only those dates.
3. **Date chosen** → `GET /executives/{id}/slots?date=YYYY-MM-DD&duration=30` → show only those times.
   Display `startLocal` (executive's time) or convert `startUtc` to the user's timezone, and label it.
4. **Book** → `POST /bookings {executiveId, start: <slot.startUtc exactly as received>,
   durationMinutes, topic, notes?}` → 201 → confirmation screen with executive, time and topic.
   Wording: "Booked on <executive name>'s calendar". Do **not** say an invite was emailed (it isn't).
5. **My bookings** (if the app had such a page) → `GET /bookings/me`.
6. Remove any frontend logic that duplicates the backend: no client-side topic matching, no
   client-side filtering of the current user out of the list, no client-side slot calculation. The
   backend does all of these.

### 4.3 Error handling
| Status / `error` | UI behaviour |
|---|---|
| 401 | session problem → sign the user out / back to login |
| 403 `cannot_book_self` | "You can't book a meeting with yourself" |
| 404 `executive_not_found` | back to the search, refresh the list |
| 409 `slot_taken` | "That time was just taken" → reload the slots for that date |
| 422 | show `detail` next to the form |
| 502 / 503 / 500 | "Booking service unavailable, try again shortly"; log `error` + `detail` to the console |

### 4.4 Executives data
The new backend's DynamoDB table is the **only** source of executives. If the old app had its own
list of executives (DB table, JSON, hard-coded), stop using it in the frontend, and put that data
in the response file (section 7, item 5) so the backend owner can load it into their table.

## 5. Step 3 — Check it works

1. Build and lint the frontend with the project's own commands; fix anything you broke.
2. If the project has tests, update the ones that mocked the old backend so they mock the new
   API.md shapes instead; run them.
3. If the backend owner has given you a reachable address and the backend is up
   (`GET <base>/health` returns `{"status":"ok", …}`), test against it with the dev-mode switch:
   - `X-Dev-Email: tester@example.com` → search "stop phishing emails reaching staff" → the CTO
     (Priya Raman) appears with a reason.
   - Search "underwater basket weaving" → the no-match message and all 3 executives.
   - `X-Dev-Email: priya.raman@demo-exec.example` → the CTO never appears.
   - Pick an executive → dates → times → book a slot → confirmation. Try booking the same slot again
     → the 409 message.
   If the backend is not reachable, say so in the response; don't invent results.
4. Do **not** test the real Cognito path against the backend yet; that needs the IDs from your
   response to be configured on the backend first.

## 6. Cognito facts the backend relies on (check, don't change)

Report each as yes/no/unknown in the response:
- Users sign in with an **email** attribute, and the ID token contains the `email` claim.
- Users' emails are **verified** (`email_verified = true`); unverified users get 401.
- The frontend's app client ID is the one whose ID tokens will be sent (the backend checks the
  token's audience equals this client ID).
- The region of the pool (the backend assumes `ap-south-1` unless told otherwise).

**Self-exclusion needs matching emails:** the backend hides an executive when the logged-in user's
email equals that executive's email in the Executives table. The demo executives use
`@demo-exec.example` emails, which can't receive Cognito verification mails. So, for testing with
real logins, list in the response the Cognito test users (email + which executive each should act
as, e.g. CTO/CFO/CHRO). The backend owner will put those emails on the executive records.
Do not create Cognito users yourself unless the human asks.

## 7. Step 4 — Write the response file

Create `INTEGRATION_RESPONSE.md` in the repo root with exactly these sections, and tell the human to
send it to the backend owner. No secrets in it.

```markdown
# Integration response

## 1. Cognito (needed to switch the backend from dev auth to real tokens)
- User Pool ID:
- App Client ID (used by the frontend):
- Region:
- App client has a client secret: yes / no
- Login method / library (e.g. Amplify v6 Hosted UI):
- ID token contains `email`: yes / no / unknown
- Users' emails verified: yes / no / unknown

## 2. Frontend
- Framework / build tool:
- Dev URL(s) (exact origin, e.g. http://localhost:5173) — for the backend's CORS list:
- Runs on the same machine as the backend, or a different one:
- Env vars added (names only) and what they do:
- Branch name with the changes:

## 3. Test users for self-exclusion
| Cognito email | Should act as (CTO / CFO / CHRO / normal user) |
|---|---|

## 4. What was changed
- Files added/changed (short list, one line each):
- Old backend pieces no longer used by the frontend (not deleted):

## 5. Executives data from the old app (if any)
For each: name, title, email, short bio, topics, timezone, working hours.
(Or: "none, the old app had no executive data".)

## 6. Test results
- Build / lint / tests:
- Against the live backend (each check from INTEGRATION.md step 3: pass / fail / not run, with why):

## 7. Gaps and requests for the backend
- Features of the old app the new backend lacks (e.g. cancel booking):
- Contract questions or problems (endpoint, what you sent, what came back, what you expected):
```

## 8. What happens next (for the humans)

1. The teammate sends `INTEGRATION_RESPONSE.md` to the backend owner.
2. The backend owner sets the Cognito IDs and the frontend origin on the backend, turns dev auth
   off, maps the test users to executives, and shares the backend's address.
3. The teammate clears the `…_DEV_EMAIL` variable, logs in with real Cognito users, and repeats the
   step 3 checks. Done.
