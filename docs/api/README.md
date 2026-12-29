# ZONTRA API Contract

Base URL (dev): `http://localhost:3001`; production is same-origin behind Caddy (`/api`, `/ws`, `/uploads`).
Scalar API Reference: `/docs` — OpenAPI JSON: `/docs/json`; machine-readable snapshot: [`openapi.json`](./openapi.json).

## Conventions
- Protected endpoints use `Authorization: Bearer <access_token>` (HS256 JWT, 1h by default).
- The rotating refresh token is stored only in the HttpOnly `zontra_refresh_token` cookie (`Path=/api/v1/auth`; `Secure` on HTTPS; `SameSite=Lax`). `/api/v1/auth/login` and `/api/v1/auth/refresh` set it; `/api/v1/auth/logout` clears it. Frontend fetches must use `credentials: "include"` (same-origin production and local dev with `VITE_API_URL`); responses never expose `refresh_token` in JSON. During a temporary migration window (`ALLOW_LEGACY_REFRESH_BODY=true`), a legacy `refresh_token` JSON body is also accepted on `/refresh` and `/logout`; leave it disabled after rollout.
- Success envelope: `{ "data": ..., "error": null }` (functions return their own JSON objects, e.g. `{ "ok": true, ... }`).
- Error envelope: `{ "data": null, "error": { "message": "..." , "code": "...", "status": 400, "details": "..." } }`.
- `POST /api/v1/auth/login` accepts `{ identifier, password }` where `identifier` is email or username.
- Self-registration is disabled: `POST /api/v1/auth/register` always returns `403 REGISTRATION_DISABLED`. Staff accounts are created by the Owner via `POST /api/v1/auth/users`.
- API request body limit: `MAX_REQUEST_BODY_BYTES` (default 12 MB); CMS text limits: title 200, subtitle/alt 500/300, landing body 20k, blog content_html/content_md 1 MB each, excerpt 2k, SEO description 1k, meta JSON 10k, settings JSON 50k.
- Roles: `owner`, `admin`, `technician`, `finance` (+ `pending`); unapproved users can only read their own profile/roles.
- Realtime WebSocket: `ws://<host>/ws?token=<access_token>` (token optional for public tracking/ads). Server pushes `{ type: "postgres_changes", table, eventType, new:{id}, old:{id} }` and relays client `{ type: "broadcast", channel, event, payload }`.
- Audit logs: every non-GET `/api/v1/*` request is recorded (except noisy `/api/v1/health`, plus `OPTIONS`/`HEAD`); GET requests are recorded only when a caller (user id or client IP) exceeds 5 requests within 10 seconds (`spam: true`, `request_count`). Passwords, tokens, OTPs, secrets, auth headers/cookies and similar fields are recursively redacted (`[REDACTED]`), and large/nested payloads are truncated before insert. Audit write failures never affect API responses. Logs older than `AUDIT_RETENTION_DAYS` (default 180) are purged hourly by the scheduler.

## Endpoint Summary

### Auth
| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| POST | `/api/v1/auth/register` | public | `{ email, username, full_name, password }` | Always `403 REGISTRATION_DISABLED` (self-registration disabled) |
| POST | `/api/v1/auth/users` | owner | `{ email, username, full_name, password, role }` (`role`: owner/admin/technician/finance) | `201 { data: { user, needsApproval: false } }`; 400 validation; 409 duplicate email/username |
| POST | `/api/v1/auth/login` | public | `{ identifier, password }` | Sets HttpOnly refresh cookie; returns `{ data: { session } }` (no `refresh_token` field); 401 invalid credentials; 429 rate limited |
| POST | `/api/v1/auth/refresh` | public (cookie) | HttpOnly refresh cookie; legacy `{ refresh_token }` body accepted | Rotates cookie and returns `{ data: { session } }` (no `refresh_token` field); 401 invalid/expired clears cookie |
| POST | `/api/v1/auth/logout` | optional (cookie/bearer) | HttpOnly refresh cookie; legacy `{ refresh_token }` body accepted | Revokes refresh token, clears cookie, returns `{ data: { success: true } }` |
| POST | `/api/v1/auth/password` | bearer | `{ password }` (min 8) | `{ data: { success: true } }` |
| GET | `/api/v1/auth/me` | bearer | — | `{ data: { user, profile, roles } }` |

