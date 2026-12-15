# Executive Meeting Booking — API contract (v0.2)

Base URL (local PoC): `http://<backend-host>:8000`. The frontend reads it at runtime from `apiUrl` in
`/config.json`, so when the backend's address changes you only edit that file and refresh.
Interactive docs: `/docs`.
Machine-readable spec: `/openapi.json`. JSON in, JSON out.

This file is the contract between the frontend and the backend. If something you need is missing or
behaves differently from what is written here, tell me (the backend owner) before you work around it.
I will update this file first, then the code.

---

## Part 1 — How the backend works

### The big picture
```
Frontend ──HTTP + Cognito ID token──► FastAPI backend (runs on my laptop, port 8000)
                                         ├── AWS DynamoDB (ap-south-1)
                                         │     • MeetingBooking-Executives  (who can be booked)
                                         │     • MeetingBooking-Bookings    (every booking made)
                                         ├── Ollama, local LLM (topic → executives matching)
                                         └── Google Calendar API (free/busy + creating events)
```

### Step by step, what happens behind each screen
1. **Who is calling.** Every request (except `/health`) carries the Cognito ID token. The backend
   verifies its signature against Cognito and reads the user's `email` from it. It never trusts an
   email sent in the body or URL.
2. **The user never sees themselves.** If the user's email belongs to an executive, that executive is
   removed from every list and search, and the backend refuses with 403 `cannot_book_self` if
   someone tries to book them anyway.
3. **Topic search is semantic, not keyword.** The topic doesn't have to contain the executives' topic
   words. "Stop phishing emails reaching staff" finds the CTO even though the CTO's tags say
   "cybersecurity".
   - The backend first narrows the list with text embeddings (a numeric "meaning" of the topic
     compared with each executive's profile).
   - Then the local LLM judges who really fits and writes a one-line `reason` for each match.
     Show the reason in the UI ("Why this executive").
   - If nobody fits, you get `matched:false`, the fixed `message`
     ("No Executives for the specified topic but here is a list of all") and **all** executives.
   - Search takes about **5–10 seconds** (local LLM). Show a spinner; use a 60 s timeout.
4. **Free dates, then free times.** These come live from the executive's Google Calendar, inside the
   executive's working hours (09:00–18:00, executive's timezone), weekdays only, at least 60 minutes
   from now, up to 60 days ahead. Existing bookings are also subtracted.
5. **Booking.** On `POST /bookings` the backend:
   1. re-checks that the slot is still free (another user may have taken it while your page was open);
   2. saves the booking in DynamoDB, which blocks two people from booking the same slot;
   3. creates the event on the executive's Google Calendar;
   4. if Google fails, undoes the booking, so nothing half-saved is left behind.
   The meeting then shows on the executive's Google Calendar.

### Things to know about this PoC
- It runs on my laptop, so it is only up when I have started it. Ask me before a demo or a long
  testing session.
- There are 3 demo executives (CTO, CFO, CHRO) with demo Google calendars. Their data is mock data.
- The user is **not** sent a Google invite (that needs Google Workspace admin setup). Their email is
  written in the event description instead. The confirmation screen should say "Booked on
  <executive>'s calendar", not "Invite sent".
- The user can't cancel a booking yet (no DELETE endpoint). Tell me if the UI needs it.
- If you get 503 `aws_session_expired`, my AWS login has expired. Ping me; it's a 1-minute fix.

### Testing without Cognito (backend-owner local testing only)
**Status: real Cognito login is ON** (pool `ap-south-1_iESwXx4wa`, client `8g41dk091u9r1b4sak1nritur`)
and `DEV_AUTH` is **off**, so the header below is rejected. It only works if the backend owner
turns `DEV_AUTH=true` back on for local testing. When it is on, instead of the Authorization
header, send:
```
X-Dev-Email: anyone@example.com
```
Useful test identities:
| Send `X-Dev-Email` | What you should see |
|---|---|
| `tester@example.com` | a normal user: all 3 executives |
| `cto.tester@example.com` | logged in as the CTO (also a real Cognito test user): the CTO is never listed |
| `arjun.mehta@demo-exec.example` | logged in as the CFO: the CFO is never listed |

