# Cloudflare Tunnel Guide — Raspberry Pi (No Public IP)

This guide explains how to expose the separated ZONTRA apps from a Raspberry Pi using **Cloudflare Tunnel** (`cloudflared`):

| Domain | App | Local port | Routes |
|---|---|---:|---|
| `zonaservice.id` (and `www`) | Guest landing + service tracking / customer approval | `8088` | `/`, `/track/:ticketId` |
| `dashboard.zonaservice.id` | Admin dashboard (login, orders, finance, etc.) | `8089` | `/login`, `/dashboard/*` |

Both ports also proxy `/api/*`, `/uploads/*`, and `/ws` to the Bun + Elysia API. No Cloudflare configuration is applied by this repository — the commands below are for you to run on your own machine.

> **Why two ports?** `Caddyfile` serves `dist/index.html` on `:8088` (public app router) and `dist/admin.html` on `:8089` (admin app router). The public app has no `/dashboard` route and redirects staff-only URLs to the admin domain. The admin app still requires a valid staff session via API JWT; guests cannot open dashboard data.

---

## 1. Deploy the app on the Raspberry Pi

Requirements: Podman (arm64), Podman Compose provider, and the repository checked out on the Pi.

```bash
cd /path/to/zonaservice
cp .env.example .env
nano .env
```

Set at least:

```env
POSTGRES_PASSWORD=change-this-strong-password
JWT_SECRET=change-this-long-random-secret
OWNER_AUTH_EMAIL=you@example.com
SMTP_HOST=stalwart-or-pi-host       # Stalwart/SMTP server
SMTP_PORT=587
SMTP_SECURE=false
SMTP_REQUIRE_TLS=true
SMTP_USER=no-reply@zonaservice.id
SMTP_PASS=change-me
SMTP_FROM=ZONTRA - Zona Service <no-reply@zonaservice.id>
# RESEND_API_KEY=re_xxxxxxxxx       # fallback only if SMTP_HOST is empty
WEB_PORT=8088
ADMIN_PORT=8089
# Leave VITE_API_URL empty for production builds (same-origin API)
VITE_API_URL=
```

The Compose `web` service binds both ports to **127.0.0.1 only**:

```yaml
ports:
  - "127.0.0.1:${WEB_PORT:-8088}:8088"   # guest
  - "127.0.0.1:${ADMIN_PORT:-8089}:8089" # admin
```

Start the stack:

```bash
podman compose up -d --build
podman compose ps
podman compose logs -f api
```

Verify locally on the Pi:

```bash
curl -I http://localhost:8088
curl -I http://localhost:8089
curl -s http://localhost:8088/api/v1/health
curl -s http://localhost:8089/api/v1/health
```

For rootless Podman on Raspberry Pi OS, enable lingering so the user services survive logout/reboot:

```bash
loginctl enable-linger "$USER"
```

If migrations fail on a first run due to a compose provider quirk:

```bash
podman compose run --rm migrate
podman compose up -d api web
```

On Linux with SELinux, add `,Z` to the bind mount `./db/migrations:/migrations:ro,Z` in `docker-compose.yml` if the migrate container cannot read the files.

---

## 2. Install `cloudflared` on the Raspberry Pi (arm64)

```bash
sudo mkdir -p --mode=0755 /usr/share/keyrings
curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg \
  | sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' \
  | sudo tee /etc/apt/sources.list.d/cloudflared.list
sudo apt update
sudo apt install -y cloudflared
cloudflared --version
```

(`cloudflared` is also available as a static arm64 binary from GitHub Releases if you prefer not to add the apt repo.)

---

## 3. Create the tunnel and route DNS

The domain `zonaservice.id` must be active on Cloudflare DNS (nameservers pointed to Cloudflare).

```bash
cloudflared tunnel login
cloudflared tunnel create zonaservice
```

Note the tunnel **UUID** printed by `create`. Credentials are saved to `~/.cloudflared/<UUID>.json`.

Create DNS routes (Cloudflare handles proxied CNAMEs + TLS automatically):

```bash
cloudflared tunnel route dns zonaservice zonaservice.id
cloudflared tunnel route dns zonaservice www.zonaservice.id
cloudflared tunnel route dns zonaservice dashboard.zonaservice.id
```

---

## 4. Tunnel configuration

Create `~/.cloudflared/config.yml`:

```yaml
tunnel: zonaservice
credentials-file: /home/pi/.cloudflared/<TUNNEL_UUID>.json

ingress:
  - hostname: zonaservice.id
    service: http://127.0.0.1:8088
  - hostname: www.zonaservice.id
    service: http://127.0.0.1:8088
  - hostname: dashboard.zonaservice.id
    service: http://127.0.0.1:8089
  - service: http_status:404
```

Replace `/home/pi` with your actual home directory and `<TUNNEL_UUID>` with the UUID from step 3. Keep the catch-all `http_status:404` as the last rule.

Quick foreground test (optional):

```bash
cloudflared --config ~/.cloudflared/config.yml tunnel run
```

---

## 5. Run `cloudflared` as a systemd service

