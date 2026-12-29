# MedFlow — Multi-Branch Healthcare & Diagnostic Center Platform

MedFlow is a full-stack healthcare operations and diagnostic center platform built to handle the hard engineering problems in multi-branch clinics: **concurrent appointment booking races**, **real-time privacy-safe waiting room queues**, **cross-branch global patient identity**, **role-gated clinical lab workflows**, **idempotent billing/refund ledgers**, **optimistic locking**, and **append-only auditability**.

All demo data in this repository is **100% fictional** (fictional Dhaka branches: Dhanmondi Main Center `DHM` and Uttara Diagnostic Branch `UTR`).

## Architecture Overview

```mermaid
flowchart LR
    Web["medflow-web (Next.js Static Export on Render)"]
    API["medflow-api (Express + TypeScript + SSE on Render)"]
    DB["PostgreSQL (Supabase IPv4 Session Pooler)"]

    Web -->|"REST JSON + Bearer JWT + Idempotency-Key"| API
    Web -->|"EventSource SSE (Zero-PII Queue)"| API
    API -->|"Prisma ORM + FOR UPDATE + CHECK Constraints"| DB
```

---

## Core Problems Solved & Engineering Safeguards

| Problem | Engineering Safeguard |
| --- | --- |
| Double-booking under concurrent traffic | `SELECT ... FOR UPDATE` session lock + PostgreSQL partial unique indexes (`uniq_active_session_token`, `uniq_active_patient_session`) + monotonic `MAX(token_number) + 1` |
| Duplicate bookings or double charges on network retries | Unique `Idempotency-Key` enforcement on bookings, payments, and refunds returning HTTP `200` + `X-Idempotent-Replay: true` |
| Waiting-room privacy leaks on public screens | Public SSE endpoint (`/api/queue/stream/:sessionId`) and snapshot strictly omit patient names, phones, emails, MRNs, and diagnoses |
| Duplicate patients across branches | Normalized Bangladesh mobile numbers (`+8801...`) with globally unique `phone_normalized` and `mrn` (`MED-2026-XXXXXX`) |
| Unauthorized or premature lab report access | Explicit `LAB_TRANSITIONS` state machine separating `LAB_TECH` execution from `PATHOLOGIST` approval/rejection; `ADMIN` blocked from approving; unapproved `resultPayload` masked as `null` for patients |
| Unchecked-in patients starting consultations early | Enforced appointment state machine (`CONFIRMED` → `CHECKED_IN` at Reception → `IN_CONSULTATION` → `COMPLETED` by Doctor/Reception) |
| Concurrent overwrite conflicts on shared records | Integer `version` optimistic locking on sessions, appointments, lab orders, and invoices returning HTTP `409 VERSION_CONFLICT` with current record details |
| Floating-point billing bugs & overpayments | Exact integer-cent arithmetic (`src/lib/money.ts`), row-locked balance checks, PostgreSQL `chk_invoice_amounts`, and negative `Payment` ledger rows for refunds |
| Uncoordinated emergency doctor cancellations | Single atomic transaction locks session, cancels active appointments, sets `priorityReschedule = true`, queues `IN_APP` + `SMS` notifications, writes one `AuditLog`, and broadcasts SSE `SESSION_CANCELLED` |
| Tamper-prone audit trails | Append-only `audit_logs` written inside the same DB transaction as each mutation; API exposes read-only `GET /api/audit-logs` (`ADMIN` only) |

---

## Live Demo & API Documentation

- **Frontend Web App:** https://medflow-web-tumb.onrender.com
- **Public Live Queue (no login required):** https://medflow-web-tumb.onrender.com/queue/
- **Backend Health Check:** https://medflow-api-0w86.onrender.com/api/health
- **Swagger UI (OpenAPI 3.0.3):** https://medflow-api-0w86.onrender.com/api/docs
- **OpenAPI JSON Spec:** https://medflow-api-0w86.onrender.com/api/docs.json

