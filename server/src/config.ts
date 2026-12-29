export const config = {
  port: Number(process.env.PORT || 3001),
  databaseUrl: process.env.DATABASE_URL || "postgres://postgres@localhost:5432/zontra",
  jwtSecret: process.env.JWT_SECRET || "dev-jwt-secret-change-me",
  accessTokenTtlSeconds: Number(process.env.ACCESS_TOKEN_TTL_SECONDS || 60 * 60),
  refreshTokenTtlSeconds: Number(process.env.REFRESH_TOKEN_TTL_SECONDS || 60 * 60 * 24 * 30),
  uploadDir: process.env.UPLOAD_DIR || "./uploads",
  appOrigin: process.env.APP_ORIGIN || "",
  resendApiKey: process.env.RESEND_API_KEY || "",
  ownerAuthEmail: process.env.OWNER_AUTH_EMAIL || "bambanghrmko@gmail.com",
  resendFrom: process.env.RESEND_FROM || "ZONTRA - Zona Service <onboarding@resend.dev>",
  smtpHost: (process.env.SMTP_HOST || "").trim(),
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpSecure:
    process.env.SMTP_SECURE !== undefined
      ? process.env.SMTP_SECURE === "true"
      : Number(process.env.SMTP_PORT || 587) === 465,
  smtpRequireTls: process.env.SMTP_REQUIRE_TLS !== "false",
  smtpRejectUnauthorized: process.env.SMTP_REJECT_UNAUTHORIZED !== "false",
  smtpUser: process.env.SMTP_USER || "",
  smtpPass: process.env.SMTP_PASS || "",
  smtpFrom:
    process.env.SMTP_FROM ||
    process.env.RESEND_FROM ||
    "ZONTRA - Zona Service <no-reply@zonaservice.id>",
  maxRequestBodySize: Number(process.env.MAX_REQUEST_BODY_BYTES || 12 * 1024 * 1024),
  publicSiteUrl: (process.env.PUBLIC_SITE_URL || "https://zonaservice.id").replace(/\/+$/, ""),
  auditRetentionDays: Math.max(1, Math.floor(Number(process.env.AUDIT_RETENTION_DAYS) || 180)),
  emailLogRetentionDays: Math.max(1, Math.floor(Number(process.env.EMAIL_LOG_RETENTION_DAYS) || 180)),
  allowLegacyRefreshBody: process.env.ALLOW_LEGACY_REFRESH_BODY === "true",
};

export const API_PATHS = {
  health: "/api/v1/health",
  auth: "/api/v1/auth",
  db: "/api/v1/db",
  rpc: "/api/v1/rpc",
  storage: "/api/v1/storage",
  functions: "/api/v1/functions",
  ws: "/ws",
  uploads: "/uploads",
};
