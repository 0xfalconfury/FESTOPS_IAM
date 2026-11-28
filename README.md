# FestOps IAM

Enterprise **Festival Organizing Management System** built with **PostgreSQL (Cloud SQL)**, **Drizzle ORM**, **Express + TypeScript**, and **React + Tailwind CSS**. Designed around strict relational integrity, database-driven RBAC/IAM, two-stage budget governance, volunteer shift orchestration, immutable audit logging, and an approval-gated Participant, Volunteer & Judge portal.

---

## Key Capabilities

### 1. Enterprise Admin IAM & RBAC
- **Database-Driven Roles & Permissions**: Many-to-many relational model (`roles`, `permissions`, `role_permissions`, `admins`, `admin_roles`) with live toggle matrix management in the UI.
- **Hardened Authentication**:
  - `bcryptjs` password hashing (12 rounds) + short-lived in-memory Access JWTs (`15m`).
  - `HttpOnly`, `Secure`, `SameSite` refresh token cookies stored as SHA-256 hashes in PostgreSQL (`refresh_tokens`) with rotation and family-wide token reuse detection.
  - Brute-force lockout protection (`failed_login_attempts`, `locked_until` after 5 failed attempts), `is_active` real-time verification, and active session inspection/revocation (`/sessions`).
  - Google Workspace SSO integration via Firebase Auth + `firebase-admin` token verification.
- **Route & Middleware Guards**: `verifyJWT` + `requirePermission([...], 'ALL' | 'ANY')` enforced server-side on all endpoints and mirrored on the client via `ProtectedRoute` and `RoleGuard`.

### 2. Festival Operations, Type-to-Confirm Delete & Recycle Bin
- **Full Festival Lifecycle (`/fests`)**: Create, edit, filter (`All`, `Active`, `Planning`, `Completed`, `Bin`), and manage festivals with expected attendance, venue/schedule validation, and budget tracking.
- **Type `"delete"` Safety Confirmation**: Deleting an event requires typing `delete` in a confirmation modal (verified both client-side and server-side on `DELETE /api/fests/:id` and `DELETE /api/fests/:id/permanent`).
- **Soft Delete & Bin Recovery**: Deleted festivals move to the **Bin** (`deleted_at`, `deleted_by`), remain hidden from active directories, volunteer shifts, and portal listings, and can be **Recovered** (`POST /api/fests/:id/restore`) or **Permanently Purged** (`DELETE /api/fests/:id/permanent`).

### 3. Two-Stage Budget & Fees Governance
- **Stage 1 — Fees & User Approval (`/rbac/approvals`)**:
  - Newly created festivals start in `PENDING_FEES_REVIEW` with an initial `estimatedBudgetCents`.
  - The Fees & User Approval team reviews the estimate, optionally adjusts the USD budget and adds review notes (`POST /api/fests/:id/fees-review`), advancing the festival to `FEES_APPROVED`.
- **Stage 2 — Final Admin Budget Sign-Off (`/fests/budgets`)**:
  - Admins **cannot** approve a festival budget directly while `feesStageStatus !== 'FEES_APPROVED'` (enforced in the UI and rejected with `409 FEES_APPROVAL_REQUIRED` on `POST /api/fests/:id/approve-budget`).
  - **Revision Feedback Loop**: Requesting a revision requires >= 5 characters of reviewer feedback, sets `feesStageStatus` to `REVISION_REQUESTED`, and surfaces the **Admin Revision Feedback** banner directly inside **Fees & User Approval** for adjustment and resubmission.
  - **Budget Rejection**: Rejecting a budget requires >= 5 characters of rationale, sets `budgetStatus` to `REJECTED`, and records the decision in the audit ledger.

### 4. Approval-Gated Participant, Volunteer & Judge Portal
- **Unified Portal (`/portal`) & Auth (`/login`)**: Participants, Volunteers, and Judges can register or sign in with email/password or Google SSO.
- **Admin Gatekeeping**: New applicants remain `PENDING` and cannot access `/portal` until approved in **Fees & User Approval → User Approvals** (`POST /api/rbac/users/:userId/decision`). Rejecting an applicant revokes active portal refresh tokens immediately.
- **Role-Specific Experiences**:
  - **Participants**: Browse active festivals and select pass tiers.
  - **Volunteers**: Browse festivals, claim/release time-bound volunteer shifts, and track verified service hours.
  - **Judges**: Apply with jury credentials/panel focus and access approved festival judging assignments.

