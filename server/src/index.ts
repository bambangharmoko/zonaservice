/* eslint-disable @typescript-eslint/no-explicit-any */
import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";
import { openapi } from "@elysiajs/openapi";
import { config } from "./config";
import { closeDb, sql, type Db } from "./db";
import { authRoutes } from "./routes/auth";
import { dbRoutes } from "./routes/db";
import { rpcRoutes } from "./routes/rpc";
import { storageRoutes, ensureUploadDirs, serveUpload } from "./routes/storage";
import { functionRoutes, runStaleReminder } from "./routes/functions";
import { cmsRoutes, promoteDueScheduledCms } from "./routes/cms";
import { seoRoutes } from "./routes/seo";
import { auditRoutes } from "./routes/audit";
import { emailLogRoutes } from "./routes/emailLogs";
import { processEmailQueue, purgeOldEmailLogs } from "./emailNotifications";
import { auditHooks, purgeOldAuditLogs } from "./audit";
import {
  handleClientMessage,
  registerRealtimeClient,
  resolveRealtimeUser,
  startDbListener,
  unregisterRealtimeClient,
} from "./realtime";

const allowedOrigins = config.appOrigin
  ? config.appOrigin.split(",").map((s) => s.trim()).filter(Boolean)
  : [];

const app = new Elysia()
  .use(
    cors({
      // Same-origin production needs no CORS headers; only explicit origins get credentialed CORS.
      origin: allowedOrigins.length > 0 ? allowedOrigins : false,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
      credentials: true,
    })
  )
  .use(
    openapi({
      path: "/docs",
      specPath: "/docs/json",
      provider: "scalar",
      documentation: {
        info: {
          title: "ZONTRA API",
          version: "1.0.0",
          description: "Self-hosted Bun + Elysia API backed by PostgreSQL (auth, data, storage, realtime, jobs).",
        },
        tags: [
          { name: "Auth" },
          { name: "Database" },
          { name: "RPC" },
          { name: "Storage" },
          { name: "Functions" },
          { name: "CMS" },
          { name: "Audit" },
          { name: "Email" },
          { name: "Ops" },
        ],
      },
    })
  )
  .use(auditHooks)
  .onError(({ code, error, set }: any) => {
    if (code === "NOT_FOUND") {
      set.status = 404;
      return { data: null, error: { message: "Endpoint tidak ditemukan", code: "NOT_FOUND", status: 404 } };
    }
    if (code === "VALIDATION") {
      set.status = 400;
      return { data: null, error: { message: "Parameter request tidak valid", code: "VALIDATION_ERROR", status: 400 } };
    }
    if (code === "PARSE") {
      set.status = 400;
      return { data: null, error: { message: "Format payload request tidak valid", code: "INVALID_BODY", status: 400 } };
    }
    console.error("[API] Unhandled error:", error);
    set.status = 500;
    return { data: null, error: { message: error?.message || "Internal server error", code: "INTERNAL_ERROR", status: 500 } };
  })
  .get("/api/v1/health", async () => {
    const [row] = await sql`SELECT 1 AS ok`;
    return { ok: row?.ok === 1, service: "zontra-api", timestamp: new Date().toISOString() };
  }, { detail: { tags: ["Ops"], summary: "Health check" } })
  .use(authRoutes)
  .use(dbRoutes)
  .use(rpcRoutes)
  .use(storageRoutes)
  .use(functionRoutes)
  .use(cmsRoutes)
  .use(seoRoutes)
  .use(auditRoutes)
  .use(emailLogRoutes)
  .get("/uploads/:bucket/*", ({ params, set }: any) => {
    return serveUpload(String(params.bucket || ""), String(params["*"] || ""), set);
  })
  .ws("/ws", {
    async open(ws: any) {
      const query = ws.data?.query || {};
      const token = query.token || null;
      const user = await resolveRealtimeUser(token);
      const client = {
        user,
        send: (data: string) => ws.send(data),
      };
      (ws as any).__zontraClient = client;
      registerRealtimeClient(client);
    },
    message(ws: any, message: unknown) {
      const client = (ws as any).__zontraClient;
      if (client) handleClientMessage(client, message);
    },
    close(ws: any) {
      const client = (ws as any).__zontraClient;
      if (client) unregisterRealtimeClient(client);
    },
  });

await ensureUploadDirs();
await startDbListener();

