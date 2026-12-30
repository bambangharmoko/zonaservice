/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { detectImageFormat } from "./imageValidation";
import { readMultipartFields } from "./multipart";

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const WEBP_BYTES = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

describe("readMultipartFields", () => {
  test("extracts fields from Elysia pre-parsed multipart object even when request.bodyUsed is true", async () => {
    const raw = new FormData();
    const mainFile = new File([PNG_BYTES], "cover.png", { type: "image/png" });
    const thumbFile = new File([WEBP_BYTES], "cover_thumb.webp", { type: "image/webp" });
    raw.append("file", mainFile);
    const req = new Request("http://localhost/api/v1/cms/admin/media", {
      method: "POST",
      body: raw,
    });
    // Real HTTP requests carry Content-Type on the wire; read it before consuming
    // because Bun clears lazy Content-Type if formData() is consumed first.
    expect(req.headers.get("content-type")).toContain("multipart/form-data");
    // Simulate Elysia consuming the request stream before invoking the route handler.
    await req.formData();
    expect(req.bodyUsed).toBe(true);

    const parsedBody = {
      file: mainFile,
      thumb: thumbFile,
      alt_text: "Teknisi servis laptop",
      folder: "blog",
      width: "1600",
      height: "900",
    };

    const fields = await readMultipartFields(req, parsedBody);
    expect(fields).not.toBeNull();
    expect(fields!.getFile("file")).toBe(mainFile);
    expect(fields!.getFile("thumb")).toBe(thumbFile);
    expect(fields!.getString("alt_text")).toBe("Teknisi servis laptop");
    expect(fields!.getString("folder")).toBe("blog");
    expect(fields!.getString("width")).toBe("1600");
    expect(fields!.getString("height")).toBe("900");
    expect(fields!.getFile("missing")).toBeNull();
    expect(fields!.getString("missing")).toBe("");
  });

  test("falls back to request.formData() when parsedBody is undefined and body is unread", async () => {
    const fd = new FormData();
    fd.append("file", new File([WEBP_BYTES], "photo.webp", { type: "image/webp" }));
    fd.append("folder", "landing");

    const req = new Request("http://localhost/api/v1/cms/admin/media", {
      method: "POST",
      body: fd,
    });
    expect(req.bodyUsed).toBe(false);

    const fields = await readMultipartFields(req, undefined);
    expect(fields).not.toBeNull();
    const file = fields!.getFile("file");
    expect(file).toBeInstanceOf(File);
    expect(file?.name).toBe("photo.webp");
    expect(fields!.getString("folder")).toBe("landing");
  });

  test("wraps a FormData instance passed directly as parsedBody", async () => {
    const fd = new FormData();
    const file = new File([PNG_BYTES], "direct.png", { type: "image/png" });
    fd.append("file", file);
    fd.append("alt_text", "direct upload");

    const req = new Request("http://localhost/api/v1/cms/admin/media", {
      method: "POST",
    });

    const fields = await readMultipartFields(req, fd);
    expect(fields).not.toBeNull();
    expect(fields!.getFile("file")?.name).toBe("direct.png");
    expect(fields!.getString("alt_text")).toBe("direct upload");
  });

  test("returns first entry for duplicate field names matching FormData.get()", async () => {
    const firstFile = new File([PNG_BYTES], "first.png", { type: "image/png" });
    const secondFile = new File([WEBP_BYTES], "second.webp", { type: "image/webp" });
    const req = new Request("http://localhost/api/v1/cms/admin/media", {
      method: "POST",
      headers: { "Content-Type": "multipart/form-data; boundary=----test" },
    });

    const fields = await readMultipartFields(req, {
      file: [firstFile, secondFile],
      folder: ["blog", "general"],
    });
    expect(fields).not.toBeNull();
    expect(fields!.getFile("file")).toBe(firstFile);
    expect(fields!.getString("folder")).toBe("blog");
  });

  test("handles empty strings and primitive values cleanly", async () => {
    const req = new Request("http://localhost/api/v1/cms/admin/media", {
      method: "POST",
      headers: { "Content-Type": "multipart/form-data; boundary=----test" },
    });

    const fields = await readMultipartFields(req, {
      alt_text: "",
      width: 1200,
      height: 800,
      featured: true,
      file: "not-a-file",
    });
    expect(fields).not.toBeNull();
    expect(fields!.getString("alt_text")).toBe("");
    expect(fields!.getString("width")).toBe("1200");
    expect(fields!.getString("height")).toBe("800");
    expect(fields!.getString("featured")).toBe("true");
    expect(fields!.getFile("file")).toBeNull();
  });

  test("returns null for non-multipart Content-Type and empty requests", async () => {
    const jsonReq = new Request("http://localhost/api/v1/cms/admin/media", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file: "abc" }),
    });
    expect(await readMultipartFields(jsonReq, { file: "abc" })).toBeNull();

    const emptyReq = new Request("http://localhost/api/v1/cms/admin/media", {
      method: "POST",
    });
    expect(await readMultipartFields(emptyReq, undefined)).toBeNull();
  });

  test("works inside Elysia with a global onAfterResponse hook reading ctx.body (auditHooks regression)", async () => {
    const auditLikeHook = new Elysia({ name: "audit-like-hook" }).onAfterResponse(
      { as: "global" },
      (ctx: any) => {
        void ctx.body;
      }
    );

    const app = new Elysia()
      .use(auditLikeHook)
      .post("/upload", async ({ body, request, set }: any) => {
        const form = await readMultipartFields(request, body);
        if (!form) {
          set.status = 400;
          return { error: "Format request harus multipart/form-data" };
        }
        const file = form.getFile("file");
        if (!file) {
          set.status = 400;
          return { error: "File wajib dikirim" };
        }
        const fileFormat = detectImageFormat(Buffer.from(await file.arrayBuffer()));
        const thumb = form.getFile("thumb");
        const thumbFormat = thumb
          ? detectImageFormat(Buffer.from(await thumb.arrayBuffer()))
          : null;
        return {
          bodyUsed: request.bodyUsed,
          fileFormat,
          thumbFormat,
          alt_text: form.getString("alt_text"),
          folder: form.getString("folder"),
          width: form.getString("width"),
          height: form.getString("height"),
        };
      });

    // Multi-field CMS upload
    const cmsForm = new FormData();
    cmsForm.append("file", new File([PNG_BYTES], "main.png", { type: "image/png" }));
    cmsForm.append("thumb", new File([WEBP_BYTES], "thumb.webp", { type: "image/webp" }));
    cmsForm.append("alt_text", "Thermal paste");
    cmsForm.append("folder", "blog");
    cmsForm.append("width", "1600");
    cmsForm.append("height", "900");

    const cmsRes = await app.handle(
      new Request("http://localhost/upload", { method: "POST", body: cmsForm })
    );
    expect(cmsRes.status).toBe(200);
    expect(await cmsRes.json()).toEqual({
      bodyUsed: true,
      fileFormat: "png",
      thumbFormat: "webp",
      alt_text: "Thermal paste",
      folder: "blog",
      width: "1600",
      height: "900",
    });

    // Single-field Storage upload
    const storageForm = new FormData();
    storageForm.append("file", new File([WEBP_BYTES], "banner.webp", { type: "image/webp" }));
    const storageRes = await app.handle(
      new Request("http://localhost/upload", { method: "POST", body: storageForm })
    );
    expect(storageRes.status).toBe(200);
    expect(await storageRes.json()).toEqual({
      bodyUsed: true,
      fileFormat: "webp",
      thumbFormat: null,
      alt_text: "",
      folder: "",
      width: "",
      height: "",
    });

    // Non-multipart JSON request rejected with 400
    const jsonRes = await app.handle(
      new Request("http://localhost/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file: "nope" }),
      })
    );
    expect(jsonRes.status).toBe(400);
    expect(await jsonRes.json()).toEqual({
      error: "Format request harus multipart/form-data",
    });
  });
});
