# LendLoop — Neighborhood Tool Lending Board

**Borrow what you need. Lend what you don't.**

A full-stack neighborhood tool-lending application built with **Next.js (App Router)**, **TypeScript**, **Clerk**, **Convex**, and **n8n** (Docker), engineered with server-enforced RBAC, data minimization, two-way HMAC-SHA256 signed webhooks, idempotent write-backs, and visible automation failure handling.

---

## Architecture

```mermaid
flowchart LR
    Browser["Next.js App Router\n(/ public + /dashboard auth)"] <-->|"Clerk JWT"| Convex["Convex Backend\n(RBAC, Data Model, Scheduler)"]
    Convex -- "Signed POST (HMAC-SHA256)\nloan.requested / approved / declined / returned" --> N8N_Req["n8n: 01 Request Notification"]
    N8N_Cron["n8n: 02 Daily Overdue Reminders\n(Cron 09:00 UTC)"] -- "Signed GET /api/overdue-loans" --> Convex
    N8N_Cron -- "Signed POST /api/reminder-ack\n(Idempotent key: overdue:loanId:date)" --> Convex
    N8N_Req -. "On Failure" .-> N8N_Err["n8n: 03 Error Handler\n(Alert Target)"]
    N8N_Cron -. "On Failure" .-> N8N_Err
```

---

## Features Implemented

### Public Board (`/`)
- Displays **LendLoop** tagline and read-only available tools (**`name` and `category` only** — zero owner details or PII exposed).
- **"Sign in to lend or borrow"** button wired directly to **Clerk**.

### Authenticated Dashboard (`/dashboard`)
- **All Tools:** Browse all listings with availability status, category filter (`power_tools`, `garden`, `kitchen`, `camping`, `other`), **Trusted Lender** badge, and borrow date-range requests.
- **My Listings:** Create, edit, and delete your own listings.
- **My Requests & Incoming Requests:** Request loans, approve/decline pending requests on your own tools, mark approved loans returned, and view **`lastAutomationActivity`** (e.g., `"Reminder sent on 2026-12-07"`).
- **Admin View:** Remove any listing, audit all loans, and mark/unmark neighbors as **Trusted Lender**.

### Security & Data Minimization Decisions
1. **Convex-Enforced RBAC (Never UI-Only):**
   - `users.ensureCurrentUser` assigns `"admin"` strictly server-side from `LENDLOOP_ADMIN_EMAILS`; clients cannot escalate roles.
   - `tools.updateTool` / `tools.deleteTool` enforce `canMutateListing()` inside Convex mutations (owners edit/delete their own; admins may delete any).
   - `loans.approveLoan` / `declineLoan` / `markReturned` enforce `canActOnLoan()` in Convex so only the tool owner can act on valid state transitions.
   - `users.setTrustedLender` & `loans.listAllLoansAdmin` require `requireAdmin(ctx)`.
2. **Data Minimization:**
   - Unauthenticated `tools.listPublicTools` projects strictly `{ id, name, category }` for available tools.
   - Outbound n8n webhook payloads carry only the fields needed for notification delivery—never Clerk tokens, emails, or full database records.
3. **Two-Way HMAC-SHA256 Webhook Security & Replay Guard:**
   - Both **Convex -> n8n** (`convex/webhooks.ts`) and **n8n -> Convex** (`convex/http.ts`) sign `${timestamp}.${body}` with `WEBHOOK_HMAC_SECRET` (`X-LendLoop-Timestamp` + `X-LendLoop-Signature`).
   - Receivers enforce a 5-minute timestamp window (`MAX_WEBHOOK_AGE_MS`) and constant-time digest comparison.
4. **Idempotent Write-Backs & Error Visibility:**
   - Daily reminders use deterministic `overdue:${loanId}:${todayIso}` keys checked against `automationLogs` (`by_idempotencyKey`) and `loan.lastReminderDay` so retries never send duplicate reminders.
   - All n8n HTTP nodes configure `retryOnFail: true` (`maxTries: 3`), and both workflows route failures to `03-error-workflow.json`.
   - Zero secrets are stored in source code or exported n8n workflow JSONs—all secrets load from environment variables.

