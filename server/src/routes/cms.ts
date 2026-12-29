/* eslint-disable @typescript-eslint/no-explicit-any */
import { Elysia, t } from "elysia";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { getAuthUser, hasAnyRole, isApprovedStaff, type AuthUser } from "../auth";
import { config } from "../config";
import { sql, type Db } from "../db";
import { detectImageFormat, mimeForImageFormat } from "../imageValidation";
import {
  estimateReadingMinutes,
  isValidUuid,
  sanitizeCmsHtml,
  sanitizeCmsUrl,
  sanitizeFolderName,
  slugify,
  validatePublishLifecycle,
} from "../cmsSanitize";
import {
  MAX_ALT_LEN,
  MAX_AUTHOR_LEN,
  MAX_BODY_LEN,
  MAX_CATEGORY_DESC_LEN,
  MAX_CATEGORY_NAME_LEN,
  MAX_CHANGE_SUMMARY_LEN,
  MAX_CONTENT_LEN,
  MAX_EXCERPT_LEN,
  MAX_META_BYTES,
  MAX_SEO_DESC_LEN,
  MAX_SEO_TITLE_LEN,
  MAX_SETTINGS_BYTES,
  MAX_SUBTITLE_LEN,
  MAX_TAG_LEN,
  MAX_TITLE_LEN,
  MAX_URL_LEN,
  lengthError,
} from "../cmsValidation";

const CMS_ALLOWED_SECTIONS = new Set([
  "nav_link",
  "workflow_card",
  "faq",
  "featured_service",
  "cost_guide",
]);
const CMS_ALLOWED_SETTINGS = new Set(["landing_settings", "store_info"]);
const CMS_ALLOWED_ENTITY_TYPES = new Set(["site_setting", "landing_item", "blog_post"]);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_REVISIONS_PER_ENTITY = 50;
const MAX_REORDER_ITEMS = 500;
const MAX_ADMIN_POSTS_LIMIT = 200;
const MAX_REVISION_STORAGE_BYTES_PER_ENTITY = 8 * 1024 * 1024;
function errorResponse(set: any, status: number, code: string, message: string) {
  set.status = status;
  return { data: null, error: { message, code, status } };
}

function isUniqueViolation(err: any): boolean {
  return err?.code === "23505";
}

function isSlugConflict(err: any): boolean {
  if (!isUniqueViolation(err)) return false;
  const constraint = String(err?.constraint_name || err?.constraint || "").toLowerCase();
  if (!constraint) return true;
  return constraint.includes("slug");
}

async function requireCmsEditor(
  request: Request,
  set: any
): Promise<{ user: AuthUser; error: null } | { user: null; error: ReturnType<typeof errorResponse> }> {
  const user = await getAuthUser(request);
  if (!user) {
    return { user: null, error: errorResponse(set, 401, "UNAUTHENTICATED", "Sesi login tidak ditemukan") };
  }
  if (!isApprovedStaff(user) || !hasAnyRole(user, ["owner", "admin"])) {
    return { user: null, error: errorResponse(set, 403, "CMS_FORBIDDEN", "Hanya Owner/Admin yang dapat mengelola CMS") };
  }
  return { user, error: null };
}