### Database compatibility layer
`POST /api/v1/db/:table/query` — body `DbQueryRequest` (`action`: select/insert/update/delete/upsert; optional `select`, `filters`, `orders`, `limit`, `single`, `values`, `onConflict`, `returning`).
- Filters are parameterized: `eq, neq, gt, gte, lt, lte, like, ilike, in, is, not_is, contains` plus `{ "or": "col.ilike.%x%,col2.eq.y" }`.
- Server enforces table allowlist and RBAC (replaces RLS):
  - Anonymous SELECT: `public_ads` (active only), `public_service_updates`.
  - Staff (approved owner/admin/technician/finance): internal tables.
  - `notifications`: always forced to `user_id = current user`.
  - `user_roles` writes, `service_orders`/`internal_notes` deletes, `profiles` deletes: Owner only.
  - `public_ads` writes: Owner/Admin/Finance.
  - Owner/Finance only: `finance_employees`, `finance_payroll_entries`, `finance_invoices`, `finance_invoice_items`, `finance_expenses`; updates to `finance_stock_logs`; deletes of `finance_products`/`finance_stock_logs`. Staff may read/insert `finance_products` & `finance_stock_logs`; staff manage `finance_quotations(+items)`, `finance_delivery_orders`, `finance_settings`.
  - `profiles` updates: self or Owner (`force self` filter for non-owners).
  - `public_service_updates` writes: server/system only.
- `single()` returns 406 `PGRST116` for 0 or >1 rows; `maybeSingle()` returns null for 0 rows.
- Unique violations return 409; invalid identifier/operator returns 400.

### RPC
`POST /api/v1/rpc/:name` with named SQL args. Whitelisted:
- Public: `lookup_login_email`, `get_public_order_by_ticket`, `get_public_orders_by_phone`, `get_public_orders_by_search`, `get_public_updates_by_ticket`, `get_public_photos_by_ticket`, `verify_customer_approval_token`, `submit_customer_ticket_decision`, `increment_public_ad_metric`.
- `get_public_orders_by_search(_query)` matches ticket code (case-insensitive exact, e.g. `G26028`), phone/WhatsApp number (normalized `0`/`62` prefix and non-digits ignored), or email (case-insensitive exact). Returns public summary rows (same columns as `get_public_orders_by_phone`, newest first, max 50).
- Staff: `get_staff_identities`, `search_customers`, `upsert_saved_customer`.
- Owner/Finance: `sync_and_list_finance_employees`.
- Owner: `owner_promote_user_role`, `update_closed_ticket_warranty`.
Table-returning functions return arrays; scalar/composite single-row functions return the scalar/object.

