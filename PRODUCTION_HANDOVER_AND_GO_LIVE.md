# KUETcord — Production Deployment Info & Go-Live Handover Guide

> **Audience:** Teammate & AI Agent taking over final production cleanup (clearing demo data, disabling/gating preview mode in production, and seeding the default `ROLE_ADMIN` account).  
> **GitFlow Mandate:** Never push directly to `main` or `develop`. All changes must go through a feature branch → Pull Request into `develop` (all 4 CI checks green) → release PR `develop` → `main`.  
> **Security Rule:** Never commit real passwords, database URLs with credentials, JWT secrets, or SMTP API/Secret keys to Git. All secrets live exclusively in Render and Vercel Environment settings.

---

## 1. Live Production Infrastructure

| Component | Platform | Live URL / Endpoint | Branch & Build Config |
|---|---|---|---|
| **Frontend SPA** | Vercel (Hobby Tier) | `https://kuetcord.vercel.app` | Branch: `main` · Root: `frontend` · Build: `npm run build` · Output: `dist` · SPA rewrites: `frontend/vercel.json` |
| **Backend API & STOMP WS** | Render (Free Tier, 512 MB RAM) | `https://kuetcord-backend.onrender.com` | Branch: `main` · Runtime: `Docker` · Root Directory: *(empty)* · Dockerfile Path: `backend/Dockerfile` · Build Context: `backend` · Health Check: `/actuator/health` |
| **Database** | Render Managed PostgreSQL 16 | Managed `kuetcord_db` (Singapore) | Auto-migrated via Flyway (`V1`–`V21`, `baseline-on-migrate: true`, `out-of-order: true`, `ddl-auto: validate`) |
| **Transactional Email (SMTP)** | Mailjet (Free Tier, 200/day) | `in-v3.mailjet.com:587` (STARTTLS) | Verified Sender: `arkoabirhasan@gmail.com` |
| **Observability** | Spring Boot Actuator + Docker | `/actuator/health`, `/actuator/prometheus` | Local Prometheus (`:9090`) + Grafana (`:3000`) via `docker compose up -d prometheus grafana` |

### Container Memory Protection (`backend/Dockerfile`)
The backend Docker image enforces strict JVM container limits to prevent OOM Exit 137 on Render's 512 MB RAM cap:
```text
-XX:+UseContainerSupport -XX:MaxRAMPercentage=75.0 -XX:+UseSerialGC -XX:MaxMetaspaceSize=128m -XX:ReservedCodeCacheSize=48m -Xss512k
```

---

## 2. Production Environment Variables Reference

### 2.1 Render (`kuetcord-backend` → Environment)
Verify all keys below exist in Render Dashboard (obtain secret values from Render PostgreSQL **Connections** and Mailjet **API → SMTP & SEND API Settings**):

| Key | Production Value / Format | Notes |
|---|---|---|
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://<render-internal-host>:5432/kuetcord_db` | Use `jdbc:postgresql://` prefix (append `?sslmode=require` if using External host or Neon) |
| `SPRING_DATASOURCE_USERNAME` | `<render-db-user>` | From Render Postgres Connections (e.g. `kuetcord_admin`) |
| `SPRING_DATASOURCE_PASSWORD` | `<render-db-password>` | From Render Postgres Connections |
| `JWT_SECRET` | `<64-byte-base64-random-secret>` | Must NOT use the local dev default |
| `FRONTEND_URL` | `https://kuetcord.vercel.app` | **No trailing `/`** (used to build email verification links) |
| `ALLOWED_ORIGINS` | `https://kuetcord.vercel.app,https://kuetcord.onrender.com` | **No trailing `/`** (strict CORS allowlist) |
| `MANAGEMENT_ENDPOINTS_WEB_EXPOSURE_INCLUDE` | `health,info,prometheus` | Required for `/actuator/health` & `/actuator/prometheus` |
| `MAIL_HEALTH_ENABLED` | `false` | Keeps `/actuator/health` `UP` even if SMTP is temporarily rate-limited |
| `SPRING_MAIL_HOST` | `in-v3.mailjet.com` | Mailjet SMTP relay |
| `SPRING_MAIL_PORT` | `587` | STARTTLS port (allowed on Render Free Tier) |
| `SPRING_MAIL_USERNAME` | `<mailjet-api-key>` | From Mailjet → API Key Management |
| `SPRING_MAIL_PASSWORD` | `<mailjet-secret-key>` | From Mailjet → API Key Management |
| `SPRING_MAIL_SMTP_AUTH` | `true` | Enables SMTP authentication |
| `SPRING_MAIL_SMTP_STARTTLS` | `true` | Enables TLS encryption |
| `MAIL_FROM` | `arkoabirhasan@gmail.com` | Must match an Active/Verified Sender in Mailjet |

