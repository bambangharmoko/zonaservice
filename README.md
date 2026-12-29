# 🖥️ Zona Service App — ZONTRA

Sistem Informasi Manajemen Servis & Pelacakan Tiket realtime untuk Zona Service Balikpapan, berjalan sepenuhnya di atas stack open-source sendiri: **React (Bun + Vite)** + **Bun + Elysia API** + **PostgreSQL**.

## Fitur Utama

- **Multi-role dashboard**: Owner, Admin, Teknisi, Finance (+ approval akun pending oleh Owner).
- **Manajemen tiket servis**: pembuatan tiket, penugasan teknisi, diagnosa, estimasi, approval pelanggan via token, alur status (`Diterima → Diagnosa → Menunggu Persetujuan Pelanggan / Menunggu Sparepart → Perbaikan → Selesai → Siap diAmbil → Close/Cancelled`), catatan internal, foto unit.
- **Tracking publik realtime** (`/track/:ticketId`) dan pencarian langsung di landing page menggunakan kode tiket (contoh `F26001`), nomor WhatsApp, atau email terdaftar; rincian riwayat servis tampil dalam modal (desktop) atau bottom sheet (mobile) tanpa pindah halaman.
- **Peringatan tiket tertunda** (SLA 24 jam, 72 jam untuk menunggu sparepart) + scheduler otomatis.
- **PWA** (dapat diinstal di PC/Android/iOS) dengan caching Workbox.
- **Notifikasi in-app realtime** (WebSocket + tabel `notifications`). Push notification/FCM dan fitur AI chat telah dihapus.
- **Modul keuangan**: Ringkasan Keuangan, POS/dokumen (invoice, struk, surat jalan, quotation), stok barang, pengeluaran, gaji & karyawan, laporan/export Excel.
- **Manajemen pelanggan, iklan publik, laporan, user management**.
- **Audit Logs** (Owner): semua aksi non-GET `/api/v1/*` tercatat (kecuali `/api/v1/health`, `OPTIONS`, `HEAD`); request GET dicatat hanya jika pemanggil (user id atau IP) melebihi 5 request dalam 10 detik. Password, token, OTP, header auth, dan field sensitif lain disensor sebelum disimpan; retensi default 180 hari (`AUDIT_RETENTION_DAYS`).

## Teknologi

- **Frontend:** React 18, TypeScript, Vite (runtime Bun), Tailwind CSS, shadcn/ui, React Query, React Hook Form + Zod.
- **Backend:** Bun 1.2 + Elysia (`server/`), JWT (`jose`), bcryptjs, TypeBox validation, Scalar OpenAPI docs.
- **Database:** PostgreSQL 17 dengan migrasi SQL di `db/migrations/`.
- **Realtime:** Elysia WebSocket + PostgreSQL `LISTEN/NOTIFY`.
- **Storage:** volume lokal `/uploads` (`unit-photos`, `ads-banners`).
- **Email OTP:** SMTP (Stalwart) dengan fallback Resend.
- **Deploy:** Docker/Podman Compose (PostgreSQL + API + Caddy) dengan pemisahan origin: landing/tracking (`zonaservice.id`) dan dashboard admin (`dashboard.zonaservice.id`).

## Menjalankan Lokal

```bash
bun install

# 1. PostgreSQL + migrasi (contoh lokal)
for f in db/migrations/*.sql; do psql -d zontra -v ON_ERROR_STOP=1 -f "$f"; done

# 2. API (terminal 1)
cd server && DATABASE_URL=postgres://postgres@localhost:5432/zontra JWT_SECRET=dev bun run dev

# 3. Frontend (terminal 2, root)
# pastikan .env berisi VITE_API_URL=http://localhost:3001
bun run dev          # landing + tracking publik -> http://localhost:8080
# terminal 3 (opsional, untuk admin dashboard terpisah) -> http://localhost:8081
bun run dev:admin
```

Di production/dev terpisah, halaman publik (`/`) tidak memiliki route dashboard; link `Login Staff` dan akses `/dashboard/*` diarahkan ke origin admin (`dashboard.<domain>` / port `8089`).

Perintah lain:
- `bun run build` — build SPA + service worker
- `bun run test` — test frontend (Vitest)
- `bun --cwd server test` — test backend (Bun test)
- `bun run test:e2e` — E2E Playwright (butuh API + frontend dev server berjalan; lihat di bawah)
- `bun --cwd server typecheck`
- `bun run lint`

### E2E (Playwright)
Jalankan API + frontend dev server (public `8080`, admin `8081`, API `3001`), lalu:
```bash
bun run test:e2e
# atau override URL / browser:
E2E_PUBLIC_URL=http://localhost:8080 E2E_ADMIN_URL=http://localhost:8081 E2E_BROWSER_CHANNEL=chrome bun run test:e2e
```
Tanpa `E2E_BROWSER_CHANNEL`, Playwright memakai Chromium bawaan (jalankan `bunx playwright install chromium` bila belum ada). Test mencakup landing publik, login Owner + tambah user, buat tiket servis + upload foto + tracking publik, publikasi blog CMS, dan upload media CMS.

## Manajemen Akun Staff
Pendaftaran mandiri (`/register`) dinonaktifkan. Owner menambah akun staff (langsung approved) melalui menu **Kelola User → Tambah User**, termasuk memilih role (owner/admin/technician/finance).

## Akun Owner Default (Seed)
Migrasi `db/migrations/0003_seed_default_owner.sql` membuat akun Owner terverifikasi:
- Email / username: `08harismu@gmail.com` / `superadmin`
- Password: `SuperSecret2027!!`

Segera ganti password setelah login pertama. Untuk database yang sudah berjalan, terapkan migrasi baru:
```bash
podman compose run --rm migrate
# atau lokal: psql -d zontra -v ON_ERROR_STOP=1 -f db/migrations/0003_seed_default_owner.sql
```

## Deploy dengan Docker Compose / Podman
```bash
cp .env.example .env   # isi POSTGRES_PASSWORD, JWT_SECRET, SMTP_HOST/USER/PASS (atau RESEND_API_KEY)
podman compose up -d --build
# atau: docker compose up -d --build
```
Dua port (bind ke `127.0.0.1`):
- Landing + tracking publik: `http://localhost:8088` → `zonaservice.id`
- Admin dashboard: `http://localhost:8089` → `dashboard.zonaservice.id`

Panduan lengkap Raspberry Pi + Cloudflare Tunnel (tanpa IP publik): [`docs/cloudflare-tunnel.md`](./docs/cloudflare-tunnel.md). Lihat juga [`docs/architecture.md`](./docs/architecture.md) untuk runbook, environment variable, backup, dan migrasi data.

## Dokumentasi
- [`docs/api/README.md`](./docs/api/README.md) — kontrak API (auth, database query layer, RPC, storage, functions).
- [`docs/api/openapi.json`](./docs/api/openapi.json) — OpenAPI (Scalar UI di `/docs`, JSON di `/docs/json`).
- [`docs/architecture.md`](./docs/architecture.md) — arsitektur, RBAC, deployment, migrasi data.
- [`docs/cloudflare-tunnel.md`](./docs/cloudflare-tunnel.md) — panduan Cloudflare Tunnel di Raspberry Pi untuk `zonaservice.id` dan `dashboard.zonaservice.id`.
