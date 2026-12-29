
export const MAX_TITLE_LEN = 200;
export const MAX_SUBTITLE_LEN = 500;
export const MAX_BODY_LEN = 20_000;
export const MAX_URL_LEN = 1000;
export const MAX_ALT_LEN = 300;
export const MAX_META_BYTES = 10_000;
export const MAX_CHANGE_SUMMARY_LEN = 300;
export const MAX_EXCERPT_LEN = 2000;
export const MAX_CONTENT_LEN = 1_000_000;
export const MAX_SEO_TITLE_LEN = 200;
export const MAX_SEO_DESC_LEN = 1000;
export const MAX_AUTHOR_LEN = 120;
export const MAX_TAG_LEN = 50;
export const MAX_CATEGORY_NAME_LEN = 120;
export const MAX_CATEGORY_DESC_LEN = 500;
export const MAX_SETTINGS_BYTES = 50_000;

export function lengthError(value: unknown, max: number, field: string): string | null {
  if (value === undefined || value === null) return null;
  const str = typeof value === "string" ? value : JSON.stringify(value);
  return str.length > max ? `${field} maksimal ${max} karakter` : null;
}