### 2.2 Vercel (`kuetcord` → Settings → Environment Variables)
Must be saved as Type **`Config`** (not `Secret`, because `VITE_*` prefixes are public browser build configs) for **Production** and **Preview**:

| Key | Production Value |
|---|---|
| `VITE_API_BASE_URL` | `https://kuetcord-backend.onrender.com/api/v1` |
| `VITE_WS_BASE_URL` | `wss://kuetcord-backend.onrender.com/ws` |
| `VITE_ENABLE_DEMO_MODE` | **Do not set** in Production. Set to `true` only on a Preview deployment that should keep the one-click demo roles. |

> **WebSocket URL resolution (`frontend/src/lib/realtime/RealtimeClient.ts` → `resolveWebSocketUrl`):** the backend exposes STOMP at `/ws` with SockJS, so the browser connects to the raw transport `/ws/websocket`. `VITE_WS_URL` is used as-is; otherwise `VITE_WS_BASE_URL` gets `/websocket` appended; otherwise the socket is derived from an absolute `VITE_API_BASE_URL` (`https://host/api/v1` → `wss://host/ws/websocket`). Setting only `VITE_API_BASE_URL` is therefore enough.
>
> `VITE_*` values are baked in at build time: after adding or changing one, **Redeploy** on Vercel.

---

## 3. Agent Playbook: Clearing All Demo / Preview Data for Production

There are **two separate places** where demo data can appear: (A) the **Frontend preview/demo fallback UI** and (B) any **test rows in the PostgreSQL database**. Follow both steps carefully.

### Step A — Disable Demo / Preview Mode in Production Frontend (WITHOUT Breaking CI Tests)

> [!NOTE]
> **Status: DONE** on branch `feature/production-demo-gating`. One switch, `isDemoModeEnabled()` in `frontend/src/lib/demoMode.ts`, returns `import.meta.env.DEV || VITE_ENABLE_DEMO_MODE === 'true'`, so `npm run dev` and Vitest keep the full preview while a Vercel production build has none of it:
> - `AuthContext` starts signed out (no sample CR) and `enterDemoMode` is a no-op; the 4 role buttons on `/auth` are hidden.
> - `AppShell` redirects a signed-out visitor on any route except `/auth` and `/verify-email` to `/auth`.
> - CT/Labtest/Quiz Hub, Term Hub and the Admin Console start with empty lists instead of fixture rows; the notification bell, chat and user profiles never fall back to fixture data.
> - Calendar, Coursework, Project Hub, Playgrounds, Opportunities, Study Circles and Campus Pulse already chose their source from `isDemoMode`, which is now always `false` in production.
> - `src/pages/ProductionMode.test.tsx` stubs a production build (`DEV=false`) and asserts all of the above; the full suite (40 files, 160 tests), typecheck and `npm run build` pass.
> [!IMPORTANT]
> **Do NOT delete `frontend/src/fixtures/*.ts`!** Over 150 Vitest tests in CI import those fixture files. Instead, gate the demo/preview UI and fallback data behind an environment flag (`import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEMO_MODE === 'true'`) so **production builds on Vercel never show demo cards, demo chats, or one-click preview login buttons**, while Vitest and local dev continue passing 100%.

**Exact files for the agent to audit and gate for production:**
1. **Preview Login Switcher (`frontend/src/pages/AuthPage.tsx` & `frontend/src/context/AuthContext.tsx`):**
   - Hide the 4-role *"Preview Mode"* / *"Quick Demo Login"* buttons in production (`VITE_ENABLE_DEMO_MODE !== 'true'`), leaving only real Email/Password Sign-In, KUET Email Registration (`@stud.kuet.ac.bd` / `@kuet.ac.bd`), and Google Sign-In.
