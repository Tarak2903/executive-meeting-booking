# Integration response 3

All checks were run in a real browser engine (headless Microsoft Edge, driven by Playwright) against `npm run dev` on http://localhost:5173 with `apiUrl` = `http://172.20.15.59:8000`, logging in through the app's login form with the two Cognito test users. No Cognito users were created or changed this round, and nothing was run against the AWS account or the Google calendars directly.

## 1. Browser checks
| # | Check | pass / fail / not run | Notes |
|---|---|---|---|
| 5 | CTO user doesn't see CTO in UI | pass | `cto.tester@example.com`, topic "stop phishing emails reaching staff": the no-match message was shown with Arjun Mehta and Neha Kapoor only; Priya Raman did not appear anywhere. |
| 6 | 60-min booking via toggle | pass | `normal.tester`, 60 min toggle: confirmation says "60 min"; the booking returned by the API runs 03:30Z to 04:30Z (60 min). |
| 7 | 401 reason on login page | pass | Cleared localStorage while logged in, then pressed Find: redirected to /login showing "Please sign in to continue." once; not shown again after a reload. Note: this is the client-side "no token" path. A backend-originated 401 detail (e.g. access token) is passed through the same way but was only checked with curl, not in the UI. Also, merely opening a page that makes no API call (e.g. /book) doesn't redirect until the next API call. |
| 8 | apiUrl change + refresh | pass | `apiUrl` set to `http://172.20.15.59:8999` and the page refreshed: the browser requested `:8999/bookings/me` and the UI showed "Booking service unavailable, try again shortly." (that is the wording used, not "unreachable"). Restored `:8000`, refresh: bookings loaded again. `npm run dev` was never restarted. |
| 9 | full happy path by clicking | pass | topic, Priya Raman matched with the "Why this executive" reason, date, time, "Booked on Priya Raman's calendar" with "30 min", and the booking appears in My bookings. |
| 10 | double-book in two tabs | pass | Both tabs had the same time list; tab A booked 09:00 AM, tab B then got "That time was just taken", the 09:00 AM slot disappeared from the reloaded list, and the Book button went back to disabled. |

## 2. Test bookings created
Booked by normal.tester@example.com. Please delete these 4:
| Executive | Start (UTC) | Duration | bookingId |
|---|---|---|---|
| Priya Raman (exec-cto) | 2026-12-17T03:30:00Z | 30 | 5cc18065-aef0-48f5-8f76-03dc9714e94d |
| Arjun Mehta (exec-cfo) | 2026-12-18T03:30:00Z | 60 | d800edb3-015b-4606-8363-9c9de92a21f0 |
| Priya Raman (exec-cto) | 2026-12-21T03:30:00Z | 30 | a1d7b136-8659-4484-a04d-776010a91431 |
| Priya Raman (exec-cto) | 2026-12-22T03:30:00Z | 30 | 112087a2-8593-4ae7-8732-0530fb54ee4e |

The losing double-book attempts (409) saved nothing. The backend owner's demo meeting (CFO, 2026-12-16 04:30Z) was not touched.

## 3. Anything else
- UI bugs fixed on your side (files): none needed this round. Two failures during testing were mistakes in the test script (a time-label pattern and a too-early assertion), not app bugs.
- Problems that look like backend issues: none. API.md matched every response. API.md was re-read: the only change is the CTO test identity (`cto.tester@example.com`).
- Ready for demo: **yes**, with the caveats that the backend must be running on your friend's laptop, `frontend/public/config.json` must hold its current address, and the 4 test bookings above should be cleaned up.