### 5. Volunteer Shift Roster & Immutable Audit Ledger
- **Volunteer Shifts (`/shifts`)**: Publish shifts with track, venue zone, schedule, and capacity limits; manage check-ins, completions, and verified service minutes.
- **Audit Logs (`/audit`)**: Append-only `audit_logs` ledger capturing authentication events, IAM changes, user approvals, two-stage budget decisions, bin moves/recoveries, and shift activity with module/outcome filtering and CSV/JSON inspection.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS v4, React Router v7, Zustand, React Hook Form + Zod, Axios, Lucide Icons, Motion |
| **Backend** | Node.js (v22 native ESM + type stripping), Express 4, Helmet, `express-rate-limit`, `cookie-parser`, `bcryptjs`, `jsonwebtoken` |
| **Database** | PostgreSQL (Google Cloud SQL), Drizzle ORM, `pg` |
| **SSO / Auth** | Firebase Authentication (`firebase` client SDK + `firebase-admin` server verification) |

---

## Project Structure

```text
├── server.ts                          # Express entry point (API + Vite dev middleware / static dist)
├── src/
│   ├── App.tsx                        # Router & auth initialization
│   ├── db/
│   │   ├── index.ts                   # PostgreSQL connection pool & Drizzle instance
│   │   ├── schema.ts                  # Normalized 13-table PostgreSQL schema & relations
│   │   ├── drizzle.config.ts          # Drizzle Kit configuration
│   │   └── migrations/                # Versioned SQL DDL migrations (0001–0005)
│   ├── lib/
│   │   ├── firebase.ts                # Client Firebase Auth setup
│   │   ├── firebase-admin.ts          # Server Firebase ID token verifier
│   │   └── utils.ts                   # Formatting & Tailwind class utilities
│   ├── server/
│   │   ├── controllers/               # Auth lifecycle controller
│   │   ├── middleware/                # Admin & Portal JWT + RBAC permission guards
│   │   ├── routes/                    # auth, fests, rbac, shifts, audit, portal API routers
│   │   ├── services/                  # auth, iam-query, audit, and idempotent seed services
│   │   └── utils/                     # bcrypt, SHA-256, and JWT signing helpers
│   ├── components/
│   │   ├── layout/AppLayout.tsx       # Permission-filtered sidebar & dashboard shell
│   │   └── ui/                        # Reusable Button, Dialog, Input/Textarea components
│   └── features/
│       ├── auth/                      # LoginPage, ProtectedRoute, RoleGuard, SessionsPanel, Axios interceptors
│       ├── fests/                     # FestsPage (+ Bin), CreateFestModal, EditFestModal, BudgetApprovalsPage
│       ├── rbac/                      # AdminsPage, CreateAdminModal, RolesMatrixPage, UserApprovalsPage (+ Fees Review)
│       ├── shifts/                    # ShiftsPage, CreateShiftModal
│       ├── audit/                     # AuditLogsPage
│       └── portal/                    # PortalAuthPage, PortalHomePage, PortalProtectedRoute
```

---

## Database Schema Overview

PostgreSQL schema (`src/db/schema.ts`) and migrations (`src/db/migrations/`):

1. `roles` — System and custom RBAC roles (`SUPER_ADMIN`, `FEST_MANAGER`, `MODERATOR`).
2. `permissions` — Granular permission codes (`fest:read`, `fest:create`, `fest:update`, `fest:delete`, `budget:approve`, `user:approve`, `admin:read`, `admin:create`, `admin:update`, `admin:delete`, `role:manage`, `shift:manage`, `audit:read`).
3. `role_permissions` — Many-to-many junction linking roles to permissions (`ON DELETE CASCADE`).
4. `admins` — Admin credentials, `is_active`, `is_mfa_enabled`, `failed_login_attempts`, `locked_until`, `last_login_at`.
5. `admin_roles` — Multi-role assignment per admin (`ON DELETE CASCADE`, `assigned_by` `ON DELETE SET NULL`).
6. `refresh_tokens` — SHA-256 hashed admin refresh tokens with `family_id` rotation tracking.
7. `fests` — Festivals with `estimated_budget_cents`, `allocated_budget_cents`, `fees_stage_status`, `fees_feedback`, `fees_reviewed_by`, `budget_status`, `budget_feedback`, `approved_by`, and soft-delete fields (`deleted_at`, `deleted_by`).
8. `users` — Portal applicants (`PARTICIPANT`, `VOLUNTEER`, `JUDGE`) with `approval_status` (`PENDING`, `APPROVED`, `REJECTED`).
9. `user_refresh_tokens` — SHA-256 hashed portal user refresh tokens.
10. `fest_registrations` — Confirmed pass/crew/jury registrations per festival.
11. `volunteer_shifts` — Scheduled crew shifts linked to `fests`.
12. `shift_assignments` — Volunteer shift claims, check-in timestamps, and verified minutes logged.
13. `audit_logs` — Immutable security and operations event ledger.