2. **Demo Fixture Fallbacks Across Hubs (when unauthenticated or when live API returns empty):**
   - `frontend/src/pages/CtHubPage.tsx` (CT Hub, Labtest Hub, Quiz Hub — imports `ctHubFixtures.ts`)
   - `frontend/src/pages/TermHubPage.tsx` (Term Hub — inline preview schedule fixtures)
   - `frontend/src/pages/CalendarPage.tsx` (Calendar Tab — imports `calendarFixtures.ts`)
   - `frontend/src/pages/MessagingPage.tsx` & `frontend/src/pages/UserProfilePage.tsx` (imports `messagingFixtures.ts`)
   - `frontend/src/hooks/useNotifications.ts` (imports `notificationFixtures.ts`)
   - `frontend/src/hooks/useCourseworkSource.ts` (Assignment & Presentation Hubs — `demoCourseworkSource.ts`)
   - `frontend/src/hooks/useProjectHubSource.ts` (Academic Project Hub — `demoProjectHubSource.ts`)
   - `frontend/src/pages/OpportunitiesPage.tsx`, `PlaygroundWorkspacePage.tsx`, `StudyCirclesPage.tsx`, `CampusPulsePage.tsx` (`demoCollabSource.ts`, `demoStudySource.ts`)
   - `frontend/src/pages/AdminConsolePage.tsx` & `frontend/src/pages/AccountPage.tsx`
   - **Recommended Production Behavior:** When `token` is absent in production (`!import.meta.env.DEV && import.meta.env.VITE_ENABLE_DEMO_MODE !== 'true'`), redirect protected routes cleanly to `/auth` (or render an empty state + Sign-In prompt) instead of loading mock fixture arrays.
   - **Verify:** Run `cd frontend && npm run typecheck && npm run test -- --run && npm run build` — all 39+ test suites (151+ tests) must remain 100% green!

### Step B — Wipe Any Test / Demo Rows from Production PostgreSQL (`kuetcord_db`)
Connect to Render PostgreSQL using the **External Database URL** from Render Dashboard → `kuetcord-postgres` → **Connections**:

```bash
psql "<RENDER_EXTERNAL_DATABASE_URL>"
```

Run this transaction to wipe **all user/application data** while preserving `flyway_schema_history` and the 5 canonical `roles` (`ROLE_STUDENT`, `ROLE_CR`, `ROLE_TEACHER`, `ROLE_MODERATOR`, `ROLE_ADMIN`):

```sql
BEGIN;

TRUNCATE TABLE
    outbox_events,
    notifications,
    notification_preferences,
    message_mentions,
    messages,
    conversation_read_states,
    conversation_members,
    conversations,
    community_bans,
    community_member_roles,
    community_roles,
    community_members,
    communities,
    ct_event_history,
    ct_events,
    term_final_entries,
    term_final_schedules,
    coursework_history,
    coursework_items,
    academic_project_history,
    academic_projects,
    course_follows,
    course_offerings,
    opportunity_playgrounds,
    opportunity_bookmarks,
    opportunities,
    project_tasks,
    project_milestones,
    project_decisions,
    playground_members,
    playgrounds,
    study_revision_items,
    study_resources,
    study_sessions,
    study_circle_members,
    study_circles,
    announcements,
    email_verification_tokens,
    auth_identities,
    user_roles,
    users
RESTART IDENTITY CASCADE;

-- Verify the 5 canonical system roles are still intact:
SELECT id, name FROM roles ORDER BY id;

COMMIT;
```

*(Table list checked against Flyway `V1`–`V21`: it covers every application table. If a later migration adds tables, run `\dt` in `psql` first to confirm the exact table list; NEVER truncate `flyway_schema_history` or `roles`.)*

---

## 4. Seeding the Default Production Admin Account

### Step 4.1 — Generate a Secure BCrypt (Cost 12) Password Hash Locally
KUETcord uses BCrypt with cost factor `12` (`PasswordService.BCRYPT_COST_FACTOR = 12`). Generate a hash for your chosen strong initial admin password **locally** (never commit the password or hash):

**Option 1 (Python `bcrypt`):**
```bash
python -c "import bcrypt; print(bcrypt.hashpw(b'YourStrongAdminPass!2026', bcrypt.gensalt(rounds=12)).decode())"
```

**Option 2 (Node.js `bcryptjs`, installed into a scratch folder outside the repo):**
```bash
mkdir -p /e/tools/bcrypt && cd /e/tools/bcrypt && npm i bcryptjs@2.4.3
node -e "console.log(require('bcryptjs').hashSync(process.argv[1], 12))" 'YourStrongAdminPass!2026'
```
*(Keep the password in single quotes: inside double quotes Bash treats `!` as history expansion.)*

