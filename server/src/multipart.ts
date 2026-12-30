export interface MultipartFields {
  get(name: string): FormDataEntryValue | null;
  getFile(name: string): File | null;
  getString(name: string): string;
}

function wrapFormData(form: FormData): MultipartFields {
  return {
    get: (name: string) => form.get(name),
    getFile: (name: string) => {
      const entry = form.get(name);
      return entry instanceof File ? entry : null;
    },
    getString: (name: string) => {
      const entry = form.get(name);
      return typeof entry === "string" ? entry : "";
    },
  };
}

function wrapParsedObject(record: Record<string, unknown>): MultipartFields {
  const get = (name: string): FormDataEntryValue | null => {
    const raw = record[name];
    const first = Array.isArray(raw) ? raw[0] : raw;
    if (first instanceof File || typeof first === "string") return first;
    if (typeof first === "number" || typeof first === "boolean") return String(first);
    return null;
  };

  return {
    get,
    getFile: (name: string) => {
      const val = get(name);
      return val instanceof File ? val : null;
    },
    getString: (name: string) => {
      const val = get(name);
      return typeof val === "string" ? val : "";
    },
  };
}

/**
 * Reads multipart/form-data fields from either Elysia's pre-parsed `body`
 * (populated when global hooks access `ctx.body`, consuming `request.body`)
 * or directly from `request.formData()` when the body has not been consumed.
 */
export async function readMultipartFields(
  request: Request,
  parsedBody: unknown
): Promise<MultipartFields | null> {
  if (parsedBody instanceof FormData) {
    return wrapFormData(parsedBody);
  }

  const contentType = (request.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("multipart/form-data")) {
    return null;
  }

  if (parsedBody && typeof parsedBody === "object" && !Array.isArray(parsedBody)) {
    return wrapParsedObject(parsedBody as Record<string, unknown>);
  }

  if ((parsedBody === undefined || parsedBody === null) && !request.bodyUsed) {
    try {
      return wrapFormData(await request.formData());
    } catch {
      return null;
    }
  }

  return null;
}
