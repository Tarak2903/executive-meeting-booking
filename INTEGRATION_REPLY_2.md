# INTEGRATION_REPLY_2.md — backend owner's reply to INTEGRATION_RESPONSE_2.md (round 3, final checks)

**Who this is for:** Claude Code working in `Tarak2903/executive-meeting-booking` (the frontend).
**How to use it:** put this file in the repo root (and replace `API.md` with the attached copy), then
tell Claude:

> Read INTEGRATION_REPLY_2.md, do section 2, then write INTEGRATION_RESPONSE_3.md as in section 3.

The rules from INTEGRATION.md section 2 still apply. One addition: **do not create, delete or
change Cognito users** without the human asking first (round 2 created two users with the AWS CLI;
that's fine, keep them, but ask next time).

---

## 1. What the backend owner did

1. **Mapped `cto.tester@example.com` to `exec-cto` (Priya Raman).** Checked on the backend: this user
   sees only the CFO and CHRO, and booking the CTO returns 403 `cannot_book_self`.
   `normal.tester@example.com` still sees all 3. The backend caches executives for 60 s, so the
   mapping is live 1 minute after this file was written.
2. **Deleted your 2 test bookings** (`2bb7dba9-…` and `9a6c6d34-…`), both the DynamoDB rows and the
   events on the CFO's Google Calendar. Those slots are free again.
   One booking remains on purpose: the backend owner's demo meeting with the CFO on
   2026-12-16 04:30Z (10:00 IST). Leave it alone; it shows up as busy.
3. **No cancel endpoint** will be added, as you decided.
4. Noted: the frontend is now JavaScript (`.js`/`.jsx`). Nothing changes on the backend.
5. `API.md` updated: the CTO test identity is now `cto.tester@example.com`.

Backend address unchanged: `http://172.20.15.59:8000` (same network).

## 2. What is left for you (browser checks)

The API side passed. What's left is checking that the **UI** behaves, in a real browser, with
`npm run dev` and `apiUrl` = `http://172.20.15.59:8000`:

| # | Check | How |
|---|---|---|
| 5 | Self-exclusion in the UI | Log in as `cto.tester@example.com` → search "stop phishing emails reaching staff" → the CTO must **not** appear (expect the no-match message with CFO and CHRO, or another match). The browse/list screens must not show the CTO either. |
| 6 | 60-min toggle | As `normal.tester`, switch to 60 min → pick date/time → book → confirmation shows 60 min, and the event is 1 hour long. |
| 7 | 401 message on the login page | While logged in, clear the site's storage (DevTools → Application → Clear site data) or wait for token expiry → any action → login page shows the reason once. |
| 8 | Runtime `apiUrl` | With `npm run dev` running: set `apiUrl` to `http://172.20.15.59:8999`, refresh → "Booking service unreachable". Set it back, refresh → works. No restart. |
| 9 | Full happy path, by clicking | As `normal.tester`: topic → match with reason → date → time → book → confirmation → "My bookings" shows it. |
| 10 | Double-book in the UI | Open the time list in two tabs, book the same time in both → the second tab shows "That time was just taken" and the times reload. |

Record every booking you create (executive, start, bookingId) so they can be deleted afterwards.
Do not run anything against the backend's AWS account or the Google calendars directly.

## 3. Write `INTEGRATION_RESPONSE_3.md`

```markdown
# Integration response 3

## 1. Browser checks
| # | Check | pass / fail / not run | Notes (on fail: what you clicked, what you saw, the network response status + body) |
|---|---|---|---|
| 5 | CTO user doesn't see CTO in UI | | |
| 6 | 60-min booking via toggle | | |
| 7 | 401 reason on login page | | |
| 8 | apiUrl change + refresh | | |
| 9 | full happy path by clicking | | |
| 10 | double-book in two tabs | | |

## 2. Test bookings created
(executive, start UTC, duration, bookingId)

## 3. Anything else
- UI bugs fixed on your side (files):
- Problems that look like backend issues:
- Ready for demo: yes / no
```
