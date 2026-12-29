/* eslint-disable @typescript-eslint/no-explicit-any */
import { Elysia, t } from "elysia";
import { randomUUID } from "node:crypto";
import {
  createSession,
  getAuthUser,
  getBearerToken,
  getUserById,
  hasAnyRole,
  hashPassword,
  revokeRefreshToken,
  buildSessionCookieAndBody,
  rotateRefreshToken,
  verifyAccessToken,
  verifyPassword,
} from "../auth";
import {
  buildClearRefreshTokenCookie,
  getCookieValue,
  REFRESH_TOKEN_COOKIE,
} from "../authCookies";
import { config } from "../config";
import { sql, withUserContext } from "../db";
import { checkRateLimit, clearRateLimit, clientKey } from "../rateLimit";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function badRequest(message: string, code = "BAD_REQUEST") {
  return { status: 400, body: { data: null, error: { message, code, status: 400 } } };
}

export const authRoutes = new Elysia()
  .post(
    "/api/v1/auth/register",
    async ({ set }: any) => {
      set.status = 403;
      return {
        data: null,
        error: {
          message: "Pendaftaran mandiri dinonaktifkan. Akun staff dibuat oleh Owner melalui menu Kelola User.",
          code: "REGISTRATION_DISABLED",
          status: 403,
        },
      };
    },
    { body: t.Any(), detail: { tags: ["Auth"], summary: "Self-registration is disabled (Owner creates accounts)" } }
  )
  .post(
    "/api/v1/auth/users",
    async ({ body, request, set }: any) => {
      try {
        const actor = await getAuthUser(request);
        if (!actor) {
          set.status = 401;
          return { data: null, error: { message: "Sesi login tidak ditemukan", code: "UNAUTHENTICATED", status: 401 } };
        }
        if (!actor.isApproved || !hasAnyRole(actor, ["owner"])) {
          set.status = 403;
          return { data: null, error: { message: "Hanya Owner yang dapat menambah akun staff", code: "FORBIDDEN", status: 403 } };
        }
        const email = String(body?.email || "").trim().toLowerCase();
        const username = String(body?.username || "").trim().toLowerCase();
        const fullName = String(body?.full_name || "").trim();
        const password = typeof body?.password === "string" ? body.password : "";
        const role = String(body?.role || "").toLowerCase();
        if (!EMAIL_RE.test(email)) {
          set.status = 400;
          return { data: null, error: { message: "Format email tidak valid", code: "INVALID_EMAIL", status: 400 } };
        }
        if (!username || !/^[a-z0-9_.-]{3,40}$/.test(username)) {
          set.status = 400;
          return { data: null, error: { message: "Username tidak valid (3-40 karakter)", code: "INVALID_USERNAME", status: 400 } };
        }
        if (!fullName) {
          set.status = 400;
          return { data: null, error: { message: "Nama lengkap wajib diisi", code: "INVALID_NAME", status: 400 } };
        }
        if (password.length < 8) {
          set.status = 400;
          return { data: null, error: { message: "Password minimal 8 karakter", code: "weak_password", status: 400 } };
        }
        if (!["owner", "admin", "technician", "finance"].includes(role)) {
          set.status = 400;
          return { data: null, error: { message: "Role tidak valid", code: "INVALID_ROLE", status: 400 } };
        }
        const result = await withUserContext(actor.id, async (tx) => {
          const [existingEmail] = await tx`SELECT id FROM public.users WHERE lower(email) = ${email} LIMIT 1`;
          if (existingEmail) {
            return { error: { message: "Email sudah terdaftar", code: "user_already_exists", status: 409 } };
          }
          const [existingUsername] = await tx`
            SELECT id FROM public.profiles WHERE lower(username) = ${username}
            UNION
            SELECT id FROM public.users WHERE lower(username) = ${username}
            LIMIT 1
          `;
          if (existingUsername) {
            return { error: { message: "Username sudah digunakan", code: "DUPLICATE_USER", status: 409 } };
          }
          const userId = randomUUID();
          const passwordHash = await hashPassword(password);
          await tx`
            INSERT INTO public.users (id, email, username, password_hash, email_confirmed_at, raw_user_meta_data)
            VALUES (${userId}, ${email}, ${username}, ${passwordHash}, NOW(), ${sql.json({ full_name: fullName, username })})
          `;
          await tx`
            INSERT INTO public.profiles (id, full_name, email, is_approved, requested_role, username)
            VALUES (${userId}, ${fullName}, ${email}, TRUE, ${role}::public.app_role, ${username})
          `;
          await tx`
            INSERT INTO public.user_roles (user_id, role)
            VALUES (${userId}, ${role}::public.app_role)
            ON CONFLICT (user_id, role) DO NOTHING
          `;
          return { data: { user: { id: userId, email, username, full_name: fullName, role }, needsApproval: false } };
        });
        if ("error" in result && result.error) {
          set.status = result.error.status;
          return { data: null, error: result.error };
        }
        set.status = 201;
        return { data: (result as any).data, error: null };
      } catch (err: any) {
        set.status = err?.code === "23505" ? 409 : 400;
        return {
          data: null,
          error: { message: err?.message || "Gagal membuat akun", code: err?.code || "CREATE_USER_ERROR", status: set.status },
        };
      }
    },
    { body: t.Any(), detail: { tags: ["Auth"], summary: "Owner creates an approved staff account" } }
  )
  .post(
    "/api/v1/auth/login",
    async ({ body, request, set }: any) => {
      try {
        const identifier = String(body?.identifier ?? body?.email ?? "").trim().toLowerCase();
        const password = typeof body?.password === "string" ? body.password : "";
        if (!identifier || !password) {
          set.status = 400;
          return { data: null, error: { message: "Email/username dan password wajib diisi", code: "BAD_REQUEST", status: 400 } };
        }
        const loginKey = `login:${clientKey(request)}:${identifier}`;
        const loginLimit = checkRateLimit(loginKey, 10, 15 * 60_000);
        if (!loginLimit.allowed) {
          set.status = 429;
          return {
            data: null,
            error: {
              message: `Terlalu banyak percobaan login. Coba lagi dalam ${loginLimit.retryAfterSeconds} detik.`,
              code: "RATE_LIMITED",
              status: 429,
            },
          };
        }
        const [row] = await sql<
          { id: string; email: string; username: string | null; password_hash: string; raw_user_meta_data: Record<string, unknown> | null }[]
        >`
          SELECT u.id, u.email, u.username, u.password_hash, u.raw_user_meta_data
          FROM public.users u
          LEFT JOIN public.profiles p ON p.id = u.id
          WHERE lower(u.email) = ${identifier}
             OR lower(u.username) = ${identifier}
             OR lower(p.username) = ${identifier}
          LIMIT 1
        `;
        const valid = row ? await verifyPassword(password, row.password_hash) : false;
        if (!row || !valid) {
          set.status = 401;
          return { data: null, error: { message: "Invalid login credentials", code: "invalid_credentials", status: 401 } };
        }
        clearRateLimit(loginKey);
        const metadata = {
          full_name: row.raw_user_meta_data?.full_name ?? null,
          username: row.username,
        };
        const issued = await withUserContext(null, (tx) => createSession(tx as any, row.id, row.email, metadata));
        const response = buildSessionCookieAndBody(issued, request);
        set.headers["set-cookie"] = response.setCookie;
        return response.body;
      } catch (err: any) {
        set.status = 400;
        return { data: null, error: { message: err?.message || "Gagal login", code: err?.code || "LOGIN_ERROR", status: 400 } };
      }
    },
    { body: t.Any(), detail: { tags: ["Auth"], summary: "Login with email or username" } }
  )
  .post(
    "/api/v1/auth/refresh",
    async ({ body, request, set }: any) => {
      // Cookie is the primary transport; body fallback supports legacy sessions migrating to HttpOnly cookies.
      const cookieToken = getCookieValue(request, REFRESH_TOKEN_COOKIE);
      const bodyToken = config.allowLegacyRefreshBody && typeof body?.refresh_token === "string"
        ? body.refresh_token
        : "";
      if (bodyToken && !cookieToken) {
        console.warn("[Auth] Legacy refresh_token body used; migrate client to HttpOnly cookie");
      }
      const refreshToken = cookieToken || bodyToken;
      if (!refreshToken) {
        set.status = 400;
        return { data: null, error: { message: "refresh token tidak ditemukan", code: "BAD_REQUEST", status: 400 } };
      }
      try {
        const issued = await rotateRefreshToken(sql as any, refreshToken);
        if (!issued) {
          set.headers["set-cookie"] = buildClearRefreshTokenCookie(request);
          set.status = 401;
          return { data: null, error: { message: "Refresh token tidak valid atau kedaluwarsa", code: "INVALID_REFRESH", status: 401 } };
        }
        const response = buildSessionCookieAndBody(issued, request);
        set.headers["set-cookie"] = response.setCookie;
        return response.body;
      } catch (err: any) {
        set.headers["set-cookie"] = buildClearRefreshTokenCookie(request);
        set.status = 401;
        return { data: null, error: { message: err?.message || "Gagal refresh sesi", code: "REFRESH_ERROR", status: 401 } };
      }
    },
    { body: t.Any(), detail: { tags: ["Auth"], summary: "Rotate refresh token cookie and issue new session" } }
  )
  .post(
    "/api/v1/auth/logout",
    async ({ body, request, set }: any) => {
      const cookieToken = getCookieValue(request, REFRESH_TOKEN_COOKIE);
      const bodyToken = config.allowLegacyRefreshBody && typeof body?.refresh_token === "string"
        ? body.refresh_token
        : "";
      const refreshToken = cookieToken || bodyToken;
      if (refreshToken) await revokeRefreshToken(sql as any, refreshToken).catch(() => {});
      const token = getBearerToken(request);
      if (token) {
        // Access tokens are stateless; revoking refresh tokens is the server-side logout guarantee.
        await verifyAccessToken(token).catch(() => null);
      }
      set.headers["set-cookie"] = buildClearRefreshTokenCookie(request);
      return { data: { success: true }, error: null };
    },
    { body: t.Any(), detail: { tags: ["Auth"], summary: "Logout (revoke refresh token and clear HttpOnly cookie)" } }
  )
  .post(
    "/api/v1/auth/password",
    async ({ body, request, set }: any) => {
      const user = await getAuthUser(request);
      if (!user) {
        set.status = 401;
        return { data: null, error: { message: "Sesi login tidak ditemukan", code: "UNAUTHENTICATED", status: 401 } };
      }
      const password = typeof body?.password === "string" ? body.password : "";
      if (password.length < 8) {
        set.status = 400;
        return { data: null, error: { message: "Password minimal 8 karakter", code: "weak_password", status: 400 } };
      }
      const hash = await hashPassword(password);
      await withUserContext(user.id, async (tx) => {
        await tx`UPDATE public.users SET password_hash = ${hash}, updated_at = NOW() WHERE id = ${user.id}`;
      });
      return { data: { success: true }, error: null };
    },
    { body: t.Any(), detail: { tags: ["Auth"], summary: "Change own password" } }
  )
  .get(
    "/api/v1/auth/me",
    async ({ request, set }: any) => {
      const user = await getAuthUser(request);
      if (!user) {
        set.status = 401;
        return { data: null, error: { message: "Sesi login tidak ditemukan", code: "UNAUTHENTICATED", status: 401 } };
      }
      const profile = await sql`
        SELECT id, full_name, email, is_approved, requested_role, username
        FROM public.profiles WHERE id = ${user.id} LIMIT 1
      `;
      return {
        data: {
          user: {
            id: user.id,
            email: user.email,
            user_metadata: { full_name: user.full_name ?? null, username: user.username },
          },
          profile: profile[0] ?? null,
          roles: user.roles,
        },
        error: null,
      };
    },
    { detail: { tags: ["Auth"], summary: "Get current authenticated user, profile and roles" } }
  );