---

## Local Setup

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env.local` and fill in your values:
```bash
cp .env.example .env.local
```

Generate a 32-byte HMAC secret:
```bash
openssl rand -hex 32
```

| Variable | Where Used | Purpose |
|---|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Next.js / Clerk | User authentication |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex `auth.config.ts` | Validates Clerk JWTs (`convex` template) |
| `NEXT_PUBLIC_CONVEX_URL`, `CONVEX_SITE_URL` | Next.js & n8n | Convex client & HTTP action base URL |
| `LENDLOOP_ADMIN_EMAILS` | Convex `users.ts` | Comma-separated emails granted `admin` role |
| `WEBHOOK_HMAC_SECRET` | Convex & Docker n8n | Shared secret for two-way HMAC-SHA256 |
| `N8N_REQUEST_WEBHOOK_URL` | Convex `webhooks.ts` | Target n8n webhook URL for loan events |
| `N8N_ENCRYPTION_KEY`, `N8N_NOTIFICATION_WEBHOOK_URL`, `N8N_ERROR_ALERT_WEBHOOK_URL` | Docker n8n | n8n credential encryption & notification/error targets |

### 3. Start Convex & Next.js
1. Create a free Clerk app and add a **Convex** JWT template (copy its Issuer URL into `CLERK_JWT_ISSUER_DOMAIN` in Convex Dashboard -> Settings -> Environment Variables along with `WEBHOOK_HMAC_SECRET`, `N8N_REQUEST_WEBHOOK_URL`, and `LENDLOOP_ADMIN_EMAILS`).
2. Start Convex (also regenerates `convex/_generated/` for your deployment):
   ```bash
   npx convex dev
   ```
3. Start Next.js:
   ```bash
   npm run dev
   ```

### 4. Start Self-Hosted n8n via Docker
```bash
docker compose --env-file .env.local up -d
```
Open `http://localhost:5678`, complete initial n8n owner setup, and import the 3 workflows from `n8n/workflows/`:
1. `n8n/workflows/03-error-workflow.json` (import first and link as Error Workflow)
2. `n8n/workflows/01-request-notification.json`
3. `n8n/workflows/02-overdue-reminders.json`

Activate all 3 workflows. Note: when Convex Cloud calls local n8n during local dev, expose `http://localhost:5678` via a tunnel (e.g., `cloudflared tunnel --url http://localhost:5678`) and set `N8N_REQUEST_WEBHOOK_URL` accordingly.

---

## Verification & Tests

Run unit tests (RBAC, data minimization, overdue detection, and HMAC-SHA256 signature verification) and production build:
```bash
npm test
npm run lint
npm run build
```

---

## What I Would Change for Production

1. **Managed Secrets & Key Rotation:** Move `WEBHOOK_HMAC_SECRET` and notification credentials into AWS Secrets Manager / Doppler with dual-key rotation support (accepting `current` and `previous` HMAC keys during rotation windows).
2. **Async Queue / Dead-Letter Queue (DLQ):** Place SQS or Redis/Upstash in front of outbound webhook delivery and n8n write-backs with a DLQ and alerting (PagerDuty/Sentry) instead of only inline action retries.
3. **Structured Observability & Audit Retention:** Ship Convex action logs, Next.js API metrics, and n8n execution traces with correlation IDs to Sentry/Datadog/OpenTelemetry (`Otel`), and store immutable audit events for compliance.
4. **Rate Limiting & Input Sanitization:** Add per-user rate limits on borrow requests/listing mutations and enforce stricter overlap checks across concurrent loan approvals via transactional reservations.
5. **Real Transactional Email / SMS Delivery:** Replace the generic webhook notification target with Resend/Postmark + template validation and bounce/suppression handling.
