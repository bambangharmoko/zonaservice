# ZONTRA Architecture (Self-hosted Bun + Elysia + PostgreSQL)

## Overview
- **Frontend:** React 18 + Vite + TypeScript + Tailwind + shadcn/ui, PWA via Workbox (`src/sw.ts`), run with **Bun** (`bun --bun vite`).
- **Backend:** **Bun + Elysia** (`server/`) on port `3001`.
- **Database:** plain **PostgreSQL 17** (`db/migrations/0001_baseline.sql` … `0012_email_logs_retention_index.sql`).
- **API client:** `src/integrations/api/client.ts` replaces `@supabase/supabase-js`; provides auth, table-query compatibility builder, RPC, storage, server functions, and a WebSocket channel-compatible realtime client.
- **Storage:** local disk volume (`UPLOAD_DIR`), buckets `unit-photos`, `ads-banners`, and `cms-media`, served under `/uploads/*`.
- **Built-in CMS Studio:** Zero-extra-container CMS inside the Admin dashboard (`/dashboard/cms/*`, Owner/Admin only) using 6 PostgreSQL tables (`cms_site_settings`, `cms_landing_items`, `cms_blog_categories`, `cms_blog_posts`, `cms_media`, `cms_revisions` from `db/migrations/0004_cms_module.sql` & `0005_seed_cms_landing.sql`). Includes Tiptap WYSIWYG ↔ Markdown dual editor, `@dnd-kit` drag-to-reorder, client-side Canvas WebP crop/resize (0% server image CPU spike), Draft/Scheduled/Published/Archived lifecycle (60s advisory-locked promoter tick), and revision history with 1-click rollback. Public landing page hydrates from `/api/v1/cms/public/landing` with instant fallback to `landingData.ts`; public blog renders at `/blog` and `/blog/:slug` with DOMPurify sanitization. Public tracking search (`get_public_orders_by_search`) resolves ticket code, normalized phone/WhatsApp, or email inline; ticket detail/riwayat opens in a Dialog (desktop) or Drawer bottom sheet (mobile) without navigating.
- **Audit trail:** global Elysia request/response lifecycle hooks (`server/src/audit.ts`) write to `audit_logs` (`0006_audit_logs.sql`). Every non-GET `/api/v1/*` request is recorded with actor, roles, method, path/route, status, duration, IP/user-agent, and sanitized query/params/body (noisy `/api/v1/health`, `OPTIONS`, and `HEAD` are skipped). GET requests use a per-caller (user id or client IP) sliding window (10s), bounded to 5,000 tracked callers; only requests after the 5th in the window are recorded with `spam = true`. Audit writes resolve the actor and insert in one statement so deleted-user tokens still produce rows with `user_id = NULL`; logs are purged hourly beyond `AUDIT_RETENTION_DAYS` (default 180). Sensitive keys (password/token/OTP/secret/auth/cookie etc.) are recursively redacted and payloads bounded before insert. Audit failures are caught and never break API responses. Owner UI/API: `GET /api/v1/audit-logs` and `/dashboard/audit-logs`.
- **Realtime:** `ws://<host>/ws` Elysia WebSocket gateway + PostgreSQL `LISTEN/NOTIFY` on channel `zontra_events`.
- **Auth session:** HS256 access token (1h) in the Authorization header; rotating refresh token stored in HttpOnly `zontra_refresh_token` cookie (`Path=/api/v1/auth`, `SameSite=Lax`, `Secure` on HTTPS). Public-site staff hint is a non-sensitive `zontra_staff_session` cookie only for `/track/:ticketId` → admin redirect. Frontend requests use `credentials: "include"` so app/browser reopens can refresh silently.
- **Notifications:** in-app only (`notifications` table + websocket). FCM/push and Gemini AI chat/training were removed. OTP email and customer ticket-progress notifications use SMTP (Stalwart) when `SMTP_HOST` is set, with Resend as fallback. Ticket status changes enqueue rows in `email_logs` via DB trigger; an in-process worker sends pending emails every 15s, recovers stale `sending` rows, purges logs beyond `EMAIL_LOG_RETENTION_DAYS` (default 180), and staff can retry failed/skipped deliveries from the ticket detail page.
- **Deployment:** Docker/Podman Compose (`db`, `migrate`, `api`, `web` Caddy) on a single server, two origins/ports: **guest** `:8088` (`dist/index.html` + landing/tracking) and **admin** `:8089` (`dist/admin.html` + `/login`, `/dashboard/*`). Production domains: `zonaservice.id` -> `8088`, `dashboard.zonaservice.id` -> `8089` (see `docs/cloudflare-tunnel.md`).