> **Reviewer Notes:**
> - **Free-tier cold start:** If `medflow-api` has been idle for 15 minutes, the first request may take 30–60 seconds to wake. Visiting `/api/health` confirms PostgreSQL connectivity (`{"status":"ok","db":"connected"}`).
> - **Swagger UI live testing:** Switch the **Servers** dropdown inside Swagger UI from `http://localhost:4000` to **`/ - Current host`** before clicking **Try it out**.

---

## Demo Credentials

All fictional seeded demo accounts share the password **`Demo@1234`**. One-click demo switcher cards are available on `/login`.

| Role | Email | Branch / Scope | Default Console |
| --- | --- | --- | --- |
| `ADMIN` | `admin@medflow.local` | All Branches | `/admin` |
| `DOCTOR` | `doctor1@medflow.local` | Cardiology · `DHM` | `/doctor` |
| `DOCTOR` | `doctor2@medflow.local` | Internal Medicine · `UTR` | `/doctor` |
| `RECEPTIONIST` | `reception@medflow.local` | `DHM` Desk | `/reception` |
| `LAB_TECH` | `labtech@medflow.local` | `DHM` Lab | `/lab` |
| `PATHOLOGIST` | `pathologist@medflow.local` | `DHM` Pathology | `/lab` |
| `PATIENT` | `patient1@medflow.local` | `MED-2026-0001` | `/patient` |

---

## Local Setup & Environment Variables

### Prerequisites

- Node.js `>= 20`
- PostgreSQL database (Supabase or local Postgres)

### 1. Backend (`/backend`)

```bash
cd backend
npm install
cp .env.example .env
# Edit .env with your DATABASE_URL, DIRECT_URL, and a generated JWT_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

npx prisma migrate deploy
npm run db:seed
npm run dev
```

Backend runs at `http://localhost:4000` (Swagger UI at `http://localhost:4000/api/docs`).

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | No (default `4000`) | HTTP listen port |
| `NODE_ENV` | No (default `development`) | `development`, `test`, or `production` |
| `DATABASE_URL` | Yes | PostgreSQL connection string (Supabase IPv4 Session pooler port `5432`, or Transaction pooler port `6543` with `?pgbouncer=true`) |
| `DIRECT_URL` | Recommended | Direct / Session pooler PostgreSQL string (port `5432`) for Prisma migrations |
| `JWT_SECRET` | Yes (min 16 chars) | Secret used to sign and verify Bearer JWTs |
| `JWT_EXPIRES_IN` | No (default `12h`) | Token lifetime |
| `CORS_ORIGIN` | Yes | Allowed origin(s), comma-separated without trailing slashes (e.g. `https://medflow-web-tumb.onrender.com,http://localhost:3000`) |

### 2. Frontend (`/frontend`)

```bash
cd frontend
npm install
cp .env.example .env.local
# NEXT_PUBLIC_API_URL defaults to http://localhost:4000
npm run dev
```

Frontend runs at `http://localhost:3000`.

| Variable | Required | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | Yes | Base URL of the MedFlow Express API (no trailing slash) |

---

## Running Automated Tests

The backend ships a Jest + Supertest integration suite (`backend/tests/critical-flows.test.ts`) that runs against real PostgreSQL using isolated, run-prefixed test entities and cleans up every created record in `afterAll`:

```bash
cd backend
npm test
```

Verified integration tests (**8/8 passing**):

1. `GET /api/docs.json` serves OpenAPI `3.0.3` and `GET /api/docs/` serves Swagger UI HTML.
2. Concurrent 5-way race on a 1-slot session yields **1 × `201`** (`tokenNumber === 1`) and **4 × `409`**.
3. Duplicate `Idempotency-Key` appointment booking replays `200` with `X-Idempotent-Replay: true`.
4. Duplicate `Idempotency-Key` payment replays safely and overpayment is rejected (`400 OVERPAYMENT_REJECTED`).
5. Refund ledger rejects over-refunds (`400 REFUND_EXCEEDS_PAID`) and records negative rows (`PARTIAL` → `REFUNDED`).
6. Stale-version `LabOrder` transition returns `409 VERSION_CONFLICT` with the current record in `details`.
7. Lab RBAC separation of duties (`422 INVALID_STATE_TRANSITION`, `403 FORBIDDEN_ROLE_TRANSITION`, `ADMIN` blocked) and patient `resultPayload` privacy masking until `APPROVED_PUBLISHED`.
8. Atomic emergency session cancellation (`403` for non-owning doctor, `priorityReschedule = true`, notifications queued, and `AuditLog` recorded).

