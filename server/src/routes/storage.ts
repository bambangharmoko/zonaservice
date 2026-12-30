/* eslint-disable @typescript-eslint/no-explicit-any */
import { Elysia, t } from "elysia";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { config } from "../config";
import { getAuthUser, isApprovedStaff } from "../auth";
import { detectImageFormat, mimeForImageFormat } from "../imageValidation";
import { readMultipartFields } from "../multipart";

const ALLOWED_BUCKETS = new Set(["unit-photos", "ads-banners", "cms-media"]);
const SAFE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp"]);
const MAX_FILE_SIZE = 5 * 1024 * 1024;

function sanitizePath(raw: string): string {
  const parts = raw.split("/").filter((p) => p && p !== "." && p !== "..");
  if (parts.some((p) => !/^[a-zA-Z0-9._-]+$/.test(p))) {
    throw new Error("Path file tidak valid");
  }
  return parts.join("/");
}

function bucketDir(bucket: string) {
  if (!ALLOWED_BUCKETS.has(bucket)) throw new Error("Bucket tidak dikenal");
  return path.join(config.uploadDir, bucket);
}

export async function ensureUploadDirs() {
  for (const bucket of ALLOWED_BUCKETS) {
    await mkdir(bucketDir(bucket), { recursive: true });
  }
}

export const storageRoutes = new Elysia()
  .post(
    "/api/v1/storage/:bucket/*",
    async ({ params, body, request, set }: any) => {
      const user = await getAuthUser(request);
      if (!isApprovedStaff(user)) {
        set.status = 403;
        return { data: null, error: { message: "Hanya staf terverifikasi yang dapat mengunggah file", code: "FORBIDDEN", status: 403 } };
      }
      try {
        const bucket = String(params.bucket || "");
        const rel = sanitizePath(String(params["*"] || ""));
        if (!rel) throw new Error("Path wajib diisi");
        const form = await readMultipartFields(request, body);
        if (!form) throw new Error("Format request harus multipart/form-data");
        const file = form.getFile("file");
        if (!file) throw new Error("File wajib dikirim");
        if (file.size === 0) throw new Error("File gambar tidak boleh kosong");
        if (file.size > MAX_FILE_SIZE) throw new Error("Ukuran file maksimal 5MB");
        const ext = (rel.split(".").pop() || "").toLowerCase();
        if (!SAFE_EXTENSIONS.has(ext)) throw new Error(`Ekstensi file tidak diizinkan: ${ext}`);
        const dir = bucketDir(bucket);
        const dest = path.join(dir, rel);
        if (!dest.startsWith(dir + path.sep) && dest !== dir) throw new Error("Path file tidak valid");
        const buf = Buffer.from(await file.arrayBuffer());
        // Validate the actual bytes, not the browser filename/MIME (canvas/camera outputs can be mislabeled).
        if (!detectImageFormat(buf)) throw new Error("Isi file bukan gambar yang valid");
        await mkdir(path.dirname(dest), { recursive: true });
        await writeFile(dest, buf);
        return { data: { path: `${bucket}/${rel}`, fullPath: `${bucket}/${rel}` }, error: null };
      } catch (err: any) {
        set.status = 400;
        return { data: null, error: { message: err?.message || "Upload gagal", code: "UPLOAD_ERROR", status: 400 } };
      }
    },
    { detail: { tags: ["Storage"], summary: "Upload file to bucket (multipart/form-data with field 'file')" } }
  )
  .post(
    "/api/v1/storage/:bucket/remove",
    async ({ params, body, request, set }: any) => {
      const user = await getAuthUser(request);
      if (!isApprovedStaff(user)) {
        set.status = 403;
        return { data: null, error: { message: "Hanya staf terverifikasi yang dapat menghapus file", code: "FORBIDDEN", status: 403 } };
      }
      try {
        const bucket = String(params.bucket || "");
        const dir = bucketDir(bucket);
        const paths: string[] = Array.isArray(body?.paths) ? body.paths : [];
        for (const p of paths) {
          const rel = sanitizePath(String(p || "").replace(/^\/+/, "").replace(new RegExp(`^${bucket}/`), ""));
          const dest = path.join(dir, rel);
          if (!dest.startsWith(dir + path.sep)) continue;
          await rm(dest, { force: true });
        }
        return { data: [], error: null };
      } catch (err: any) {
        set.status = 400;
        return { data: null, error: { message: err?.message || "Hapus file gagal", code: "DELETE_ERROR", status: 400 } };
      }
    },
    { body: t.Any(), detail: { tags: ["Storage"], summary: "Delete files in a bucket" } }
  )
  .get(
    "/api/v1/storage/:bucket/list",
    async ({ params, query, request, set }: any) => {
      const user = await getAuthUser(request);
      if (!isApprovedStaff(user)) {
        set.status = 403;
        return { data: null, error: { message: "Hanya staf terverifikasi yang dapat melihat file", code: "FORBIDDEN", status: 403 } };
      }
      try {
        const bucket = String(params.bucket || "");
        const dir = bucketDir(bucket);
        const folder = sanitizePath(String(query?.prefix || ""));
        const target = folder ? path.join(dir, folder) : dir;
        if (!existsSync(target)) return { data: [], error: null };
        const entries = await readdir(target, { withFileTypes: true });
        return {
          data: entries.map((e) => ({ name: e.name, id: null, fullPath: `${bucket}/${folder ? `${folder}/` : ""}${e.name}` })),
          error: null,
        };
      } catch (err: any) {
        set.status = 400;
        return { data: null, error: { message: err?.message || "List file gagal", code: "LIST_ERROR", status: 400 } };
      }
    },
    { detail: { tags: ["Storage"], summary: "List files in bucket folder (query prefix)" } }
  );

export async function serveUpload(bucket: string, relRaw: string, set: any) {
  try {
    if (!ALLOWED_BUCKETS.has(bucket)) {
      set.status = 404;
      return new Response("Not found", { status: 404 });
    }
    const rel = sanitizePath(relRaw);
    const dir = bucketDir(bucket);
    const dest = path.join(dir, rel);
    if (!dest.startsWith(dir + path.sep)) {
      set.status = 404;
      return new Response("Not found", { status: 404 });
    }
    if (!existsSync(dest)) {
      set.status = 404;
      return new Response("Not found", { status: 404 });
    }
    await stat(dest);
    const file = Bun.file(dest);
    const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const format = detectImageFormat(head);
    const headers: Record<string, string> = {};
    if (format) headers["Content-Type"] = mimeForImageFormat(format);
    return new Response(file, { headers });
  } catch {
    set.status = 404;
    return new Response("Not found", { status: 404 });
  }
}
