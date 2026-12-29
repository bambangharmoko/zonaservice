import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { config } from "./config";
import { sql, withUserContext, type Db } from "./db";
import { buildRefreshTokenCookie } from "./authCookies";

const secret = new TextEncoder().encode(config.jwtSecret);

export type StaffRole = "owner" | "admin" | "technician" | "finance" | "pending" | "customer";
export const STAFF_ROLES: StaffRole[] = ["owner", "admin", "technician", "finance"];

export interface AuthUser {
  id: string;
  email: string;
  username: string | null;
  roles: StaffRole[];
  isApproved: boolean;
  full_name?: string | null;
}

export interface PublicSessionUser {
  id: string;
  email: string;
  user_metadata: Record<string, unknown>;
  aud: string;
  role: string;
  app_metadata: Record<string, unknown>;
}

export interface SessionPayload {
  access_token: string;
  token_type: "bearer";
  expires_in: number;
  expires_at: number;
  user: PublicSessionUser;
}

export interface IssuedSession extends SessionPayload {
  refresh_token: string;
}

export function toSessionResponse(session: IssuedSession): SessionPayload {
  const { refresh_token: _refreshToken, ...payload } = session;
  return payload;
}

export function buildSessionCookieAndBody(issued: IssuedSession, request: Request) {
  return {
    setCookie: buildRefreshTokenCookie(issued.refresh_token, request),
    body: { data: { session: toSessionResponse(issued) }, error: null },
  };
}

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string) {
  if (!hash) return false;
  try {
    return await bcrypt.compare(password, hash);
  } catch {
    return false;
  }
}

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function hashOtp(code: string) {
  // Kept compatible with existing public.hash_otp SQL function
  return createHash("md5").update(`super-computer-otp:${code}`).digest("hex");
}

export async function signAccessToken(userId: string) {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + config.accessTokenTtlSeconds;
  const token = await new SignJWT({ sub: userId, role: "authenticated" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(now)
    .setExpirationTime(exp)
    .sign(secret);
  return { token, exp };
}

export async function verifyAccessToken(token: string): Promise<{ id: string } | null> {
  try {
    const { payload } = await jwtVerify(token, secret);
    if (typeof payload.sub !== "string") return null;
    return { id: payload.sub };
  } catch {
    return null;
  }
}

export function getBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization") || request.headers.get("Authorization") || "";
  if (!header.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice(7).trim();
  return token || null;
}

export async function getUserById(db: Db, userId: string): Promise<AuthUser | null> {
  const [user] = await db<
    { id: string; email: string; username: string | null; full_name: string | null; is_approved: boolean | null }[]
  >`
    SELECT u.id, u.email, u.username, p.full_name, p.is_approved
    FROM public.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    WHERE u.id = ${userId}
    LIMIT 1
  `;
  if (!user) return null;
  const roles = await db<{ role: StaffRole }[]>`
    SELECT role FROM public.user_roles WHERE user_id = ${userId}
  `;
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    full_name: user.full_name,
    isApproved: user.is_approved === true,
    roles: roles.map((r) => r.role),
  };
}

export async function getAuthUser(request: Request): Promise<AuthUser | null> {
  const token = getBearerToken(request);
  if (!token) return null;
  const verified = await verifyAccessToken(token);
  if (!verified) return null;
  return getUserById(sql, verified.id);
}

export function isApprovedStaff(user: AuthUser | null): boolean {
  return Boolean(user && user.isApproved && user.roles.some((r) => STAFF_ROLES.includes(r)));
}

export function hasAnyRole(user: AuthUser | null, roles: StaffRole[]) {
  return Boolean(user && roles.some((r) => user.roles.includes(r)));
}

export async function createSession(db: Db, userId: string, email: string, metadata: Record<string, unknown> = {}): Promise<IssuedSession> {
  const { token: accessToken, exp } = await signAccessToken(userId);
  const refreshToken = randomBytes(48).toString("base64url");
  const expiresAt = new Date(Date.now() + config.refreshTokenTtlSeconds * 1000);
  await db`
    INSERT INTO public.refresh_tokens (id, user_id, token_hash, expires_at)
    VALUES (${randomUUID()}, ${userId}, ${sha256(refreshToken)}, ${expiresAt.toISOString()})
  `;
  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: "bearer",
    expires_in: config.accessTokenTtlSeconds,
    expires_at: exp,
    user: {
      id: userId,
      email,
      user_metadata: metadata,
      aud: "authenticated",
      role: "authenticated",
      app_metadata: { provider: "email" },
    },
  };
}

export async function rotateRefreshToken(db: Db, refreshToken: string) {
  const tokenHash = sha256(refreshToken);
  return withUserContext(null, async (tx) => {
    const [row] = await tx<{ id: string; user_id: string; expires_at: string; revoked_at: string | null }[]>`
      SELECT id, user_id, expires_at, revoked_at
      FROM public.refresh_tokens
      WHERE token_hash = ${tokenHash}
      LIMIT 1
      FOR UPDATE
    `;
    if (!row || row.revoked_at || new Date(row.expires_at).getTime() <= Date.now()) return null;
    await tx`UPDATE public.refresh_tokens SET revoked_at = NOW() WHERE id = ${row.id}`;
    const [user] = await tx<{ id: string; email: string; raw_user_meta_data: Record<string, unknown> | null }[]>`
      SELECT id, email, raw_user_meta_data FROM public.users WHERE id = ${row.user_id} LIMIT 1
    `;
    if (!user) return null;
    return createSession(tx as unknown as Db, user.id, user.email, user.raw_user_meta_data || {});
  });
}

export async function revokeRefreshToken(db: Db, refreshToken: string) {
  const tokenHash = sha256(refreshToken);
  await db`UPDATE public.refresh_tokens SET revoked_at = NOW() WHERE token_hash = ${tokenHash} AND revoked_at IS NULL`;
}


export function toPublicUser(user: AuthUser): PublicSessionUser {
  return {
    id: user.id,
    email: user.email,
    user_metadata: { full_name: user.full_name, username: user.username },
    aud: "authenticated",
    role: "authenticated",
    app_metadata: { provider: "email" },
  };
}