---

## Environment Variables

Configure `.env` (see `.env.example`):

```env
APP_URL="http://localhost:3000"
JWT_ACCESS_SECRET="change-me-in-production-access-secret"
JWT_REFRESH_SECRET="change-me-in-production-refresh-secret"

# PostgreSQL / Cloud SQL connection
SQL_HOST="127.0.0.1"
SQL_USER="postgres"
SQL_PASSWORD="your-postgres-password"
SQL_DB_NAME="festops_iam"
```

Ensure `firebase-applet-config.json` is present in the project root with your Firebase project configuration.

---

## Getting Started

### Prerequisites
- **Node.js** `v22+`
- **PostgreSQL** `15+` (or Cloud SQL instance)

### Installation & Development

```bash
# 1. Install dependencies
npm install

# 2. Push schema or apply SQL migrations in src/db/migrations/
npx drizzle-kit push --config=src/db/drizzle.config.ts

# 3. Start the full-stack development server (Express + Vite on port 3000)
npm run dev
```

### Production Build & Start

```bash
# Type-check
npm run lint

# Build frontend bundle to dist/
npm run build

# Start production Express server on Node 22 (serves API + dist/)
NODE_ENV=production npm start
```

---

## Key API Endpoints

### Admin Authentication (`/api/auth`)
- `POST /api/auth/login` — Email/password login, issues Access JWT + HttpOnly refresh cookie.
- `POST /api/auth/firebase-sso` — Verifies Google SSO ID token and signs in linked admin.
- `POST /api/auth/refresh` — Rotates refresh token and detects token reuse.
- `POST /api/auth/logout` — Revokes active refresh token cookie.
- `GET /api/auth/me` — Returns authenticated admin profile, roles, and flattened permissions.
- `GET /api/auth/sessions` & `DELETE /api/auth/sessions/:sessionId` — Manage active sessions.

### Festivals, Bin & 2-Stage Budget Governance (`/api/fests`)
- `GET /api/fests` — List active (non-deleted) festivals.
- `GET /api/fests/bin` — List soft-deleted festivals in the Bin.
- `POST /api/fests` — Create festival with initial estimated budget (`fest:create`).
- `PATCH /api/fests/:id` — Edit festival details (`fest:update`).
- `POST /api/fests/:id/fees-review` — **Stage 1**: Fees & User Approval verifies/adjusts budget (`user:approve`).
- `POST /api/fests/:id/approve-budget` — **Stage 2**: Admin approves, requests revision with feedback, or rejects (`budget:approve`; blocked with `409` if Stage 1 is not verified).
- `DELETE /api/fests/:id` — Soft-delete to Bin (requires `{ "confirmText": "delete" }`, `fest:delete`).
- `POST /api/fests/:id/restore` — Recover festival from Bin (`fest:delete` or `fest:update`).
- `DELETE /api/fests/:id/permanent` — Permanently purge binned festival (requires `{ "confirmText": "delete" }`, `fest:delete`).

### RBAC, Users, Shifts & Audit
- `/api/rbac/*` — Manage admins, roles, permission matrix, and applicant approvals (`user:approve`, `admin:*`, `role:manage`).
- `/api/shifts/*` — Manage volunteer shifts and verify attendance/hours (`shift:manage`).
- `/api/audit` — Query filtered audit logs (`audit:read`).
- `/api/portal/*` — Registration, login, festival registration, and volunteer shift claims for approved portal users.

---

## Default Seeded Accounts (Development)

On first authenticated API request, `ensureSeeded()` idempotently provisions sample data (default password: `FestOps!2026`):

| Account Type | Email | Role / Status |
| --- | --- | --- |
| **Super Admin** | `superadmin@festops.io` | `SUPER_ADMIN` (All permissions) |
| **Fest Manager** | `manager@festops.io` | `FEST_MANAGER` (`fest:*`, `user:approve`, `shift:manage`, `audit:read`) |
| **Moderator** | `moderator@festops.io` | `MODERATOR` (`fest:read` only) |
| **Suspended Admin** | `suspended@festops.io` | `isActive: false` (Blocked from login) |
| **Participant** | `participant.approved@festops.io` | `APPROVED` |
| **Volunteer** | `volunteer.approved@festops.io` | `APPROVED` |
| **Pending Applicants** | `participant.pending@festops.io`, `volunteer.pending@festops.io` | `PENDING` (Awaiting admin approval) |