let schedulerTimer: ReturnType<typeof setTimeout> | null = null;
let cmsSchedulerTimer: ReturnType<typeof setTimeout> | null = null;
let auditSchedulerTimer: ReturnType<typeof setTimeout> | null = null;
let emailSchedulerTimer: ReturnType<typeof setTimeout> | null = null;
let schedulerStopped = false;
if (process.env.ENABLE_SCHEDULER !== "false") {
  const STALE_INTERVAL_MS = 15 * 60 * 1000;
  const CMS_INTERVAL_MS = 60 * 1000;
  const AUDIT_PURGE_INTERVAL_MS = 60 * 60 * 1000;
  const EMAIL_QUEUE_INTERVAL_MS = 15 * 1000;
  const runWithLock = async () => {
    try {
      await sql.begin(async (tx) => {
        const [lock] = await tx<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtext('zontra_stale_reminder')) AS locked`;
        if (!lock?.locked) return;
        const res = await runStaleReminder(tx as unknown as Db);
        if (res.stale_tickets > 0) console.info("[Scheduler] Stale reminder result:", res);
      });
    } catch (err) {
      console.error("[Scheduler] Stale reminder failed:", err);
    }
  };
  const runCmsPromote = async () => {
    try {
      await sql.begin(async (tx) => {
        const [lock] = await tx<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtext('zontra_cms_scheduler')) AS locked`;
        if (!lock?.locked) return;
        const res = await promoteDueScheduledCms(tx as unknown as Db);
        if (res.postsPromoted > 0 || res.landingItemsPromoted > 0) {
          console.info("[Scheduler] CMS scheduled publish:", res);
        }
      });
    } catch (err) {
      console.error("[Scheduler] CMS publish promotion failed:", err);
    }
  };
  const runAuditPurge = async () => {
    try {
      await sql.begin(async (tx) => {
        const [lock] = await tx<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtext('zontra_audit_retention')) AS locked`;
        if (!lock?.locked) return;
        let deleted = 0;
        for (let i = 0; i < 10; i += 1) {
          const count = await purgeOldAuditLogs(tx as unknown as Db, config.auditRetentionDays, 5000);
          deleted += count;
          if (count < 5000) break;
        }
        let emailDeleted = 0;
        for (let i = 0; i < 10; i += 1) {
          const count = await purgeOldEmailLogs(tx as unknown as Db, config.emailLogRetentionDays, 5000);
          emailDeleted += count;
          if (count < 5000) break;
        }
        if (deleted > 0 || emailDeleted > 0) {
          console.info("[Scheduler] Retention purge:", { audit_logs: deleted, email_logs: emailDeleted });
        }
      });
    } catch (err) {
      console.error("[Scheduler] Audit retention purge failed:", err);
    }
  };
  const scheduleStale = (delayMs: number) => {
    schedulerTimer = setTimeout(async () => {
      if (schedulerStopped) return;
      await runWithLock();
      if (!schedulerStopped) scheduleStale(STALE_INTERVAL_MS);
    }, delayMs);
  };
  const scheduleCms = (delayMs: number) => {
    cmsSchedulerTimer = setTimeout(async () => {
      if (schedulerStopped) return;
      await runCmsPromote();
      if (!schedulerStopped) scheduleCms(CMS_INTERVAL_MS);
    }, delayMs);
  };
  const scheduleAuditPurge = (delayMs: number) => {
    auditSchedulerTimer = setTimeout(async () => {
      if (schedulerStopped) return;
      await runAuditPurge();
      if (!schedulerStopped) scheduleAuditPurge(AUDIT_PURGE_INTERVAL_MS);
    }, delayMs);
  };
  const runEmailQueue = async () => {
    try {
      const res = await processEmailQueue(10);
      if (res.processed > 0) console.info("[Scheduler] Email queue:", res);
    } catch (err) {
      console.error("[Scheduler] Email queue failed:", err);
    }
  };
  const scheduleEmailQueue = (delayMs: number) => {
    emailSchedulerTimer = setTimeout(async () => {
      if (schedulerStopped) return;
      await runEmailQueue();
      if (!schedulerStopped) scheduleEmailQueue(EMAIL_QUEUE_INTERVAL_MS);
    }, delayMs);
  };
  scheduleStale(STALE_INTERVAL_MS);
  scheduleCms(CMS_INTERVAL_MS);
  scheduleAuditPurge(AUDIT_PURGE_INTERVAL_MS);
  scheduleEmailQueue(5_000);
}

const server = app.listen({ port: config.port, maxRequestBodySize: config.maxRequestBodySize });
console.info(`[API] ZONTRA API listening on http://localhost:${config.port}`);

const shutdown = async () => {
  schedulerStopped = true;
  if (schedulerTimer) clearTimeout(schedulerTimer);
  if (cmsSchedulerTimer) clearTimeout(cmsSchedulerTimer);
  if (auditSchedulerTimer) clearTimeout(auditSchedulerTimer);
  if (emailSchedulerTimer) clearTimeout(emailSchedulerTimer);
  await server.stop();
  await closeDb();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