```mermaid
flowchart LR
  SPA[React SPA/PWA on Bun] -->|HTTPS /api/v1 Bearer JWT| API[Elysia API on Bun]
  SPA <-->|WSS /ws| API
  API -->|postgres.js + SET LOCAL app.user_id| PG[(PostgreSQL 17)]
  API -->|local volume| FS[/uploads unit-photos & ads-banners/]
  API -->|OTP email SMTP/Resend| MAIL[Stalwart SMTP / Resend fallback]
  PG -->|LISTEN zontra_events| API
  CRON[In-process scheduler 15m + advisory lock] --> API
  CADDY[Caddy] --> SPA
  CADDY --> API
```

## Authorization & DB invariants
- API route/table permissions in `server/src/permissions.ts` replace Supabase RLS.
- Existing business triggers/functions in the baseline use `public.current_user_id()`, which reads `current_setting('app.user_id', true)`. Every authenticated API transaction calls `SELECT set_config('app.user_id', $1, true)`.
- Public functions (`get_public_*`, `verify_customer_approval_token`, `submit_customer_ticket_decision`, `increment_public_ad_metric`, `lookup_login_email`) run without a user context.
- Removed from baseline: `ai_settings`, `staff_push_tokens`, `customer_push_tokens`, all RLS policies/grants, storage/realtime/auth schema dependencies, `pg_net`/webhook triggers.
- Added: `users` (replaces `auth.users`, bcrypt `password_hash` compatible with GoTrue hashes), `refresh_tokens` (hashed rotating refresh tokens), `0002_realtime_notify.sql` triggers.