Once Cognito is on, the `X-Dev-Email` header stops working and only real ID tokens are accepted.
Build the header logic so switching is one config flag on your side.

---

## Part 2 — What I need from you

### Needed now (blocks the real login)
1. **Cognito User Pool ID** (looks like `ap-south-1_AbC123xyz`).
2. **Cognito App Client ID** used by the frontend.
3. **Cognito region**, if it isn't `ap-south-1`.
4. **Confirm the frontend sends the ID token** (`idToken`), not the access token, in
   `Authorization: Bearer <id_token>`. The access token has no email, so the backend rejects it.
5. **Confirm users' emails are verified** in the pool (`email_verified = true`). Unverified users
   get 401.
6. **Your frontend URL(s)**, for example `http://localhost:5173` or `http://192.168.x.x:3000`.
   The backend only accepts requests from origins on its list (CORS). Defaults are
   `http://localhost:3000` and `http://localhost:5173`.
7. **Will you run the frontend on your own machine?** If so, tell me, and I'll start the backend so it
   is reachable over the network and send you my machine's address.

### Needed for testing self-exclusion with real logins
8. **Executives' Cognito emails must equal the emails in the Executives table.** For the demo,
   either create Cognito users with the demo executive emails above, or send me the emails of
   test users you want to act as executives and I'll put them in the table.

### How the UI should behave (please follow)
9. **Search screen:** a topic box (2–500 characters), a spinner during the 5–10 s search. When
   `matched` is false, show the `message` above the list. Show `reason` under each matched
   executive. Use `matched`, not `method`, to decide what to show.
