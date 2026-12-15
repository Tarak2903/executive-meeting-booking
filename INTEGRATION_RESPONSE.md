# Integration response

## 1. Cognito (needed to switch the backend from dev auth to real tokens)
- User Pool ID: ap-south-1_iESwXx4wa
- App Client ID (used by the frontend): 8g41dk091u9r1b4sak1nritur
- Region: ap-south-1
- App client has a client secret: no
- Login method / library: Amplify v6 (`aws-amplify/auth`), in-app email + password form (SRP), not Hosted UI
- ID token contains `email`: yes (pool uses email as username)
- Users' emails verified: yes (pool auto-verifies email; seeded users have `email_verified=true`)

## 2. Frontend
- Framework / build tool: React 19 + Vite 8 + TypeScript, react-router, TanStack Query
- Dev URL(s): http://localhost:5173
- Runs on the same machine as the backend, or a different one: TBD (same machine assumed; the backend address is `VITE_BOOKING_API_URL`)
- Env vars added (names only):
  - `VITE_BOOKING_API_URL`: backend base URL (default http://localhost:8000)
  - `VITE_BOOKING_DEV_EMAIL`: when set, sends `X-Dev-Email` and no token; must be empty in shared builds
  - `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_CLIENT_ID`: Cognito ids for local dev (deployed build still reads /config.json)
- Branch name with the changes: none. The folder is not a git repo, so no branch was possible. The pre-change `frontend/src` is copied to `frontend-src-backup-pre-integration/`.

## 3. Test users for self-exclusion
| Cognito email | Should act as (CTO / CFO / CHRO / normal user) |
|---|---|
| (none needed: users sign up themselves; executives are already in DynamoDB) | |

## 4. What was changed
- `frontend/src/api.ts`: rewritten. Single API client (base URL env, ID-token or X-Dev-Email, typed `ApiError`, 60 s search / 20 s other timeouts, typed helpers for every endpoint, `errorText()` mapping per INTEGRATION 4.3).
- `frontend/src/Book.tsx`: rewritten. Topic → executives (with `reason` / no-match `message`) → date → time → book. 409 reloads slots; success says "Booked on <name>'s calendar".
- `frontend/src/main.tsx`: dashboard now lists `GET /bookings/me`; `/me` for the header name; removed dev-user login, notifications, admin route.
- `frontend/src/auth.ts`: removed local dev-token login; added env fallback for Cognito ids and the dev-email mode. Amplify login flow unchanged.
- `frontend/src/vite-env.d.ts`, `vite.config.ts` (removed `/api` proxy), `.env.example`: env typings and example.
- `frontend/src/WeekCalendar.tsx`: only the removed `Meeting` import replaced by a local type.
- Old backend, infra and unused components were later deleted from the repo (the AWS resources themselves were not touched).

## 5. Executives data from the old app (if any)
Old app executives were Cognito users with profiles in `MeetingsApp` (Operations Head, Engineering Head, Business Head; emails in infra/provision.mjs). Titles, topics and hours would need to be supplied by the human if they should be loaded into the new Executives table. Otherwise: use the 3 demo executives.

## 6. Test results
- Build / lint / tests: `npm run build` (tsc + vite) passes. The frontend has no lint script or tests.
- Against the live backend: not run. `http://localhost:8000/health` was not reachable, so none of the INTEGRATION step 3 checks (search, no-match, self-exclusion, dates/times/book, 409) have been performed.

## 7. Gaps and requests for the backend
- Old-app features the new backend lacks: cancel booking, accept/decline workflow, guest invites, notifications, admin editing of executives, calendar view of the user's own week, 60-min duration is supported by the API but untested.
- Contract questions: none yet (no live calls made).