---

## Database Schema & ERD

See [docs/ERD.md](docs/ERD.md) for the complete Mermaid ER diagram and raw PostgreSQL constraint definitions.

| Table | Purpose |
| --- | --- |
| `branches` | Multi-branch clinic locations (`DHM`, `UTR`) |
| `users` | Auth accounts across 6 RBAC roles |
| `patients` | Global MRN registry with normalized unique phone |
| `doctors` | Doctor specialty, consultation fee, average consult time |
| `doctor_sessions` | Scheduled branch clinics with `version` and `current_token` |
| `appointments` | Tokenized bookings with `idempotency_key` and `priority_reschedule` |
| `diagnostic_tests` | Test catalog (CBC, LIPID, HBA1C) |
| `lab_orders` | Workflow-tracked orders, actor stamps, masked `result_payload` |
| `invoices` | Auto-generated appointment/lab invoices with `CHECK` invariants |
| `payments` | Append-only ledger (positive payments, negative refunds) |
| `notifications` | Simulated `IN_APP` / `SMS` event records |
| `audit_logs` | Immutable transactional trail with `before_json` / `after_json` |

---

## Deployment (Render Blueprint + Supabase)

This repository includes [render.yaml](render.yaml) to deploy both services from one monorepo:

1. Push the repository to GitHub (confirm `.env` and `.env.local` are not committed).
2. In Render, click **New → Blueprint** and select this repository.
3. Supply the prompted secret/URL env vars:
   - **`medflow-api` (Node Web Service, `rootDir: backend`):** `DATABASE_URL`, `DIRECT_URL`, `CORS_ORIGIN` (`https://medflow-web-tumb.onrender.com,http://localhost:3000`). `JWT_SECRET` is auto-generated.
   - **`medflow-web` (Static Site, `rootDir: frontend`, publish `out`):** `NEXT_PUBLIC_API_URL` (`https://medflow-api-0w86.onrender.com`).
4. Trigger **Manual Deploy → Clear build cache & deploy** on `medflow-web` after setting `NEXT_PUBLIC_API_URL` so the static bundle embeds the live API origin.

---

## Project Structure

```text
MedFlow/
├── backend/
│   ├── prisma/
│   │   ├── migrations/          # SQL migration + partial unique indexes & CHECK constraints
│   │   ├── schema.prisma
│   │   └── seed.ts              # Idempotent demo seed
│   ├── src/
│   │   ├── docs/openapi.ts      # OpenAPI 3.0.3 spec
│   │   ├── lib/                 # env, prisma, errors, phone, money, helpers
│   │   ├── middleware/          # JWT auth/RBAC & centralized error handler
│   │   ├── routes/              # health, auth, reference, patients, sessions, appointments, queue, notifications, labOrders, invoices, analytics, auditLogs
│   │   ├── services/            # audit, queueEvents (SSE), queueSnapshot (zero-PII)
│   │   ├── app.ts
│   │   └── server.ts
│   ├── tests/critical-flows.test.ts
│   └── jest.config.js
├── frontend/
│   ├── next.config.ts           # Static export (output: "export", trailingSlash: true)
│   └── src/
│       ├── app/                 # /, /login, /queue, /patient, /reception, /lab, /doctor, /admin
│       ├── components/          # AppShell, AuthProvider, ConflictBanner, Modal, StatusBadge, Toast
│       └── lib/                 # api, config, format, types
├── docs/
│   └── ERD.md                   # Mermaid ER diagram & SQL constraints
├── render.yaml                  # Render Blueprint (API + Static Site)
└── README.md
```