async function recordRevision(
  tx: Db,
  params: {
    entityType: "site_setting" | "landing_item" | "blog_post";
    entityId: string;
    snapshot: Record<string, unknown>;
    summary?: string;
    userId: string;
  }
) {
  // Serialize version numbering per entity within the transaction to prevent concurrent 23505 collisions.
  const lockKey = `cms_rev:${params.entityType}:${params.entityId}`;
  await tx`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

  const [maxRow] = await tx<{ next_ver: number }[]>`
    SELECT COALESCE(MAX(version_number), 0)::int + 1 AS next_ver
    FROM public.cms_revisions
    WHERE entity_type = ${params.entityType} AND entity_id = ${params.entityId}
  `;
  const nextVer = maxRow?.next_ver ?? 1;
  await tx`
    INSERT INTO public.cms_revisions (entity_type, entity_id, version_number, snapshot, change_summary, created_by)
    VALUES (
      ${params.entityType},
      ${params.entityId},
      ${nextVer},
      ${tx.json(params.snapshot as any)},
      ${params.summary || null},
      ${params.userId}
    )
  `;
  // Keep the newest revision plus older revisions up to both the count limit (50)
  // and a per-entity byte budget so large blog HTML/Markdown snapshots cannot grow unbounded.
  await tx`
    WITH ranked AS (
      SELECT
        id,
        ROW_NUMBER() OVER (ORDER BY version_number DESC) AS rn,
        SUM(pg_column_size(snapshot)) OVER (
          ORDER BY version_number DESC ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        ) AS cumulative_bytes
      FROM public.cms_revisions
      WHERE entity_type = ${params.entityType} AND entity_id = ${params.entityId}
    )
    DELETE FROM public.cms_revisions r
    USING ranked
    WHERE r.id = ranked.id
      AND ranked.rn > 1
      AND (
        ranked.rn > ${MAX_REVISIONS_PER_ENTITY}
        OR ranked.cumulative_bytes > ${MAX_REVISION_STORAGE_BYTES_PER_ENTITY}
      )
  `;
  return nextVer;
}

/**
 * Promotes scheduled CMS blog posts and landing items whose published_at <= NOW().
 * Safe to call repeatedly inside an advisory-locked scheduler tick.
 */
export async function promoteDueScheduledCms(db: Db = sql as unknown as Db): Promise<{
  postsPromoted: number;
  landingItemsPromoted: number;
}> {
  const posts = await db<{ id: string }[]>`
    UPDATE public.cms_blog_posts
    SET status = 'published', updated_at = NOW()
    WHERE status = 'scheduled' AND published_at IS NOT NULL AND published_at <= NOW()
    RETURNING id
  `;
  const landing = await db<{ id: string }[]>`
    UPDATE public.cms_landing_items
    SET status = 'published', updated_at = NOW()
    WHERE status = 'scheduled' AND published_at IS NOT NULL AND published_at <= NOW()
    RETURNING id
  `;
  return {
    postsPromoted: posts.length,
    landingItemsPromoted: landing.length,
  };
}

function mapLandingRow(row: any) {
  return {
    id: row.id,
    section: row.section,
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle ?? null,
    body: row.body ?? null,
    image_url: row.image_url ?? null,
    image_alt: row.image_alt ?? null,
    meta: row.meta && typeof row.meta === "object" ? row.meta : {},
    sort_order: Number(row.sort_order ?? 0),
    status: row.status,
    published_at: row.published_at ?? null,
    updated_at: row.updated_at,
  };
}

export const cmsRoutes = new Elysia({ prefix: "/api/v1/cms" })
  // ─── PUBLIC READ-ONLY ROUTES ──────────────────────────────────────────
  .get(
    "/public/landing",
    async ({ set }: any) => {
      set.headers["cache-control"] = "public, max-age=60, stale-while-revalidate=300";
      const [settingsRows, itemRows] = await Promise.all([
        sql<{ key: string; data: Record<string, unknown> }[]>`
          SELECT key, data FROM public.cms_site_settings
          WHERE key IN ('landing_settings', 'store_info')
        `,
        sql<any[]>`
          SELECT id, section, slug, title, subtitle, body, image_url, image_alt, meta, sort_order, status, published_at, updated_at
          FROM public.cms_landing_items
          WHERE (status = 'published' OR (status = 'scheduled' AND published_at IS NOT NULL AND published_at <= NOW()))
          ORDER BY sort_order ASC, created_at ASC
        `,
      ]);

      const settingsMap = new Map(settingsRows.map((r) => [r.key, r.data || {}]));
      const grouped = {
        navLinks: [] as any[],
        workflowCards: [] as any[],
        faqs: [] as any[],
        featuredServices: [] as any[],
        costGuides: [] as any[],
      };

      for (const row of itemRows) {
        const mapped = mapLandingRow(row);
        if (row.section === "nav_link") grouped.navLinks.push(mapped);
        else if (row.section === "workflow_card") grouped.workflowCards.push(mapped);
        else if (row.section === "faq") grouped.faqs.push(mapped);
        else if (row.section === "featured_service") grouped.featuredServices.push(mapped);
        else if (row.section === "cost_guide") grouped.costGuides.push(mapped);
      }

      return {
        data: {
          settings: settingsMap.get("landing_settings") || {},
          storeInfo: settingsMap.get("store_info") || {},
          ...grouped,
        },
        error: null,
      };
    },
    { detail: { tags: ["CMS"], summary: "Fetch published landing page content" } }
  )
  .get(
    "/public/blog",
    async ({ query, set }: any) => {
      set.headers["cache-control"] = "public, max-age=60, stale-while-revalidate=300";
      const page = Math.max(1, Number.parseInt(String(query?.page || "1"), 10) || 1);
      const limit = Math.min(50, Math.max(1, Number.parseInt(String(query?.limit || "9"), 10) || 9));
      const offset = (page - 1) * limit;
      const categorySlug = String(query?.category || "").trim();
      const search = String(query?.q || "").trim();

      const likeSearch = search ? `%${search}%` : null;

      const [items, countRows, categories] = await Promise.all([
        sql<any[]>`
          SELECT
            p.id, p.title, p.slug, p.excerpt, p.cover_image_url, p.cover_image_alt,
            p.author_name, p.tags, p.reading_time_minutes, p.published_at, p.updated_at,
            c.id AS category_id, c.name AS category_name, c.slug AS category_slug
          FROM public.cms_blog_posts p
          LEFT JOIN public.cms_blog_categories c ON c.id = p.category_id
          WHERE (p.status = 'published' OR (p.status = 'scheduled' AND p.published_at IS NOT NULL AND p.published_at <= NOW()))
            ${categorySlug ? sql`AND c.slug = ${categorySlug}` : sql``}
            ${likeSearch ? sql`AND (p.title ILIKE ${likeSearch} OR p.excerpt ILIKE ${likeSearch})` : sql``}
          ORDER BY p.published_at DESC NULLS LAST, p.created_at DESC
          LIMIT ${limit} OFFSET ${offset}
        `,
        sql<{ total: number }[]>`
          SELECT COUNT(*)::int AS total
          FROM public.cms_blog_posts p
          LEFT JOIN public.cms_blog_categories c ON c.id = p.category_id
          WHERE (p.status = 'published' OR (p.status = 'scheduled' AND p.published_at IS NOT NULL AND p.published_at <= NOW()))
            ${categorySlug ? sql`AND c.slug = ${categorySlug}` : sql``}
            ${likeSearch ? sql`AND (p.title ILIKE ${likeSearch} OR p.excerpt ILIKE ${likeSearch})` : sql``}
        `,
        sql<any[]>`
          SELECT id, name, slug, description, sort_order
          FROM public.cms_blog_categories
          ORDER BY sort_order ASC, name ASC
        `,
      ]);

      return {
        data: {
          items,
          total: countRows[0]?.total ?? 0,
          page,
          limit,
          categories,
        },
        error: null,
      };
    },
    { detail: { tags: ["CMS"], summary: "List published blog posts with filters and pagination" } }
  )
  .get(
    "/public/blog/:slug",
    async ({ params, set }: any) => {
      set.headers["cache-control"] = "public, max-age=60, stale-while-revalidate=300";
      const slug = String(params.slug || "").trim().toLowerCase();
      if (!slug) return errorResponse(set, 404, "NOT_FOUND", "Artikel tidak ditemukan");

      const [post] = await sql<any[]>`
        SELECT
          p.id, p.title, p.slug, p.excerpt, p.content_html, p.cover_image_url, p.cover_image_alt,
          p.author_name, p.tags, p.seo_title, p.seo_description, p.reading_time_minutes,
          p.published_at, p.updated_at,
          c.id AS category_id, c.name AS category_name, c.slug AS category_slug
        FROM public.cms_blog_posts p
        LEFT JOIN public.cms_blog_categories c ON c.id = p.category_id
        WHERE p.slug = ${slug}
          AND (p.status = 'published' OR (p.status = 'scheduled' AND p.published_at IS NOT NULL AND p.published_at <= NOW()))
        LIMIT 1
      `;

      if (!post) return errorResponse(set, 404, "NOT_FOUND", "Artikel tidak ditemukan");
      return { data: post, error: null };
    },
    { detail: { tags: ["CMS"], summary: "Get a single published blog post by slug" } }
  )

  // ─── ADMIN STUDIO OVERVIEW ────────────────────────────────────────────
  .get(
    "/admin/overview",
    async ({ request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;

      const [postCounts, landingCounts, mediaCountRows, upcomingScheduled, recentRevisions] = await Promise.all([
        sql<{ status: string; count: number }[]>`
          SELECT status, COUNT(*)::int AS count FROM public.cms_blog_posts GROUP BY status
        `,
        sql<{ status: string; count: number }[]>`
          SELECT status, COUNT(*)::int AS count FROM public.cms_landing_items GROUP BY status
        `,
        sql<{ count: number }[]>`SELECT COUNT(*)::int AS count FROM public.cms_media`,
        sql<any[]>`
          SELECT id, title, slug, published_at, 'blog_post' AS entity_type
          FROM public.cms_blog_posts
          WHERE status = 'scheduled' AND published_at IS NOT NULL
          UNION ALL
          SELECT id, title, slug, published_at, 'landing_item' AS entity_type
          FROM public.cms_landing_items
          WHERE status = 'scheduled' AND published_at IS NOT NULL
          ORDER BY published_at ASC
          LIMIT 8
        `,
        sql<any[]>`
          SELECT r.id, r.entity_type, r.entity_id, r.version_number, r.change_summary, r.created_at,
                 p.full_name AS author_name
          FROM public.cms_revisions r
          LEFT JOIN public.profiles p ON p.id = r.created_by
          ORDER BY r.created_at DESC
          LIMIT 10
        `,
      ]);

      const toMap = (rows: { status: string; count: number }[]) =>
        rows.reduce(
          (acc, r) => ({ ...acc, [r.status]: r.count }),
          { draft: 0, scheduled: 0, published: 0, archived: 0 } as Record<string, number>
        );

      return {
        data: {
          blogCounts: toMap(postCounts),
          landingCounts: toMap(landingCounts),
          mediaCount: mediaCountRows[0]?.count ?? 0,
          upcomingScheduled,
          recentRevisions,
        },
        error: null,
      };
    },
    { detail: { tags: ["CMS"], summary: "CMS Studio overview stats & schedule queue" } }
  )

  // ─── SITE SETTINGS (Singletons) ───────────────────────────────────────
  .get(
    "/admin/settings/:key",
    async ({ params, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const key = String(params.key || "");
      if (!CMS_ALLOWED_SETTINGS.has(key)) {
        return errorResponse(set, 400, "INVALID_KEY", "Key pengaturan tidak valid");
      }
      const [row] = await sql<any[]>`
        SELECT key, data, updated_at, updated_by FROM public.cms_site_settings WHERE key = ${key} LIMIT 1
      `;
      return { data: row || { key, data: {}, updated_at: null }, error: null };
    },
    { detail: { tags: ["CMS"], summary: "Read CMS singleton site setting" } }
  )
  .put(
    "/admin/settings/:key",
    async ({ params, body, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const user = auth.user;
      const key = String(params.key || "");
      if (!CMS_ALLOWED_SETTINGS.has(key)) {
        return errorResponse(set, 400, "INVALID_KEY", "Key pengaturan tidak valid");
      }
      const data = body?.data && typeof body.data === "object" ? { ...body.data } : null;
      if (!data) return errorResponse(set, 400, "INVALID_BODY", "Payload 'data' harus berupa objek");
      const settingsLenErr =
        lengthError(data, MAX_SETTINGS_BYTES, "data") ||
        lengthError(body?.change_summary, MAX_CHANGE_SUMMARY_LEN, "change_summary");
      if (settingsLenErr) return errorResponse(set, 400, "VALIDATION_ERROR", settingsLenErr);

      // Sanitize URL-like fields inside settings
      for (const field of ["hero_image", "bottom_cta_image", "whatsappUrl", "mapsUrl", "mapsEmbedUrl"]) {
        if (typeof data[field] === "string" && data[field].trim() !== "") {
          data[field] = sanitizeCmsUrl(data[field]);
        }
      }

      const saved = await sql.begin(async (tx) => {
        const db = tx as unknown as Db;
        const [row] = await db<any[]>`
          INSERT INTO public.cms_site_settings (key, data, updated_by, updated_at)
          VALUES (${key}, ${db.json(data as any)}, ${user.id}, NOW())
          ON CONFLICT (key) DO UPDATE SET
            data = EXCLUDED.data,
            updated_by = EXCLUDED.updated_by,
            updated_at = NOW()
          RETURNING key, data, updated_at, updated_by
        `;
        await recordRevision(db, {
          entityType: "site_setting",
          entityId: key,
          snapshot: { key, data },
          summary: String(body?.change_summary || `Pembaruan ${key}`),
          userId: user.id,
        });
        return row;
      });

      return { data: saved, error: null };
    },
    { body: t.Any(), detail: { tags: ["CMS"], summary: "Update CMS singleton site setting with revision" } }
  )

  // ─── LANDING ITEMS (CRUD + Sort) ──────────────────────────────────────
  .get(
    "/admin/landing-items",
    async ({ query, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const section = String(query?.section || "").trim();
      if (section && !CMS_ALLOWED_SECTIONS.has(section)) {
        return errorResponse(set, 400, "INVALID_SECTION", "Section landing page tidak valid");
      }
      const rows = section
        ? await sql<any[]>`
            SELECT * FROM public.cms_landing_items
            WHERE section = ${section}
            ORDER BY sort_order ASC, created_at ASC
          `
        : await sql<any[]>`
            SELECT * FROM public.cms_landing_items
            ORDER BY section ASC, sort_order ASC, created_at ASC
          `;
      return { data: rows.map(mapLandingRow), error: null };
    },
    { detail: { tags: ["CMS"], summary: "List landing page items (all statuses)" } }
  )
  .post(
    "/admin/landing-items",
    async ({ body, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const user = auth.user;

      const section = String(body?.section || "").trim();
      if (!CMS_ALLOWED_SECTIONS.has(section)) {
        return errorResponse(set, 400, "INVALID_SECTION", "Section landing page tidak valid");
      }
      const title = String(body?.title || "").trim();
      if (!title) return errorResponse(set, 400, "VALIDATION_ERROR", "Judul wajib diisi");

      const slug = slugify(body?.slug || title) || `item-${Date.now()}`;
      const lifecycle = validatePublishLifecycle(body?.status, body?.published_at);
      if (!lifecycle.ok) return errorResponse(set, 400, "VALIDATION_ERROR", lifecycle.error);

      const meta = body?.meta && typeof body.meta === "object" ? { ...body.meta } : {};
      if (typeof meta.href === "string") meta.href = sanitizeCmsUrl(meta.href);
      if (typeof meta.cta_url === "string") meta.cta_url = sanitizeCmsUrl(meta.cta_url);
      const imageUrl = body?.image_url ? sanitizeCmsUrl(body.image_url) : null;
      const landingLenErr =
        lengthError(title, MAX_TITLE_LEN, "judul") ||
        lengthError(body?.subtitle, MAX_SUBTITLE_LEN, "subtitle") ||
        lengthError(body?.body, MAX_BODY_LEN, "body") ||
        lengthError(imageUrl, MAX_URL_LEN, "image_url") ||
        lengthError(body?.image_alt, MAX_ALT_LEN, "image_alt") ||
        lengthError(meta, MAX_META_BYTES, "meta") ||
        lengthError(body?.change_summary, MAX_CHANGE_SUMMARY_LEN, "change_summary");
      if (landingLenErr) return errorResponse(set, 400, "VALIDATION_ERROR", landingLenErr);

      try {
        const created = await sql.begin(async (tx) => {
          const db = tx as unknown as Db;
          const [orderRow] = await db<{ next_order: number }[]>`
            SELECT COALESCE(MAX(sort_order), -1)::int + 1 AS next_order
            FROM public.cms_landing_items WHERE section = ${section}
          `;
          const [row] = await db<any[]>`
            INSERT INTO public.cms_landing_items (
              section, slug, title, subtitle, body, image_url, image_alt, meta,
              sort_order, status, published_at, updated_by
            ) VALUES (
              ${section}, ${slug}, ${title}, ${body?.subtitle ?? null}, ${body?.body ?? null},
              ${imageUrl}, ${body?.image_alt ?? null}, ${db.json(meta as any)},
              ${Number.isFinite(body?.sort_order) ? Number(body.sort_order) : orderRow?.next_order ?? 0},
              ${lifecycle.value.status}, ${lifecycle.value.publishedAt}, ${user.id}
            )
            RETURNING *
          `;
          await recordRevision(db, {
            entityType: "landing_item",
            entityId: row.id,
            snapshot: mapLandingRow(row),
            summary: String(body?.change_summary || "Item dibuat"),
            userId: user.id,
          });
          return mapLandingRow(row);
        });
        set.status = 201;
        return { data: created, error: null };
      } catch (err: any) {
        if (isSlugConflict(err)) {
          return errorResponse(set, 409, "CONFLICT", `Slug '${slug}' sudah digunakan di section ${section}`);
        }
        throw err;
      }
    },
    { body: t.Any(), detail: { tags: ["CMS"], summary: "Create landing page item" } }
  )
  .patch(
    "/admin/landing-items/:id",
    async ({ params, body, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const user = auth.user;
      const id = String(params.id || "");
      if (!isValidUuid(id)) return errorResponse(set, 400, "INVALID_ID", "ID tidak valid");

      const [existing] = await sql<any[]>`SELECT * FROM public.cms_landing_items WHERE id = ${id} LIMIT 1`;
      if (!existing) return errorResponse(set, 404, "NOT_FOUND", "Item tidak ditemukan");

      const title = body?.title !== undefined ? String(body.title).trim() : existing.title;
      if (!title) return errorResponse(set, 400, "VALIDATION_ERROR", "Judul wajib diisi");

      const slug = body?.slug !== undefined ? slugify(body.slug) : existing.slug;
      const lifecycle = validatePublishLifecycle(
        body?.status !== undefined ? body.status : existing.status,
        body?.published_at !== undefined ? body.published_at : existing.published_at
      );
      if (!lifecycle.ok) return errorResponse(set, 400, "VALIDATION_ERROR", lifecycle.error);

      const meta = body?.meta && typeof body.meta === "object" ? { ...body.meta } : existing.meta || {};
      if (typeof meta.href === "string") meta.href = sanitizeCmsUrl(meta.href);
      if (typeof meta.cta_url === "string") meta.cta_url = sanitizeCmsUrl(meta.cta_url);
      const imageUrl =
        body?.image_url !== undefined ? (body.image_url ? sanitizeCmsUrl(body.image_url) : null) : existing.image_url;
      const nextSubtitle = body?.subtitle !== undefined ? body.subtitle : existing.subtitle;
      const nextBody = body?.body !== undefined ? body.body : existing.body;
      const nextImageAlt = body?.image_alt !== undefined ? body.image_alt : existing.image_alt;
      const landingPatchLenErr =
        lengthError(title, MAX_TITLE_LEN, "judul") ||
        lengthError(nextSubtitle, MAX_SUBTITLE_LEN, "subtitle") ||
        lengthError(nextBody, MAX_BODY_LEN, "body") ||
        lengthError(imageUrl, MAX_URL_LEN, "image_url") ||
        lengthError(nextImageAlt, MAX_ALT_LEN, "image_alt") ||
        lengthError(meta, MAX_META_BYTES, "meta") ||
        lengthError(body?.change_summary, MAX_CHANGE_SUMMARY_LEN, "change_summary");
      if (landingPatchLenErr) return errorResponse(set, 400, "VALIDATION_ERROR", landingPatchLenErr);

      try {
        const updated = await sql.begin(async (tx) => {
          const db = tx as unknown as Db;
          const [row] = await db<any[]>`
            UPDATE public.cms_landing_items
            SET
              slug = ${slug},
              title = ${title},
              subtitle = ${nextSubtitle},
              body = ${nextBody},
              image_url = ${imageUrl},
              image_alt = ${nextImageAlt},
              meta = ${db.json(meta as any)},
              sort_order = ${body?.sort_order !== undefined ? Number(body.sort_order) : existing.sort_order},
              status = ${lifecycle.value.status},
              published_at = ${lifecycle.value.publishedAt},
              updated_by = ${user.id},
              updated_at = NOW()
            WHERE id = ${id}
            RETURNING *
          `;
          await recordRevision(db, {
            entityType: "landing_item",
            entityId: row.id,
            snapshot: mapLandingRow(row),
            summary: String(body?.change_summary || "Item diperbarui"),
            userId: user.id,
          });
          return mapLandingRow(row);
        });
        return { data: updated, error: null };
      } catch (err: any) {
        if (isSlugConflict(err)) {
          return errorResponse(set, 409, "CONFLICT", `Slug '${slug}' sudah digunakan di section ini`);
        }
        throw err;
      }
    },
    { body: t.Any(), detail: { tags: ["CMS"], summary: "Update landing page item with revision" } }
  )
  .delete(
    "/admin/landing-items/:id",
    async ({ params, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const id = String(params.id || "");
      if (!isValidUuid(id)) return errorResponse(set, 400, "INVALID_ID", "ID tidak valid");
      const deleted = await sql.begin(async (tx) => {
        const [row] = await tx<{ id: string }[]>`
          DELETE FROM public.cms_landing_items WHERE id = ${id} RETURNING id
        `;
        if (!row) return null;
        await tx`
          DELETE FROM public.cms_revisions
          WHERE entity_type = 'landing_item' AND entity_id = ${row.id}
        `;
        return row;
      });
      if (!deleted) return errorResponse(set, 404, "NOT_FOUND", "Item tidak ditemukan");
      return { data: { id: deleted.id }, error: null };
    },
    { detail: { tags: ["CMS"], summary: "Delete landing page item" } }
  )

  // ─── ATOMIC DRAG-TO-REORDER ───────────────────────────────────────────
  .post(
    "/admin/reorder",
    async ({ body, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;

      const target = String(body?.target || "");
      const ids: unknown[] = Array.isArray(body?.ids) ? body.ids : [];
      if (target !== "landing_items" && target !== "blog_categories") {
        return errorResponse(set, 400, "INVALID_TARGET", "Target reorder tidak valid");
      }
      if (
        ids.length === 0 ||
        ids.length > MAX_REORDER_ITEMS ||
        ids.some((id) => typeof id !== "string" || !isValidUuid(id))
      ) {
        return errorResponse(
          set,
          400,
          "INVALID_IDS",
          `Daftar ID harus berupa array UUID valid (1–${MAX_REORDER_ITEMS} item)`
        );
      }
      const section = target === "landing_items" && body?.section ? String(body.section) : null;
      if (section && !CMS_ALLOWED_SECTIONS.has(section)) {
        return errorResponse(set, 400, "INVALID_SECTION", "Section landing page tidak valid");
      }
      const idList = ids as string[];

      await sql.begin(async (tx) => {
        const db = tx as unknown as Db;
        if (target === "landing_items") {
          await db`
            UPDATE public.cms_landing_items AS t
            SET sort_order = v.ord, updated_at = NOW()
            FROM (
              SELECT id::uuid, (ordinality - 1)::int AS ord
              FROM unnest(${idList}::text[]) WITH ORDINALITY AS u(id, ordinality)
            ) AS v
            WHERE t.id = v.id ${section ? db`AND t.section = ${section}` : db``}
          `;
        } else {
          await db`
            UPDATE public.cms_blog_categories AS t
            SET sort_order = v.ord, updated_at = NOW()
            FROM (
              SELECT id::uuid, (ordinality - 1)::int AS ord
              FROM unnest(${idList}::text[]) WITH ORDINALITY AS u(id, ordinality)
            ) AS v
            WHERE t.id = v.id
          `;
        }
      });

      return { data: { updated: idList.length }, error: null };
    },
    { body: t.Any(), detail: { tags: ["CMS"], summary: "Atomically reorder landing items or blog categories" } }
  )

  // ─── BLOG CATEGORIES ──────────────────────────────────────────────────
  .get(
    "/admin/blog/categories",
    async ({ request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const rows = await sql<any[]>`
        SELECT c.*, COUNT(p.id)::int AS post_count
        FROM public.cms_blog_categories c
        LEFT JOIN public.cms_blog_posts p ON p.category_id = c.id
        GROUP BY c.id
        ORDER BY c.sort_order ASC, c.name ASC
      `;
      return { data: rows, error: null };
    },
    { detail: { tags: ["CMS"], summary: "List blog categories with post counts" } }
  )
  .post(
    "/admin/blog/categories",
    async ({ body, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const name = String(body?.name || "").trim();
      if (!name) return errorResponse(set, 400, "VALIDATION_ERROR", "Nama kategori wajib diisi");
      const catLenErr =
        lengthError(name, MAX_CATEGORY_NAME_LEN, "nama kategori") ||
        lengthError(body?.description, MAX_CATEGORY_DESC_LEN, "deskripsi");
      if (catLenErr) return errorResponse(set, 400, "VALIDATION_ERROR", catLenErr);
      const slug = slugify(body?.slug || name);
      if (!slug) return errorResponse(set, 400, "VALIDATION_ERROR", "Slug kategori tidak valid");

      try {
        const [orderRow] = await sql<{ next_order: number }[]>`
          SELECT COALESCE(MAX(sort_order), -1)::int + 1 AS next_order FROM public.cms_blog_categories
        `;
        const [row] = await sql<any[]>`
          INSERT INTO public.cms_blog_categories (name, slug, description, sort_order)
          VALUES (${name}, ${slug}, ${String(body?.description || "").trim()}, ${orderRow?.next_order ?? 0})
          RETURNING *
        `;
        set.status = 201;
        return { data: row, error: null };
      } catch (err: any) {
        if (isSlugConflict(err)) {
          return errorResponse(set, 409, "CONFLICT", `Slug kategori '${slug}' sudah digunakan`);
        }
        throw err;
      }
    },
    { body: t.Any(), detail: { tags: ["CMS"], summary: "Create blog category" } }
  )
  .patch(
    "/admin/blog/categories/:id",
    async ({ params, body, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const id = String(params.id || "");
      if (!isValidUuid(id)) return errorResponse(set, 400, "INVALID_ID", "ID tidak valid");
      const [existing] = await sql<any[]>`SELECT * FROM public.cms_blog_categories WHERE id = ${id} LIMIT 1`;
      if (!existing) return errorResponse(set, 404, "NOT_FOUND", "Kategori tidak ditemukan");

      const name = body?.name !== undefined ? String(body.name).trim() : existing.name;
      const slug = body?.slug !== undefined ? slugify(body.slug) : existing.slug;
      const nextCategoryDesc =
        body?.description !== undefined ? String(body.description).trim() : existing.description;
      const catPatchLenErr =
        lengthError(name, MAX_CATEGORY_NAME_LEN, "nama kategori") ||
        lengthError(nextCategoryDesc, MAX_CATEGORY_DESC_LEN, "deskripsi");
      if (catPatchLenErr) return errorResponse(set, 400, "VALIDATION_ERROR", catPatchLenErr);
      try {
        const [row] = await sql<any[]>`
          UPDATE public.cms_blog_categories
          SET name = ${name}, slug = ${slug},
              description = ${nextCategoryDesc},
              updated_at = NOW()
          WHERE id = ${id}
          RETURNING *
        `;
        return { data: row, error: null };
      } catch (err: any) {
        if (isSlugConflict(err)) {
          return errorResponse(set, 409, "CONFLICT", `Slug kategori '${slug}' sudah digunakan`);
        }
        throw err;
      }
    },
    { body: t.Any(), detail: { tags: ["CMS"], summary: "Update blog category" } }
  )
  .delete(
    "/admin/blog/categories/:id",
    async ({ params, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const id = String(params.id || "");
      if (!isValidUuid(id)) return errorResponse(set, 400, "INVALID_ID", "ID tidak valid");
      const [deleted] = await sql<any[]>`DELETE FROM public.cms_blog_categories WHERE id = ${id} RETURNING id`;
      if (!deleted) return errorResponse(set, 404, "NOT_FOUND", "Kategori tidak ditemukan");
      return { data: { id: deleted.id }, error: null };
    },
    { detail: { tags: ["CMS"], summary: "Delete blog category" } }
  )

  // ─── BLOG POSTS (CRUD + Revisions + Scheduling) ───────────────────────
  .get(
    "/admin/blog/posts",
    async ({ query, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;

      const status = String(query?.status || "").trim();
      const categoryId = String(query?.category_id || "").trim();
      const search = String(query?.q || "").trim();
      const likeSearch = search ? `%${search}%` : null;

      const rows = await sql<any[]>`
        SELECT
          p.id, p.title, p.slug, p.excerpt, p.editor_mode, p.cover_image_url, p.cover_image_alt,
          p.category_id, c.name AS category_name, c.slug AS category_slug,
          p.author_name, p.tags, p.reading_time_minutes, p.status, p.published_at,
          p.created_at, p.updated_at
        FROM public.cms_blog_posts p
        LEFT JOIN public.cms_blog_categories c ON c.id = p.category_id
        WHERE TRUE
          ${status ? sql`AND p.status = ${status}` : sql``}
          ${categoryId && isValidUuid(categoryId) ? sql`AND p.category_id = ${categoryId}` : sql``}
          ${likeSearch ? sql`AND (p.title ILIKE ${likeSearch} OR p.slug ILIKE ${likeSearch} OR p.excerpt ILIKE ${likeSearch})` : sql``}
        ORDER BY p.updated_at DESC
        LIMIT ${MAX_ADMIN_POSTS_LIMIT}
      `;
      return { data: rows, error: null };
    },
    { detail: { tags: ["CMS"], summary: "List all blog posts (admin)" } }
  )
  .get(
    "/admin/blog/posts/:id",
    async ({ params, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const id = String(params.id || "");
      if (!isValidUuid(id)) return errorResponse(set, 400, "INVALID_ID", "ID tidak valid");

      const [post] = await sql<any[]>`SELECT * FROM public.cms_blog_posts WHERE id = ${id} LIMIT 1`;
      if (!post) return errorResponse(set, 404, "NOT_FOUND", "Artikel tidak ditemukan");
      return { data: post, error: null };
    },
    { detail: { tags: ["CMS"], summary: "Get single blog post (admin)" } }
  )
  .post(
    "/admin/blog/posts",
    async ({ body, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const user = auth.user;

      const title = String(body?.title || "").trim();
      if (!title) return errorResponse(set, 400, "VALIDATION_ERROR", "Judul artikel wajib diisi");

      const slug = slugify(body?.slug || title);
      if (!slug) return errorResponse(set, 400, "VALIDATION_ERROR", "Slug artikel tidak valid");

      const lifecycle = validatePublishLifecycle(body?.status, body?.published_at);
      if (!lifecycle.ok) return errorResponse(set, 400, "VALIDATION_ERROR", lifecycle.error);

      const rawContentHtml = String(body?.content_html || "");
      const rawContentMd = String(body?.content_md || "");
      const blogCreateLenErr =
        lengthError(title, MAX_TITLE_LEN, "judul") ||
        lengthError(body?.excerpt, MAX_EXCERPT_LEN, "excerpt") ||
        lengthError(rawContentHtml, MAX_CONTENT_LEN, "content_html") ||
        lengthError(rawContentMd, MAX_CONTENT_LEN, "content_md") ||
        lengthError(body?.seo_title, MAX_SEO_TITLE_LEN, "seo_title") ||
        lengthError(body?.seo_description, MAX_SEO_DESC_LEN, "seo_description") ||
        lengthError(body?.author_name, MAX_AUTHOR_LEN, "author_name") ||
        lengthError(body?.change_summary, MAX_CHANGE_SUMMARY_LEN, "change_summary");
      if (blogCreateLenErr) return errorResponse(set, 400, "VALIDATION_ERROR", blogCreateLenErr);
      const contentHtml = sanitizeCmsHtml(rawContentHtml);
      const contentMd = rawContentMd;
      const editorMode = body?.editor_mode === "markdown" ? "markdown" : "wysiwyg";
      const readingMinutes = estimateReadingMinutes(contentHtml || contentMd);
      const coverUrl = body?.cover_image_url ? sanitizeCmsUrl(body.cover_image_url) : null;
      const categoryId = body?.category_id && isValidUuid(String(body.category_id)) ? String(body.category_id) : null;
      const tags = Array.isArray(body?.tags)
        ? body.tags.map((tag: unknown) => String(tag).trim()).filter(Boolean).slice(0, 12)
        : [];
      if (coverUrl && coverUrl.length > MAX_URL_LEN) {
        return errorResponse(set, 400, "VALIDATION_ERROR", `cover_image_url maksimal ${MAX_URL_LEN} karakter`);
      }
      if (tags.some((tag: string) => tag.length > MAX_TAG_LEN)) {
        return errorResponse(set, 400, "VALIDATION_ERROR", `setiap tag maksimal ${MAX_TAG_LEN} karakter`);
      }

      try {
        const created = await sql.begin(async (tx) => {
          const db = tx as unknown as Db;
          const [row] = await db<any[]>`
            INSERT INTO public.cms_blog_posts (
              title, slug, excerpt, content_html, content_md, editor_mode,
              cover_image_url, cover_image_alt, category_id, author_id, author_name,
              tags, seo_title, seo_description, reading_time_minutes, status, published_at
            ) VALUES (
              ${title}, ${slug}, ${String(body?.excerpt || "").trim()},
              ${contentHtml}, ${contentMd}, ${editorMode},
              ${coverUrl}, ${body?.cover_image_alt ?? null}, ${categoryId}, ${user.id},
              ${String(body?.author_name || user.full_name || "Tim Zona Service").trim()},
              ${db.json(tags as any)}, ${body?.seo_title ?? null}, ${body?.seo_description ?? null},
              ${readingMinutes}, ${lifecycle.value.status}, ${lifecycle.value.publishedAt}
            )
            RETURNING *
          `;
          await recordRevision(db, {
            entityType: "blog_post",
            entityId: row.id,
            snapshot: row,
            summary: String(body?.change_summary || "Artikel dibuat"),
            userId: user.id,
          });
          return row;
        });
        set.status = 201;
        return { data: created, error: null };
      } catch (err: any) {
        if (isSlugConflict(err)) {
          return errorResponse(set, 409, "CONFLICT", `Slug '${slug}' sudah digunakan`);
        }
        throw err;
      }
    },
    { body: t.Any(), detail: { tags: ["CMS"], summary: "Create blog post with initial revision" } }
  )
  .patch(
    "/admin/blog/posts/:id",
    async ({ params, body, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const user = auth.user;
      const id = String(params.id || "");
      if (!isValidUuid(id)) return errorResponse(set, 400, "INVALID_ID", "ID tidak valid");

      const [existing] = await sql<any[]>`SELECT * FROM public.cms_blog_posts WHERE id = ${id} LIMIT 1`;
      if (!existing) return errorResponse(set, 404, "NOT_FOUND", "Artikel tidak ditemukan");

      const title = body?.title !== undefined ? String(body.title).trim() : existing.title;
      if (!title) return errorResponse(set, 400, "VALIDATION_ERROR", "Judul artikel wajib diisi");

      const slug = body?.slug !== undefined ? slugify(body.slug) : existing.slug;
      const lifecycle = validatePublishLifecycle(
        body?.status !== undefined ? body.status : existing.status,
        body?.published_at !== undefined ? body.published_at : existing.published_at
      );
      if (!lifecycle.ok) return errorResponse(set, 400, "VALIDATION_ERROR", lifecycle.error);

      const rawContentHtml =
        body?.content_html !== undefined ? String(body.content_html) : existing.content_html;
      const contentMd = body?.content_md !== undefined ? String(body.content_md) : existing.content_md;
      const nextExcerpt = body?.excerpt !== undefined ? String(body.excerpt).trim() : existing.excerpt;
      const nextSeoTitle = body?.seo_title !== undefined ? body.seo_title : existing.seo_title;
      const nextSeoDesc = body?.seo_description !== undefined ? body.seo_description : existing.seo_description;
      const nextAuthorName = body?.author_name !== undefined ? String(body.author_name).trim() : existing.author_name;
      const nextCoverAlt = body?.cover_image_alt !== undefined ? body.cover_image_alt : existing.cover_image_alt;
      const coverUrl =
        body?.cover_image_url !== undefined
          ? body.cover_image_url
            ? sanitizeCmsUrl(body.cover_image_url)
            : null
          : existing.cover_image_url;
      const blogPatchLenErr =
        lengthError(title, MAX_TITLE_LEN, "judul") ||
        lengthError(nextExcerpt, MAX_EXCERPT_LEN, "excerpt") ||
        lengthError(rawContentHtml, MAX_CONTENT_LEN, "content_html") ||
        lengthError(contentMd, MAX_CONTENT_LEN, "content_md") ||
        lengthError(nextSeoTitle, MAX_SEO_TITLE_LEN, "seo_title") ||
        lengthError(nextSeoDesc, MAX_SEO_DESC_LEN, "seo_description") ||
        lengthError(nextAuthorName, MAX_AUTHOR_LEN, "author_name") ||
        lengthError(nextCoverAlt, MAX_ALT_LEN, "cover_image_alt") ||
        lengthError(coverUrl, MAX_URL_LEN, "cover_image_url") ||
        lengthError(body?.change_summary, MAX_CHANGE_SUMMARY_LEN, "change_summary");
      if (blogPatchLenErr) return errorResponse(set, 400, "VALIDATION_ERROR", blogPatchLenErr);
      const contentHtml = sanitizeCmsHtml(rawContentHtml);
      const editorMode =
        body?.editor_mode !== undefined
          ? body.editor_mode === "markdown"
            ? "markdown"
            : "wysiwyg"
          : existing.editor_mode;
      const readingMinutes = estimateReadingMinutes(contentHtml || contentMd);
      const categoryId =
        body?.category_id !== undefined
          ? body.category_id && isValidUuid(String(body.category_id))
            ? String(body.category_id)
            : null
          : existing.category_id;
      const tags =
        body?.tags !== undefined && Array.isArray(body.tags)
          ? body.tags.map((tag: unknown) => String(tag).trim()).filter(Boolean).slice(0, 12)
          : existing.tags || [];
      if (tags.some((tag: string) => String(tag).length > MAX_TAG_LEN)) {
        return errorResponse(set, 400, "VALIDATION_ERROR", `setiap tag maksimal ${MAX_TAG_LEN} karakter`);
      }

      try {
        const updated = await sql.begin(async (tx) => {
          const db = tx as unknown as Db;
          const [row] = await db<any[]>`
            UPDATE public.cms_blog_posts
            SET
              title = ${title},
              slug = ${slug},
              excerpt = ${nextExcerpt},
              content_html = ${contentHtml},
              content_md = ${contentMd},
              editor_mode = ${editorMode},
              cover_image_url = ${coverUrl},
              cover_image_alt = ${nextCoverAlt},
              category_id = ${categoryId},
              author_name = ${nextAuthorName},
              tags = ${db.json(tags as any)},
              seo_title = ${nextSeoTitle},
              seo_description = ${nextSeoDesc},
              reading_time_minutes = ${readingMinutes},
              status = ${lifecycle.value.status},
              published_at = ${lifecycle.value.publishedAt},
              updated_at = NOW()
            WHERE id = ${id}
            RETURNING *
          `;
          await recordRevision(db, {
            entityType: "blog_post",
            entityId: row.id,
            snapshot: row,
            summary: String(body?.change_summary || "Artikel diperbarui"),
            userId: user.id,
          });
          return row;
        });
        return { data: updated, error: null };
      } catch (err: any) {
        if (isSlugConflict(err)) {
          return errorResponse(set, 409, "CONFLICT", `Slug '${slug}' sudah digunakan`);
        }
        throw err;
      }
    },
    { body: t.Any(), detail: { tags: ["CMS"], summary: "Update blog post with revision" } }
  )
  .delete(
    "/admin/blog/posts/:id",
    async ({ params, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const id = String(params.id || "");
      if (!isValidUuid(id)) return errorResponse(set, 400, "INVALID_ID", "ID tidak valid");
      const deleted = await sql.begin(async (tx) => {
        const [row] = await tx<{ id: string }[]>`
          DELETE FROM public.cms_blog_posts WHERE id = ${id} RETURNING id
        `;
        if (!row) return null;
        await tx`
          DELETE FROM public.cms_revisions
          WHERE entity_type = 'blog_post' AND entity_id = ${row.id}
        `;
        return row;
      });
      if (!deleted) return errorResponse(set, 404, "NOT_FOUND", "Artikel tidak ditemukan");
      return { data: { id: deleted.id }, error: null };
    },
    { detail: { tags: ["CMS"], summary: "Delete blog post" } }
  )

  // ─── MEDIA LIBRARY ────────────────────────────────────────────────────
  .get(
    "/admin/media",
    async ({ query, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const folder = String(query?.folder || "").trim();
      const search = String(query?.q || "").trim();
      const likeSearch = search ? `%${search}%` : null;

      const rows = await sql<any[]>`
        SELECT * FROM public.cms_media
        WHERE TRUE
          ${folder && folder !== "all" ? sql`AND folder = ${sanitizeFolderName(folder)}` : sql``}
          ${likeSearch ? sql`AND (filename ILIKE ${likeSearch} OR alt_text ILIKE ${likeSearch})` : sql``}
        ORDER BY created_at DESC
        LIMIT 200
      `;
      return { data: rows, error: null };
    },
    { detail: { tags: ["CMS"], summary: "List CMS media library items" } }
  )
  .post(
    "/admin/media",
    async ({ request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const user = auth.user;

      let form: FormData;
      try {
        form = await request.formData();
      } catch {
        return errorResponse(set, 400, "UPLOAD_ERROR", "Format request harus multipart/form-data");
      }

      const file = form.get("file");
      if (!(file instanceof File)) {
        return errorResponse(set, 400, "UPLOAD_ERROR", "File gambar wajib dikirim");
      }
      if (file.size === 0) {
        return errorResponse(set, 400, "UPLOAD_ERROR", "File gambar tidak boleh kosong");
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        return errorResponse(set, 400, "UPLOAD_ERROR", "Ukuran file maksimal 5MB");
      }
      const buf = Buffer.from(await file.arrayBuffer());
      // Determine the actual image format from magic bytes (browser canvas may emit PNG/JPEG when WebP is unavailable).
      const format = detectImageFormat(buf);
      if (!format) {
        return errorResponse(set, 400, "UPLOAD_ERROR", "Isi file bukan gambar yang valid (hanya JPG/PNG/WebP)");
      }
      const ext = format;
      const mime = mimeForImageFormat(format);

      const folder = sanitizeFolderName(String(form.get("folder") || "general"));
      const mediaId = randomUUID();
      const baseDir = path.join(config.uploadDir, "cms-media", folder);
      await mkdir(baseDir, { recursive: true });

      const writtenFiles: string[] = [];
      try {
        const mainFilename = `${mediaId}.${ext}`;
        const mainDiskPath = path.join(baseDir, mainFilename);
        await writeFile(mainDiskPath, buf);
        writtenFiles.push(mainDiskPath);
        const storagePath = `/uploads/cms-media/${folder}/${mainFilename}`;

        let thumbPath: string | null = null;
        const thumb = form.get("thumb");
        if (thumb instanceof File && thumb.size > 0 && thumb.size <= MAX_UPLOAD_BYTES) {
          const thumbBuf = Buffer.from(await thumb.arrayBuffer());
          const thumbFormat = detectImageFormat(thumbBuf);
          if (thumbFormat) {
            const thumbFilename = `${mediaId}_thumb.${thumbFormat}`;
            const thumbDiskPath = path.join(baseDir, thumbFilename);
            await writeFile(thumbDiskPath, thumbBuf);
            writtenFiles.push(thumbDiskPath);
            thumbPath = `/uploads/cms-media/${folder}/${thumbFilename}`;
          }
        }

        const altText = String(form.get("alt_text") || "").trim();
        const width = Number.parseInt(String(form.get("width") || ""), 10) || null;
        const height = Number.parseInt(String(form.get("height") || ""), 10) || null;
        const originalName = String(file.name || mainFilename).slice(0, 200);

        const [row] = await sql<any[]>`
          INSERT INTO public.cms_media (
            id, storage_path, thumb_path, filename, alt_text, folder, mime_type, size_bytes, width, height, uploaded_by
          ) VALUES (
            ${mediaId}, ${storagePath}, ${thumbPath}, ${originalName}, ${altText},
            ${folder}, ${mime}, ${buf.length},
            ${width}, ${height}, ${user.id}
          )
          RETURNING *
        `;
        set.status = 201;
        return { data: row, error: null };
      } catch (err) {
        await Promise.all(writtenFiles.map((filePath) => rm(filePath, { force: true }).catch(() => null)));
        throw err;
      }
    },
    { detail: { tags: ["CMS"], summary: "Upload WebP/cropped image + optional thumbnail to CMS media" } }
  )
  .patch(
    "/admin/media/:id",
    async ({ params, body, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const id = String(params.id || "");
      if (!isValidUuid(id)) return errorResponse(set, 400, "INVALID_ID", "ID tidak valid");
      const [row] = await sql<any[]>`
        UPDATE public.cms_media
        SET alt_text = ${String(body?.alt_text || "").trim()}
        WHERE id = ${id}
        RETURNING *
      `;
      if (!row) return errorResponse(set, 404, "NOT_FOUND", "Media tidak ditemukan");
      return { data: row, error: null };
    },
    { body: t.Any(), detail: { tags: ["CMS"], summary: "Update media alt text" } }
  )
  .delete(
    "/admin/media/:id",
    async ({ params, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const id = String(params.id || "");
      if (!isValidUuid(id)) return errorResponse(set, 400, "INVALID_ID", "ID tidak valid");
      const [media] = await sql<any[]>`SELECT * FROM public.cms_media WHERE id = ${id} LIMIT 1`;
      if (!media) return errorResponse(set, 404, "NOT_FOUND", "Media tidak ditemukan");

      const assetPaths = [media.storage_path, media.thumb_path].filter(
        (value): value is string => typeof value === "string" && value.trim() !== ""
      );
      const likePatterns = assetPaths.map((assetPath) => `%${assetPath}%`);
      const [reference] = await sql<{ source: string }[]>`
        SELECT 'blog_post' AS source FROM public.cms_blog_posts
          WHERE cover_image_url = ANY(${assetPaths}::text[])
             OR content_html LIKE ANY(${likePatterns}::text[])
             OR content_md LIKE ANY(${likePatterns}::text[])
        UNION ALL
        SELECT 'landing_item' AS source FROM public.cms_landing_items
          WHERE image_url = ANY(${assetPaths}::text[])
             OR meta::text LIKE ANY(${likePatterns}::text[])
        UNION ALL
        SELECT 'site_setting' AS source FROM public.cms_site_settings
          WHERE data::text LIKE ANY(${likePatterns}::text[])
        LIMIT 1
      `;
      if (reference) {
        return errorResponse(
          set,
          409,
          "MEDIA_IN_USE",
          `Media masih digunakan oleh konten (${reference.source}). Lepas referensinya sebelum menghapus.`
        );
      }

      const [deleted] = await sql<any[]>`DELETE FROM public.cms_media WHERE id = ${id} RETURNING *`;
      if (!deleted) return errorResponse(set, 404, "NOT_FOUND", "Media tidak ditemukan");

      const root = path.resolve(config.uploadDir, "cms-media");
      for (const p of [deleted.storage_path, deleted.thumb_path]) {
        if (typeof p === "string" && p.startsWith("/uploads/cms-media/")) {
          const rel = p.replace("/uploads/cms-media/", "");
          const target = path.resolve(root, rel);
          if (target.startsWith(root + path.sep)) {
            await rm(target, { force: true }).catch(() => null);
          }
        }
      }
      return { data: { id: deleted.id }, error: null };
    },
    { detail: { tags: ["CMS"], summary: "Delete media item and its disk files" } }
  )

  // ─── REVISIONS & 1-CLICK RESTORE ──────────────────────────────────────
  .get(
    "/admin/revisions",
    async ({ query, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const entityType = String(query?.entity_type || "").trim();
      const entityId = String(query?.entity_id || "").trim();
      if (!CMS_ALLOWED_ENTITY_TYPES.has(entityType) || !entityId) {
        return errorResponse(set, 400, "VALIDATION_ERROR", "Parameter entity_type dan entity_id wajib diisi");
      }
      const rows = await sql<any[]>`
        SELECT r.id, r.entity_type, r.entity_id, r.version_number,
               r.change_summary, r.created_at, p.full_name AS author_name
        FROM public.cms_revisions r
        LEFT JOIN public.profiles p ON p.id = r.created_by
        WHERE r.entity_type = ${entityType} AND r.entity_id = ${entityId}
        ORDER BY r.version_number DESC
        LIMIT ${MAX_REVISIONS_PER_ENTITY}
      `;
      return { data: rows, error: null };
    },
    { detail: { tags: ["CMS"], summary: "List revision metadata for a CMS entity" } }
  )
  .get(
    "/admin/revisions/:id",
    async ({ params, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const id = String(params.id || "");
      if (!isValidUuid(id)) return errorResponse(set, 400, "INVALID_ID", "ID tidak valid");
      const [row] = await sql<any[]>`
        SELECT r.id, r.entity_type, r.entity_id, r.version_number, r.snapshot,
               r.change_summary, r.created_at, p.full_name AS author_name
        FROM public.cms_revisions r
        LEFT JOIN public.profiles p ON p.id = r.created_by
        WHERE r.id = ${id}
        LIMIT 1
      `;
      if (!row) return errorResponse(set, 404, "NOT_FOUND", "Revisi tidak ditemukan");
      return { data: row, error: null };
    },
    { detail: { tags: ["CMS"], summary: "Get one revision snapshot by id" } }
  )
  .post(
    "/admin/revisions/:id/restore",
    async ({ params, request, set }: any) => {
      const auth = await requireCmsEditor(request, set);
      if (!auth.user) return auth.error;
      const user = auth.user;
      const id = String(params.id || "");
      if (!isValidUuid(id)) return errorResponse(set, 400, "INVALID_ID", "ID tidak valid");

      const [rev] = await sql<any[]>`SELECT * FROM public.cms_revisions WHERE id = ${id} LIMIT 1`;
      if (!rev) return errorResponse(set, 404, "NOT_FOUND", "Revisi tidak ditemukan");

      const snap = rev.snapshot || {};
      try {
        const restored = await sql.begin(async (tx) => {
          const db = tx as unknown as Db;
          const summary = `Dipulihkan dari versi #${rev.version_number}`;
          if (rev.entity_type === "site_setting") {
            const data = snap.data && typeof snap.data === "object" ? snap.data : {};
            const [row] = await db<any[]>`
              INSERT INTO public.cms_site_settings (key, data, updated_by, updated_at)
              VALUES (${rev.entity_id}, ${db.json(data as any)}, ${user.id}, NOW())
              ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_by = EXCLUDED.updated_by, updated_at = NOW()
              RETURNING *
            `;
            await recordRevision(db, {
              entityType: "site_setting",
              entityId: rev.entity_id,
              snapshot: { key: rev.entity_id, data },
              summary,
              userId: user.id,
            });
            return row;
          }
          if (rev.entity_type === "landing_item") {
            const lifecycleCheck = validatePublishLifecycle(snap.status, snap.published_at);
            const safeStatus = lifecycleCheck.ok ? lifecycleCheck.value.status : "draft";
            const safePublishedAt = lifecycleCheck.ok ? lifecycleCheck.value.publishedAt : null;
            const [row] = await db<any[]>`
              UPDATE public.cms_landing_items
              SET
                slug = ${String(snap.slug || "")},
                title = ${String(snap.title || "")},
                subtitle = ${snap.subtitle ?? null},
                body = ${snap.body ?? null},
                image_url = ${snap.image_url ? sanitizeCmsUrl(snap.image_url) : null},
                image_alt = ${snap.image_alt ?? null},
                meta = ${db.json((snap.meta && typeof snap.meta === "object" ? snap.meta : {}) as any)},
                status = ${safeStatus},
                published_at = ${safePublishedAt},
                updated_by = ${user.id},
                updated_at = NOW()
              WHERE id = ${rev.entity_id}
              RETURNING *
            `;
            if (!row) return null;
            await recordRevision(db, {
              entityType: "landing_item",
              entityId: row.id,
              snapshot: mapLandingRow(row),
              summary,
              userId: user.id,
            });
            return mapLandingRow(row);
          }
          // blog_post: guard against deleted category FK and invalid lifecycle
          const lifecycleCheck = validatePublishLifecycle(snap.status, snap.published_at);
          const safeStatus = lifecycleCheck.ok ? lifecycleCheck.value.status : "draft";
          const safePublishedAt = lifecycleCheck.ok ? lifecycleCheck.value.publishedAt : null;
          let safeCategoryId: string | null = null;
          if (snap.category_id && isValidUuid(String(snap.category_id))) {
            const [cat] = await db<{ id: string }[]>`
              SELECT id FROM public.cms_blog_categories WHERE id = ${String(snap.category_id)} LIMIT 1
            `;
            safeCategoryId = cat?.id ?? null;
          }
          const sanitizedHtml = sanitizeCmsHtml(String(snap.content_html || ""));
          const [row] = await db<any[]>`
            UPDATE public.cms_blog_posts
            SET
              title = ${String(snap.title || "")},
              slug = ${String(snap.slug || "")},
              excerpt = ${String(snap.excerpt || "")},
              content_html = ${sanitizedHtml},
              content_md = ${String(snap.content_md || "")},
              editor_mode = ${snap.editor_mode === "markdown" ? "markdown" : "wysiwyg"},
              cover_image_url = ${snap.cover_image_url ? sanitizeCmsUrl(snap.cover_image_url) : null},
              cover_image_alt = ${snap.cover_image_alt ?? null},
              category_id = ${safeCategoryId},
              author_name = ${String(snap.author_name || "Tim Zona Service")},
              tags = ${db.json((Array.isArray(snap.tags) ? snap.tags : []) as any)},
              seo_title = ${snap.seo_title ?? null},
              seo_description = ${snap.seo_description ?? null},
              reading_time_minutes = ${estimateReadingMinutes(sanitizedHtml || String(snap.content_md || ""))},
              status = ${safeStatus},
              published_at = ${safePublishedAt},
              updated_at = NOW()
            WHERE id = ${rev.entity_id}
            RETURNING *
          `;
          if (!row) return null;
          await recordRevision(db, {
            entityType: "blog_post",
            entityId: row.id,
            snapshot: row,
            summary,
            userId: user.id,
          });
          return row;
        });

        if (!restored) return errorResponse(set, 404, "NOT_FOUND", "Entitas target tidak ditemukan");
        return { data: restored, error: null };
      } catch (err: any) {
        if (isSlugConflict(err)) {
          return errorResponse(
            set,
            409,
            "CONFLICT",
            "Slug pada revisi tersebut sudah dipakai oleh item/artikel lain. Ubah slug terlebih dahulu sebelum memulihkan."
          );
        }
        throw err;
      }
    },
    { detail: { tags: ["CMS"], summary: "Restore a CMS entity from a historical revision" } }
  );
