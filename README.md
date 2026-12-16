# Euaggelion AI Trading Web

**INTELLIGENCE. STRATEGY. EXECUTION.**

A production-grade, AI-powered trading platform that connects to **Deriv MT5** accounts, runs deterministic strategy engines, gates every order through a hard risk engine, and drives everything through a conversational AI trading assistant.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│  Next.js 15 App Router (React 19 + Tailwind + TS strict)    │
│  Landing · Auth · Dashboard · Marketplace · Monitor · Admin │
├─────────────────────────────────────────────────────────────┤
│  API layer (route handlers + zod validation + sessions)     │
├──────────┬──────────────┬───────────────┬───────────────────┤
│ AI layer │ Strategy     │ Risk engine   │ Execution engine  │
│ (LLM +   │ engine       │ (deterministic│ (MetaApi bridge,  │
│ tools)   │ (10 rules)   │ gate, final)  │ audited)          │
├──────────┴──────────────┴───────────────┴───────────────────┤
│ Deriv WS API client · Market data · Indicators · AES-GCM    │
├─────────────────────────────────────────────────────────────┤
│ PostgreSQL (Prisma 6) · Audit logs · Notifications          │
└─────────────────────────────────────────────────────────────┘
```

The four engines are separated and independently testable:

- **AI layer** (`src/server/ai/`) — Mistral LLM with tool-calling (12 server-side tools). It can *propose* and *request*, never bypass: every tool call is audited and every order passes the deterministic risk gate.
- **Strategy engine** (`src/server/strategies/`) — 10 fully implemented, deterministic rule evaluators (Trend Following, Scalping, MA Crossover, RSI Reversal, MACD Momentum, Breakout, Support/Resistance, Smart Money Concepts, Price Action, Custom AI). The LLM only orchestrates; signals come from code.
- **Risk engine** (`src/server/risk.ts`) — final authority on every proposal: emergency stop, pause, session windows, risk %/trade, lot caps, SL/TP requirements, max simultaneous positions, max trades/day, daily loss and drawdown protection. The AI cannot override it.
- **Execution engine** (`src/server/execution.ts`) — order routing via a server-side MT5 bridge, execution verification, idempotent proposal state machine, full audit of request and broker response.

## Integrations (honesty model)

No simulated connections, no invented prices, no fake fills:

| Integration | Env vars | Without configuration |
|---|---|---|
| Deriv API (current platform: REST + OTP WebSocket at `api.derivws.com`) | `DERIV_APP_ID`, `DERIV_API_ENDPOINT`, `DERIV_API_BASE` | Account connection and market data fail honestly with connection-required status |
| Conversational AI | `GEMINI_API_KEY` **or** `MISTRAL_API_KEY` (+ optional `AI_PROVIDER`, `AI_MODEL`) | Falls back to a deterministic command parser (clearly disclosed in-chat) |
| MT5 order routing | `MT5_BRIDGE_PROVIDER=metaapi`, `METAAPI_TOKEN`, `METAAPI_ACCOUNT_ID` | Proposals/approvals work end-to-end; execution returns an explicit *bridge not configured* result — never a fake fill |
| Payments | provider to be added in `src/app/api/subscription` | Paid tier changes are blocked with HTTP 402; nothing pretends to be purchased |
| Email (password reset) | SMTP provider to be added | Reset tokens are created and shown in the API response path only; the UI states delivery is not configured |

Backtests, and every screen that cannot reach live data, are explicitly labelled as simulated/unavailable. Demo and real MT5 accounts are distinct environments that are never silently switched.

## Getting started

```bash
# 1. PostgreSQL
createdb euaggelion

# 2. Configure
cp .env.example .env
#    set DATABASE_URL, AUTH_SECRET, ENCRYPTION_KEY (openssl rand -hex 32)
#    optionally: DERIV_APP_ID, GEMINI_API_KEY (or MISTRAL_API_KEY), METAAPI_TOKEN, ADMIN_EMAILS,
#    RESEND_API_KEY (enables password-reset emails), EMAIL_FROM, NEXT_PUBLIC_APP_URL