### Storage
| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/api/v1/storage/:bucket/:path` | approved staff | multipart field `file`; buckets `unit-photos`, `ads-banners`, `cms-media`; images only; max 5MB; stores under `UPLOAD_DIR` |
| POST | `/api/v1/storage/:bucket/remove` | approved staff | `{ paths: string[] }` |
| GET | `/api/v1/storage/:bucket/list?prefix=...` | approved staff | returns `[{ name, fullPath }]` |
| GET | `/uploads/:bucket/:path` | public | serves uploaded files |

### Built-in CMS Studio (`/api/v1/cms`)
Public read endpoints include `Cache-Control: public, max-age=60, stale-while-revalidate=300` and return only `published` items or `scheduled` items whose `published_at <= NOW()`. All `/admin/*` endpoints require an approved Bearer JWT with role `owner` or `admin` (`401` unauthenticated, `403` forbidden).

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/api/v1/cms/public/landing` | public | Returns `{ settings, storeInfo, navLinks, workflowCards, faqs, featuredServices, costGuides }` |
| GET | `/api/v1/cms/public/blog` | public | Query `?page=1&limit=9&category=<slug>&q=<term>`; returns `{ items, total, page, limit, categories }` |
| GET | `/api/v1/cms/public/blog/:slug` | public | Single published/due-scheduled post (`404` otherwise) |
| GET | `/api/v1/cms/admin/overview` | owner/admin | Counts by status (`draft`, `scheduled`, `published`, `archived`), upcoming scheduled queue, recent revisions |
| GET / PUT | `/api/v1/cms/admin/settings/:key` | owner/admin | Singleton keys: `landing_settings`, `store_info`; PUT records revision |
| GET / POST | `/api/v1/cms/admin/landing-items` | owner/admin | Optional `?section=nav_link\|workflow_card\|faq\|featured_service\|cost_guide`; POST creates item + revision (`409` duplicate slug) |
| PATCH / DELETE | `/api/v1/cms/admin/landing-items/:id` | owner/admin | Update item (+ revision) or delete (also deletes its revisions) |
| POST | `/api/v1/cms/admin/reorder` | owner/admin | `{ target: "landing_items" \| "blog_categories", section?, ids: uuid[] }` — atomic single-transaction reorder |
| GET / POST | `/api/v1/cms/admin/blog/posts` | owner/admin | List (filter `status`, `category_id`, `q`) or create post (`400` if `scheduled` lacks `published_at`, `409` duplicate slug) |
| GET / PATCH / DELETE | `/api/v1/cms/admin/blog/posts/:id` | owner/admin | Single post read, update (+ HTML sanitization, reading time, revision), or delete (also deletes its revisions) |
| GET / POST / PATCH / DELETE | `/api/v1/cms/admin/blog/categories` | owner/admin | Blog taxonomy CRUD |
| GET / POST | `/api/v1/cms/admin/media` | owner/admin | List (`folder`, `q`) or upload `multipart/form-data` (`file` required + optional `thumb`, `alt_text`, `folder`, `width`, `height`; magic-byte validated JPEG/PNG/WebP max 5MB) |
| PATCH / DELETE | `/api/v1/cms/admin/media/:id` | owner/admin | Update `alt_text` or delete DB row + disk files (`409 MEDIA_IN_USE` if still referenced by blog/landing/settings) |
| GET | `/api/v1/cms/admin/revisions` | owner/admin | Query `?entity_type=site_setting\|landing_item\|blog_post&entity_id=...` (metadata only, no snapshot). Retention: newest revision always kept, plus older revisions up to 50 count or 8MB cumulative snapshot size per entity. |
| GET | `/api/v1/cms/admin/revisions/:id` | owner/admin | Fetch one revision including `snapshot` (use when a revision is selected in UI) |
| POST | `/api/v1/cms/admin/revisions/:id/restore` | owner/admin | Restores entity snapshot in 1 transaction & logs new revision |

### Functions
| Name | Auth | Body | Behavior |
|---|---|---|---|
| `send-otp` | mostly public; `confirm-email`/`delete-user` Owner | `{ action: request\|verify\|reset-password\|confirm-email\|delete-user, purpose, email, otp_code, new_password, userId }` | OTP hashed with `md5('super-computer-otp:'+code)`, 10 min TTL, 5 attempts, max 5 requests/15 min, sends OTP email via configured SMTP (e.g. Stalwart) or Resend fallback to `OWNER_AUTH_EMAIL` |
| `create-service-order` | approved Owner/Admin | order fields + `unit_checks`, `saved_customer_id`, `warranty_linked_ticket_id`, `assigned_technician` | inserts order + initial `service_updates`; idempotent on same `order_id` by same user |
| `notify-staff-update` | approved staff | `{ action: "stale_reminder", order_id, updated_by }` or `{ user_ids, title, message, order_id, target_url }` | inserts in-app notifications (no push/FCM) |
| `cron-stale-reminder` | approved staff | `{}` | scans 24h/72h stale orders, inserts notifications, returns `{ ok, stale_tickets, technicians_notified, notifications_created }`; also runs in-process every 15 min with advisory lock |

### Audit (`/api/v1/audit-logs`)
| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/api/v1/audit-logs` | owner | Query `page` (1–10000, default 1), `limit` (1–100, default 25), `method` (`GET`/`POST`/`PUT`/`PATCH`/`DELETE`), `q`/`path` (max 200 chars), `user_id` (UUID), `status` (100–599), `spam` (`true`/`false`), `from`, `to` (ISO timestamps; `from <= to`). Invalid values return `400` (`BAD_REQUEST` from handler, `VALIDATION_ERROR` from Elysia schema). Returns `{ data: { items, total, page, limit }, error: null }`, newest first (tie-breaker `id DESC`); items include sanitized `query`, `params`, `request_body` and `spam`/`request_count` metadata. Admin UI: **Audit Logs** (`/dashboard/audit-logs`, Owner only). |

### Email Logs (`/api/v1/email-logs`)
Customer ticket-progress emails are enqueued automatically by DB trigger on every `service_orders.status` change. If `customer_email` is empty the log is marked `skipped`; failed/skipped deliveries can be retried from the ticket detail page (retry resolves the current `service_orders.customer_email` when recipient was empty). Old email logs are purged hourly beyond `EMAIL_LOG_RETENTION_DAYS` (default 180).

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/api/v1/email-logs` | approved staff | Query `order_id` (UUID, optional), `limit` (1–100, default 50). Returns `{ data: { items }, error: null }` newest first with recipient, status key, subject, status (`pending/sending/sent/failed/skipped`), provider, attempts, last_error, timestamps. |
| POST | `/api/v1/email-logs/:id/retry` | approved staff | Re-sends a failed/skipped log via configured SMTP/Resend; returns updated log. `409 EMAIL_NOT_RETRYABLE` if pending/sending/sent; `404` if not found. |

### Ops
`GET /api/v1/health` → `{ ok, service, timestamp }`.
`GET /sitemap.xml` → public XML sitemap generated from landing `/`, `/blog`, and all published/due-scheduled CMS blog posts using `PUBLIC_SITE_URL`.
