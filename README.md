# Executive Meeting Booking: frontend

React + Vite app (plain JavaScript/JSX). Users sign in with Amazon Cognito (self sign-up with email verification), describe a meeting topic, pick a matching executive, then a free date and time, and book it. All logic (matching, availability, booking) lives in the separate booking backend; see [API.md](API.md).

## Run
```
cd frontend
cp .env.example .env.local     # set VITE_BOOKING_API_URL to the backend address
npm install
npm run dev                    # http://localhost:5173
npm run build
```

## Config (`frontend/.env.local`)
| Variable | Purpose |
|---|---|
| `VITE_BOOKING_API_URL` | Fallback backend URL when `config.json` is missing (default `http://localhost:8000`) |
| `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_CLIENT_ID` | Cognito pool and app client (not secrets) |
| `VITE_BOOKING_DEV_EMAIL` | Dev only: sends `X-Dev-Email` instead of a token. Keep empty otherwise. |

The frontend sends the Cognito **ID token** as `Authorization: Bearer <token>`. Executives live in the backend's DynamoDB table; users are created through sign-up.

## Runtime config (`frontend/public/config.json`)
Copy `frontend/public/config.example.json` to `frontend/public/config.json` (git-ignored). It holds `apiUrl`, `userPoolId` and `userPoolClientId`, all public values, never secrets. It is read on every page load and wins over the `VITE_*` env vars.

**Backend address changed?** Edit `frontend/public/config.json` → `apiUrl`, then refresh the browser. No restart or rebuild needed.

## Hosting (S3 static website, ap-south-1)
Live at http://executive-meeting-booking-frontend-053578820578.s3-website.ap-south-1.amazonaws.com (plain HTTP, because the backend is HTTP; the backend must list this origin in `ALLOWED_ORIGINS`).

Redeploy after a change:
```
cd frontend && npm run build
aws s3 sync dist s3://executive-meeting-booking-frontend-053578820578 --region ap-south-1 --delete --exclude index.html --exclude config.json --cache-control "public,max-age=31536000,immutable"
aws s3 cp dist/index.html s3://executive-meeting-booking-frontend-053578820578/index.html --cache-control no-cache --content-type text/html
```
Backend address changed? Edit only `config.json` in the bucket (`aws s3 cp config.json s3://<bucket>/config.json --cache-control no-store --content-type application/json`); no rebuild needed.
