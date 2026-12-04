# STEALTH — Privacy-First, End-to-End Encrypted Messaging Web Application

STEALTH is a responsive Progressive Web App (PWA) and real-time encrypted messaging platform engineered to keep readable message contents off the backend server and out of persistent storage.

## Architecture Overview

- **Frontend (`src/`)**: React 19, TypeScript, Vite, Tailwind CSS v4, `qrcode.react`, `vite-plugin-pwa`.
- **Cryptography (`src/crypto/stealthCrypto.ts`)**: Audited Web Crypto API (`SubtleCrypto`) implementing:
  - Non-extractable `ECDSA P-256` ephemeral device identity keys signing `ECDH P-256` initial keys.
  - Pairwise Double Ratchet key evolution (`HKDF-SHA-256` root & chain key stepping) for forward secrecy and break-in recovery.
  - Authenticated encryption (`AES-256-GCM`) with Associated Data (`AAD`) binding room code, sender, recipient, message ID, ratchet counter, and expiration timestamp.
  - 60-digit Signal-style pairwise Safety Numbers and QR verification.
- **Backend Relay (`server.ts`, `src/server/`)**: Node.js, Express, TypeScript, and `ws` WebSockets functioning strictly as a RAM-only ciphertext relay:
  - SHA-256 hashed invitation tokens compared with `crypto.timingSafeEqual`.
  - HMAC-salted RAM rate limiting (`EphemeralRateLimiter`) without storing raw IP addresses.
  - No database, no message-body logging, `Cache-Control: no-store`, and automatic expiration cleanup.

## Windows Local Setup

```powershell
git clone <your-repo-url>
cd stealth
npm install
copy .env.example .env
npm run lint
npm test
npm run build
npm run dev
```

Open `http://localhost:3000` in two separate browser windows or devices on the same network to create a room, copy or scan the `#room=...&t=...` invitation link, and exchange end-to-end encrypted messages.

## RAM-Only Queue Limitation

In its initial configuration, STEALTH stores active rooms and brief reconnection queues strictly in backend RAM:
- True offline message delivery (for users not yet joined or offline after server restart) is unavailable.
- Restarting the backend service immediately destroys all active rooms and undelivered transient envelopes.

## Deployment Guide (GitHub → Render → Vercel)

### 1. Push to GitHub
```powershell
git add .
git commit -m "Complete STEALTH E2EE messaging application"
git branch -M main
git push -u origin main
```

### 2. Deploy Backend to Render
1. Create a new **Web Service** on Render connected to your GitHub repository (or use `render.yaml`).
2. Build Command: `npm install && npm run build`
3. Start Command: `npm start`
4. Environment Variables:
   - `NODE_ENV=production`
   - `PORT=3000`
   - `CORS_ORIGIN=https://<your-vercel-domain>.vercel.app`

### 3. Deploy Frontend to Vercel
1. Import the same GitHub repository into Vercel (`vercel.json` is preconfigured).
2. Environment Variables:
   - `VITE_APP_NAME=STEALTH`
   - `VITE_WS_URL=wss://<your-render-service>.onrender.com`
   - `VITE_API_URL=https://<your-render-service>.onrender.com`
3. Redeploy after setting `CORS_ORIGIN` on Render to match your live Vercel URL.

## Team Allocation

- **Member 1 (Frontend & UI/UX)**: Responsive dark theme, PWA manifest/install flow, 5 core screens, Safety Number modal, and mobile thumb-zone navigation.
- **Member 2 (Backend & Real-Time)**: Express room lifecycle API (`/api/rooms`), RAM-only `RamRoomStore`, `ws` WebSocket relay, delivery ACKs, and automatic expiry cleanup.
- **Member 3 (Cryptography & Security)**: `StealthRatchetManager` (ECDSA/ECDH/HKDF/AES-GCM), replay/tamper protection, rate limiting, strict CSP headers, and `tests/stealth.test.ts`.