## Environment variables
See `.env.example`:
- Frontend: `VITE_API_URL` (empty for same-origin production), optional `VITE_ADMIN_URL`, `VITE_ADMIN_PORT` (local dev default `8081`), `VITE_PUBLIC_URL` (optional override for public tracking links; otherwise derived as `zonaservice.id`/port `8080`).
- API: `DATABASE_URL`, `PORT`, `JWT_SECRET`, `UPLOAD_DIR`, `APP_ORIGIN` (comma-separated CORS origins; empty = same-origin, no cross-origin CORS), `OWNER_AUTH_EMAIL`, `SMTP_HOST`, `SMTP_PORT` (default 587), `SMTP_SECURE`, `SMTP_REQUIRE_TLS`, `SMTP_REJECT_UNAUTHORIZED`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `RESEND_API_KEY`, `RESEND_FROM`, `MAX_REQUEST_BODY_BYTES` (default 12 MB), `PUBLIC_SITE_URL` (default `https://zonaservice.id`, used for canonical URLs and `/sitemap.xml`), `ENABLE_SCHEDULER`, `AUDIT_RETENTION_DAYS` (default 180, minimum 1), `ALLOW_LEGACY_REFRESH_BODY` (default `false`; temporary migration flag for pre-cookie refresh tokens), `EMAIL_LOG_RETENTION_DAYS` (default 180, minimum 1).
- Compose: `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `WEB_PORT` (8088), `ADMIN_PORT` (8089).

## Local development (no Docker)
```bash
# 1. Start PostgreSQL (any local instance) and apply migrations
for f in db/migrations/*.sql; do psql -d zontra -v ON_ERROR_STOP=1 -f "$f"; done
# 2. API
cd server && DATABASE_URL=postgres://postgres@localhost:5432/zontra JWT_SECRET=dev bun run dev
# 3. Frontend (root, with .env VITE_API_URL=http://localhost:3001)
#    Public site (landing/tracking) -> http://localhost:8080
bun run dev
#    Admin dashboard (login/dashboard) -> http://localhost:8081 (separate terminal)
bun run dev:admin
```
Local dev defaults: public app redirects admin links to `http://localhost:8081` (`VITE_ADMIN_PORT`, default `8081`); override with `VITE_ADMIN_URL` if needed.
Scalar API Reference: `http://localhost:3001/docs` (OpenAPI JSON: `/docs/json`).

## Production (Docker Compose / Podman Compose)
```bash
cp .env.example .env   # set strong POSTGRES_PASSWORD, JWT_SECRET, SMTP_* (or RESEND_API_KEY), optional WEB_PORT
# Docker:
docker compose up -d --build
# Podman (macOS: ensure `podman machine start` first):
podman compose up -d --build
```
`migrate` applies `db/migrations/*.sql` in order (including `0003_seed_default_owner.sql`, which seeds Owner `08harismu@gmail.com` / `SuperSecret2027!!` — change the password after first login); uploads and Postgres data live in named volumes (`zontra_uploads`, `zontra_pgdata`). Web ports are bound to `127.0.0.1`:
- Guest landing/tracking: `${WEB_PORT:-8088}` -> http://localhost:8088
- Admin dashboard: `${ADMIN_PORT:-8089}` -> http://localhost:8089

For Raspberry Pi + Cloudflare Tunnel (no public IP, `zonaservice.id` + `dashboard.zonaservice.id`), follow [`cloudflare-tunnel.md`](./cloudflare-tunnel.md). On Linux with SELinux, append `:Z` to the `./db/migrations:/migrations:ro` bind mount if permission denied.

If `service_completed_successfully` / build behaves differently with a compose provider, run migrations explicitly then start the rest:
```bash
podman compose run --rm migrate
podman compose up -d api web
```

If Stalwart (or another mail server) runs in a separate Podman network named `mailnet`, the `api` service already joins it as an external network (`docker-compose.yml`). Ensure the network exists before recreating:
```bash
podman network create mailnet  # only if not created yet
podman compose up -d --force-recreate api
podman exec zonaservice_api_1 getent hosts stalwart
```

Backups:
```bash
docker compose exec db pg_dump -U $POSTGRES_USER $POSTGRES_DB > backup.sql
docker run --rm -v zontra_uploads:/data -v "$PWD":/backup alpine tar czf /backup/uploads.tgz -C /data .
# or with podman: podman exec ... / podman run ...
```

## Data migration from Supabase
1. Freeze writes (maintenance window). Take a final snapshot/backup.
2. Create a target database and apply `db/migrations`.
3. Run the migration script:
```bash
SOURCE_DATABASE_URL="postgres://...supabase..." \
TARGET_DATABASE_URL="postgres://...target..." \
SUPABASE_URL="https://<project>.supabase.co" \
SUPABASE_SERVICE_ROLE_KEY="..." \
UPLOAD_DIR=./uploads \
bun scripts/migrate-from-supabase.ts --dry-run
# then without --dry-run (add --replace if target is empty/seed only)
```
The script copies `auth.users` → `users`, copies all 21 retained public tables (skips OTP, AI, push tokens), rewrites Supabase Storage URLs to `/uploads/...`, and downloads `unit-photos`/`ads-banners` when Storage credentials are provided. Requires a superuser/owner connection for `session_replication_role = replica` (the Compose `zontra` user is a superuser).
4. Verify row counts, login with migrated passwords (GoTrue bcrypt hashes stay compatible via bcryptjs; if a hash fails, use Forgot Password OTP), sample ticket, photo URL fetch.
5. Switch env and deploy; rollback = keep Supabase snapshot read-only until verification passes.

## Future email notifications hook
`notifications` stores in-app notifications; `notify-staff-update` and `cron-stale-reminder` create rows and realtime events. OTP email is sent via `SMTP_HOST` (Stalwart) when configured, otherwise Resend fallback (`RESEND_API_KEY`); no push/FCM code remains.