# 3. Install, schema, run
npm install
npx prisma db push
npm run dev            # http://localhost:3000
```

Scripts: `npm run build` (prisma generate + next build), `npm run typecheck`, `npm run db:generate | db:push | db:migrate`.

The **first registered user becomes an administrator** (or any email listed in `ADMIN_EMAILS`).

## Deploy online (share with anyone)

The app is a standard Next.js application and deploys free on [Vercel](https://vercel.com) with the PostgreSQL database you already have (e.g. Neon). Anyone with the link can then register and use it from a PC or Android/iPhone browser, and install it as a PWA.

1. Go to **vercel.com → Sign up / Log in with GitHub** (same account as the repo).
2. **Add New… → Project → Import** `Teedaniel5/Euaggelion-Web` (framework auto-detects as Next.js).
3. Open **Environment Variables** and add (values match your local `.env`):
   - `DATABASE_URL` - your Neon connection string. For serverless, use the **pooled** hostname (`...-pooler...neon.tech`) and append `?pgbouncer=true&connection_limit=1`.
   - `ENCRYPTION_KEY` - the same 64-char hex key you use locally (must stay identical, or previously encrypted credentials cannot be decrypted).
   - `AUTH_SECRET` - same long random string as locally.
   - `DERIV_APP_ID`, `DERIV_API_ENDPOINT`, `DERIV_API_BASE`
   - `AI_PROVIDER=google`, `GEMINI_API_KEY`, optionally `AI_MODEL`
   - `ADMIN_EMAILS=your@email.com`
   - `RESEND_API_KEY` - free key from [resend.com](https://resend.com); enables password-reset emails (without it users cannot recover a forgotten password)
   - Optional bridge: `MT5_BRIDGE_PROVIDER`, `METAAPI_TOKEN`, `METAAPI_ACCOUNT_ID`
4. Click **Deploy** - the build runs `prisma generate && next build` automatically.
5. Push the database schema once from your machine: `npx prisma db push` (already done against Neon in this project).

You get a permanent URL like `https://euaggelion-<name>.vercel.app` - share that link. Every deployment of the repo redeploys automatically.

> Note: all users share your Neon database and Gemini quota on the free tiers; each user only ever sees their own accounts and trades.

## Mobile & PWA

- **Fully responsive** from 360 px phones to 1920 px desktops: single-column stacked layouts on phones, sidebar + multi-column dashboards on desktop.
- **Mobile navigation**: bottom navigation bar (Dashboard, Strategies, AI, Trades, Accounts) plus a hamburger menu with the full page list; safe-area insets keep it clear of the iPhone home indicator.
- **Touch-friendly**: all buttons, inputs and nav items meet the 44 px minimum tap-target size; inputs use 16 px text on phones so iOS Safari never zooms in on focus.
- **Installable app (PWA)**: web app manifest, service worker and branded icons. On Android Chrome / Edge: *Menu → Install app*. On iOS Safari: *Share → Add to Home Screen*. On Windows: *Settings → Apps → Install* (Edge). Installed, it opens fullscreen without browser UI.
- **Offline & slow networks**: static assets load cache-first, pages fall back to a branded offline screen, and `/api/*` is never cached - balances, prices and orders are always live or honestly absent.

## Security

- Deriv API tokens encrypted at rest with **AES-256-GCM**; never returned to the frontend.
- DB-backed sessions: httpOnly cookie holding a JWT whose `sid` maps to a hashed session token; bcrypt (cost 12) passwords; reset tokens invalidate all sessions.
- Strict per-user data isolation on every query; admin endpoints gated server-side; administrators never see plaintext credentials.
- Audit log (`AuditLog`) records every AI command, trade proposal, approval, execution request and broker response.
- Live trading requires an explicit activation mode plus a separately confirmed `FULLY_AUTOMATIC` authorization.

## Risk disclaimer

Trading CFDs and synthetic indices carries a high level of risk. Nothing in this platform is financial advice, and no strategy, backtest or AI response guarantees profits or a win rate. Test on demo accounts first.