```bash
sudo mkdir -p /etc/cloudflared
sudo cp ~/.cloudflared/config.yml /etc/cloudflared/config.yml
sudo cp ~/.cloudflared/<TUNNEL_UUID>.json /etc/cloudflared/
sudo chmod 600 /etc/cloudflared/<TUNNEL_UUID>.json
# Fix the credentials-file path inside /etc/cloudflared/config.yml to /etc/cloudflared/<TUNNEL_UUID>.json
sudo cloudflared --config /etc/cloudflared/config.yml service install
sudo systemctl enable --now cloudflared
sudo systemctl status cloudflared --no-pager
```

Useful logs:

```bash
journalctl -u cloudflared -f
```

> Alternatively, create a token-managed tunnel in the Cloudflare Dashboard (Zero Trust → Networks → Tunnels) and run `sudo cloudflared service install <TUNNEL_TOKEN>`, then add the three Public Hostnames in the dashboard UI mapping to `http://localhost:8088` and `http://localhost:8089`.

---

## 6. Verify from outside your network

```bash
curl -I https://zonaservice.id
curl -I https://www.zonaservice.id
curl -I https://dashboard.zonaservice.id
curl -s https://zonaservice.id/api/v1/health
curl -s https://dashboard.zonaservice.id/api/v1/health
```

Manual browser checks:

1. Open `https://zonaservice.id` → landing page renders; `/dashboard` redirects to `https://dashboard.zonaservice.id/dashboard`, which redirects to the login page until authenticated.
2. Open `https://dashboard.zonaservice.id` → `/login` page (or `/dashboard` if already logged in on that origin).
3. Login with the seeded Owner (`08harismu@gmail.com` / `SuperSecret2027!!`) and immediately change the password.
4. Check public tracking at `https://zonaservice.id/track/<TICKET_NUMBER>`.
5. Realtime updates: open dashboard and another browser tab on admin domain; changes should arrive via `wss://dashboard.zonaservice.id/ws`.

### Expected behavior after domain split
- Browser **sessionStorage/localStorage is per origin**. Logging in on `dashboard.zonaservice.id` does not log you in on `zonaservice.id`; this is expected and isolates guest traffic from staff sessions.
- On `zonaservice.id`, `/login`, `/dashboard/*`, and `/ads` redirect to the corresponding `dashboard.zonaservice.id` URL. Self-registration (`/register`) is disabled; staff accounts are created by Owner via **Kelola User**.
- PWA installs are separate per origin (guest PWA vs dashboard PWA) if both are installed.

---

## 7. Security hardening checklist

- **Do not port-forward** `8088`/`8089` on your router. They are bound to `127.0.0.1`; only `cloudflared` reaches them.
- Put **Cloudflare Access** in front of `dashboard.zonaservice.id` (Zero Trust → Access → Applications → Add self-hosted application → hostname `dashboard.zonaservice.id` → policy allowing only your staff emails). This adds an extra login wall before the app login.
- Keep `.env` readable only by your user (`chmod 600 .env`), and never commit it.
- Change the seeded Owner password after first login; consider changing the seeded account email too.
- Back up PostgreSQL and uploads regularly:
  ```bash
  podman compose exec db pg_dump -U zontra zontra > backup-$(date +%F).sql
  podman run --rm -v zontra_uploads:/data -v "$PWD":/backup alpine tar czf /backup/uploads-$(date +%F).tgz -C /data .
  ```
- Cloudflare caching: add a Cache Rule to **bypass cache** for `/api/*`, `/uploads/*`, `/ws` and `/docs*` if you notice stale responses. WebSockets are proxied automatically by Cloudflare.

---

## 8. Troubleshooting

| Symptom | Check |
|---|---|
| `502 Bad Gateway` / Cloudflare error 1033 | `podman compose ps`; confirm `api` and `web` are up and `curl http://127.0.0.1:8088` works on the Pi |
| Tunnel connects but domain 404s | Verify ingress hostnames and `cloudflared tunnel route dns` commands; check `journalctl -u cloudflared -f` |
| Dashboard redirects to login repeatedly | Login is only accepted on `dashboard.zonaservice.id`; use that domain, check browser clock, and verify `JWT_SECRET` hasn't changed |
| Admin domain shows landing page | You're hitting port `8088` — use `https://dashboard.zonaservice.id` mapped to `8089` |
| Public domain shows dashboard | You're hitting port `8089` — use `https://zonaservice.id` mapped to `8088` |
| OTP email fails | Set `SMTP_HOST`/`SMTP_USER`/`SMTP_PASS`/`SMTP_FROM` (or `RESEND_API_KEY` fallback) in `.env`, restart `api` (`podman compose up -d --force-recreate api`), and check `podman compose logs api` |
| Uploads fail / 403 | Only approved staff can upload; check JWT session and `UPLOAD_DIR` volume permissions |
| Migration did not run | `podman compose run --rm migrate`; check `public.schema_migrations` in Postgres |

---

## 9. Updating later

```bash
cd /path/to/zonaservice
git pull
podman compose up -d --build
```

`migrate` runs new SQL files in `db/migrations/` (tracked in `schema_migrations`) before the API starts. `cloudflared` stays running; no tunnel changes are needed unless you add a new domain/port.
