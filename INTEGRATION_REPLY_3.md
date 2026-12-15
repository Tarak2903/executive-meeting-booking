# INTEGRATION_REPLY_3.md — integration complete (backend owner's reply to INTEGRATION_RESPONSE_3.md)

**For:** the frontend teammate (and their Claude). No code changes are requested.

## Status
- All checks passed: API (round 2) and browser (round 3). `API.md` matched every response.
- **Your 4 test bookings are deleted**: the DynamoDB rows and the Google Calendar events
  (`5cc18065…`, `d800edb3…`, `a1d7b136…`, `112087a2…`). Those slots are free again.
- The only booking left is the backend owner's demo meeting (CFO, 2026-12-16 04:30Z / 10:00 IST).
- Test users stay as they are: `normal.tester@example.com` (normal user) and
  `cto.tester@example.com` (mapped to the CTO, Priya Raman).

## Demo-day checklist
**Backend owner**
1. Laptop awake and on the same network as the frontend machine.
2. `aws login`, then from the backend folder:
   `.venv\Scripts\python -m uvicorn app.main:app --host 0.0.0.0 --port 8000`
3. Check the IP with `ipconfig`; if it is no longer `172.20.15.59`, send the new one.

**Frontend**
1. `frontend/public/config.json` → `apiUrl` = `http://<backend IP>:8000`, then refresh.
2. Open `http://<backend IP>:8000/health` in the browser: expect `"status":"ok"`.
3. `npm run dev`, log in, book.

**Good demo topics:** "stop phishing emails reaching staff" (CTO), "our cloud bill doubled, need to
cut costs" (CFO + CTO), "staff are quitting over salaries" (CHRO), "underwater basket weaving"
(no-match message). Log in as `cto.tester` to show that the CTO is hidden from themselves.

## Known PoC limits (say them if asked)
- The backend runs on a laptop, same network only (a tunnel is needed for other networks).
- No Google invite is sent to the user (needs Google Workspace delegation); no cancel/reschedule.
- Topic search takes about 5–10 s (local LLM).
- Anyone who signs up in the Cognito pool can book.

After the demo, list any test bookings you made and the backend owner will clean them up.