10. **Date and time pickers:** show only the dates from `/dates`, then only the times from `/slots`.
    Display `startLocal` (executive's time) or convert `startUtc` to the user's timezone, and label
    which one you're showing.
11. **Booking:** send the chosen slot's `startUtc` exactly as received, plus the topic from the search
    screen. On **409** show "That time was just taken" and reload the slots. On **401** send the user
    back to log in.
12. **Errors:** every error is `{"error","detail"}`. Branch on `error` (the code), and show `detail`
    to the user only as a fallback message.
13. **"My bookings" page** (optional): `GET /bookings/me`.

### How we keep this contract working
- If you need a new field or endpoint, or a field named differently, ask me first. I update this
  file, then the code.
- If the backend returns something different from this file, it's a backend bug: send me the
  request and the response.
- New *optional* fields may appear in responses at any time; ignore fields you don't use.

---

## Part 3 — API reference

## Auth
Every route except `GET /health` needs the **Cognito ID token** (not the access token; the ID token
carries `email`, which is how the backend hides the user from the executive list):

```
Authorization: Bearer <id_token>
```
Local testing only (when the backend runs with `DEV_AUTH=true` and no Authorization header):
`X-Dev-Email: someone@example.com`.

## Errors
Always `{"error": "<code>", "detail": "<human text>"}`.

| Status | error | When |
|---|---|---|
| 401 | `unauthorized` | missing/invalid/expired token, an access token instead of the ID token, or `email_verified` not true |
| 403 | `cannot_book_self` | the user is that executive |
| 404 | `executive_not_found` | unknown or inactive executive id |
| 409 | `slot_taken` | slot became busy, or someone booked it first: refresh slots |
| 422 | `validation_error`, `slot_not_bookable`, `date_in_past`, `date_too_far`, `start_needs_timezone` | bad input |
| 502 | `calendar_error`, `calendar_not_accessible` | Google Calendar problem (booking is not saved) |
| 503 | `aws_session_expired`, `aws_error`, `auth_unavailable` | backend-side outage; retry later |
| 500 | `calendar_not_configured`, `auth_not_configured`, `internal_error` | backend misconfiguration or bug |

## Flow
1. `POST /executives/search` with the topic → show the list (with `reason`), or the `message` if `matched` is false.
2. User picks an executive → `GET /executives/{id}/dates` → show a date picker.
3. User picks a date → `GET /executives/{id}/slots?date=YYYY-MM-DD` → show times.
4. User picks a time → `POST /bookings` with that slot's `startUtc`. On 409, reload slots.

---

### GET /health
No auth. `{"status":"ok"|"degraded","aws":"ok","ollama":{"chat":true,"fallbackChat":true,"embed":true}}`

### GET /me
`{"sub":"...","email":"user@org.com","name":"..."|null}`

### GET /executives
All active executives **except the caller**, sorted by name. Array of `Executive`:
```json
{"id":"exec-cfo","name":"Arjun Mehta","title":"Chief Financial Officer","bio":"...",
 "topics":["budgeting","..."],"timezone":"Asia/Kolkata","relevance":null,"reason":null}
```

### POST /executives/search
Body: `{"topic": "string, 2–500 chars"}`. Matching is semantic (local LLM): the topic doesn't need to
use the executives' exact topic words. Can take a few seconds (show a spinner; allow ~60 s timeout).

Match:
```json
{"matched": true, "message": null, "method": "llm",
 "executives": [{"id":"exec-cto","name":"Priya Raman","title":"Chief Technology Officer","bio":"...",
   "topics":["..."],"timezone":"Asia/Kolkata","relevance":0.9,
   "reason":"Owns security engineering, so she can advise on phishing protection."}]}
```
No match (all executives except the caller, `relevance`/`reason` null):
```json
{"matched": false, "message": "No Executives for the specified topic but here is a list of all",
 "method": "none", "executives": [ ... ]}
```
`method` is informational only (which matching path ran): `llm` | `embedding` | `llm-only` | `none`.
Use `matched` to decide what to show, not `method`.

### GET /executives/{id}/dates?duration=30&days=14
Dates (executive's timezone) from today that still have at least one free slot. Weekdays only.
`duration` 15–120 (default 30), `days` 1–60 (default 14).
```json
{"executiveId":"exec-cfo","timezone":"Asia/Kolkata","durationMinutes":30,
 "dates":["2026-12-15","2026-12-16"]}
```

### GET /executives/{id}/slots?date=YYYY-MM-DD&duration=30
Free slots on that date within working hours (09:00–18:00 executive time), stepping by `duration`,
at least 60 min from now.
```json
{"executiveId":"exec-cfo","date":"2026-12-16","timezone":"Asia/Kolkata","durationMinutes":30,
 "slots":[{"startUtc":"2026-12-16T03:30:00Z","endUtc":"2026-12-16T04:00:00Z",
           "startLocal":"2026-12-16T09:00:00+05:30","endLocal":"2026-12-16T09:30:00+05:30"}]}
```
Display `startLocal` (or convert `startUtc` to the user's own timezone).

### POST /bookings  → 201
```json
{"executiveId":"exec-cfo","start":"2026-12-16T04:30:00Z","durationMinutes":30,
 "topic":"Q1 budget for security tooling","notes":"optional, ≤2000 chars"}
```
`start` must include a timezone (send the slot's `startUtc`), within the next 60 days. `durationMinutes` 15–120, default 30.
Topic and notes are trimmed; a topic must have at least 2 non-space characters.
The backend re-checks availability, then creates the event on the executive's Google Calendar.
```json
{"bookingId":"ff4922e8-...","executiveId":"exec-cfo","executiveName":"Arjun Mehta",
 "topic":"Q1 budget for security tooling","notes":"...","startUtc":"2026-12-16T04:30:00Z",
 "endUtc":"2026-12-16T05:00:00Z","htmlLink":"https://www.google.com/calendar/event?eid=...",
 "createdAt":"2026-12-14T13:35:17Z"}
```
`htmlLink` opens the event for people who can see that calendar.
The user is not added as a Google attendee in this PoC (their email is in the event description).

### GET /bookings/me
The caller's bookings, oldest first. Array of the booking object above.

## CORS
Allowed origins are an exact list in the backend's `ALLOWED_ORIGINS` (default
`http://localhost:3000,http://localhost:5173`). Tell the backend owner your dev URL.