Copy the resulting `$2b$12$...` (or `$2a$12$...`) hash.

### Step 4.2 — Insert the Default Pre-Verified `ROLE_ADMIN` Account in Production DB
Run in `psql "<RENDER_EXTERNAL_DATABASE_URL>"`:

```sql
BEGIN;

INSERT INTO users (
    email,
    password_hash,
    display_name,
    username,
    department,
    batch,
    year_term,
    status,
    email_verified_at,
    created_at,
    updated_at
)
VALUES (
    'admin@kuet.ac.bd',
    '<PASTE_BCRYPT_COST_12_HASH_HERE>',
    'KUETcord System Admin',
    'kuetcord_admin',
    'CSE',
    'Admin',
    NULL,
    'ACTIVE',
    NOW(),
    NOW(),
    NOW()
)
ON CONFLICT (email) DO UPDATE
SET password_hash = EXCLUDED.password_hash,
    status = 'ACTIVE',
    email_verified_at = COALESCE(users.email_verified_at, NOW()),
    updated_at = NOW();

INSERT INTO user_roles (user_id, role_id)
SELECT u.id, r.id
FROM users u
JOIN roles r ON r.name = 'ROLE_ADMIN'
WHERE u.email = 'admin@kuet.ac.bd'
ON CONFLICT DO NOTHING;

-- Verify admin account & role:
SELECT u.id, u.email, u.username, u.status, u.email_verified_at, r.name AS role
FROM users u
JOIN user_roles ur ON ur.user_id = u.id
JOIN roles r ON r.id = ur.role_id
WHERE u.email = 'admin@kuet.ac.bd';

COMMIT;
```

### Step 4.3 — First Login & Initial Campus Setup
1. Open `https://kuetcord.vercel.app/auth` and sign in with `admin@kuet.ac.bd` and your initial password.
2. Navigate to **`/account`** and verify profile details (rotate password immediately if sharing temporary credentials).
3. Navigate to **`/admin`** (Admin & Moderator Governance Console):
   - **Tab 1 — Courses:** Add real KUET courses (`CSE`, `EEE`, `ME`, `CE`, `ECE`, etc.) with `Year–Term` (`1-1`..`4-2`).
   - **Tab 2 — Teachers & Users:** Use **"Add Teacher Directly"** to provision real KUET faculty accounts (created immediately `ACTIVE` and pre-verified with `ROLE_TEACHER`), and promote Class Representatives (`ROLE_CR`) or Moderators (`ROLE_MODERATOR`).

---

## 5. Final Production Verification Checklist

Run the automated production smoke script from the repo root:
```bash
./tests/smoke/production_smoke.sh https://kuetcord-backend.onrender.com https://kuetcord.vercel.app
```

Verify every check passes:
- [ ] `GET https://kuetcord-backend.onrender.com/actuator/health` → `HTTP 200 {"status":"UP"}` (`db: PostgreSQL UP`)
- [ ] `GET https://kuetcord-backend.onrender.com/actuator/prometheus` → `HTTP 200` (contains `jvm_memory_used_bytes`)
- [ ] `OPTIONS https://kuetcord-backend.onrender.com/api/v1/auth/login` with `Origin: https://kuetcord.vercel.app` → `HTTP 200` with `Access-Control-Allow-Origin: https://kuetcord.vercel.app`
- [ ] `GET https://kuetcord-backend.onrender.com/api/v1/me` (no JWT) → `HTTP 401`
- [ ] All 12 Vercel SPA routes (`/`, `/auth`, `/ct-hub`, `/term-hub`, `/labtest-hub`, `/quiz-hub`, `/assignments`, `/presentations`, `/course-projects`, `/calendar`, `/chat`, `/account`) → `HTTP 200`
- [ ] Register a test `@stud.kuet.ac.bd` account → verify real Mailjet verification email arrives with `https://kuetcord.vercel.app/verify-email?token=...` link
- [ ] Sign in as `admin@kuet.ac.bd` → `/admin` loads cleanly with real production data (zero demo/mock records)
- [ ] *(Optional for Viva/Demo)* Add a free 5-minute [UptimeRobot](https://uptimerobot.com) HTTP monitor on `https://kuetcord-backend.onrender.com/actuator/health` to prevent Render's 15-minute idle spin-down.
