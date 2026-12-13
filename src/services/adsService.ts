import { supabase } from "@/integrations/supabase/client";

export const ADS_BUCKET = "ads-banners";
export const ADS_MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
export const ADS_ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const PUBLIC_AD_DISMISSED_KEY = "zs_public_ad_dismissed";
export const PUBLIC_ADS_SYNC_CHANNEL = "public-ads-sync";

export interface PublicAd {
  id: string;
  title: string;
  image_url: string;
  storage_path: string;
  target_url: string | null;
  is_active: boolean;
  start_date: string | null;
  end_date: string | null;
  view_count: number;
  click_count: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type AdScheduleStatus = "active" | "scheduled" | "expired" | "inactive";

export function validateAdImageFile(file: File): string | null {
  if (!ADS_ALLOWED_MIME_TYPES.includes(file.type as (typeof ADS_ALLOWED_MIME_TYPES)[number])) {
    return "Format file tidak didukung. Gunakan JPG, PNG, atau WEBP.";
  }
  if (file.size > ADS_MAX_FILE_SIZE_BYTES) {
    return "Ukuran gambar maksimal 5 MB.";
  }
  return null;
}

/**
 * Validates and normalizes optional CTA URLs so only safe HTTP(S) or relative paths are stored/opened.
 */
export function sanitizeTargetUrl(rawUrl: string | null | undefined): string | null {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function isAdWithinSchedule(
  ad: Pick<PublicAd, "is_active" | "start_date" | "end_date">,
  nowMs: number = Date.now()
): boolean {
  if (!ad.is_active) return false;

  if (ad.start_date) {
    const startMs = new Date(ad.start_date).getTime();
    if (!Number.isNaN(startMs) && nowMs < startMs) return false;
  }

  if (ad.end_date) {
    const endMs = new Date(ad.end_date).getTime();
    if (!Number.isNaN(endMs) && nowMs > endMs) return false;
  }

  return true;
}

export function getAdScheduleStatus(
  ad: Pick<PublicAd, "is_active" | "start_date" | "end_date">,
  nowMs: number = Date.now()
): AdScheduleStatus {
  if (!ad.is_active) return "inactive";
  if (ad.start_date) {
    const startMs = new Date(ad.start_date).getTime();
    if (!Number.isNaN(startMs) && nowMs < startMs) return "scheduled";
  }
  if (ad.end_date) {
    const endMs = new Date(ad.end_date).getTime();
    if (!Number.isNaN(endMs) && nowMs > endMs) return "expired";
  }
  return "active";
}

function getFileExtension(file: File): string {
  const fromName = file.name.split(".").pop()?.toLowerCase();
  if (fromName && ["jpg", "jpeg", "png", "webp"].includes(fromName)) {
    return fromName;
  }
  if (file.type === "image/png") return "png";
  if (file.type === "image/webp") return "webp";
  return "jpg";
}

export async function uploadAdBanner(
  file: File
): Promise<{ imageUrl: string; storagePath: string }> {
  const validationError = validateAdImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const ext = getFileExtension(file);
  const uniqueName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
  const storagePath = `banners/${uniqueName}`;

  const { error: uploadError } = await supabase.storage
    .from(ADS_BUCKET)
    .upload(storagePath, file, {
      contentType: file.type,
      cacheControl: "31536000",
      upsert: false,
    });

  if (uploadError) {
    throw new Error(`Gagal mengupload gambar iklan: ${uploadError.message}`);
  }

  const { data: urlData } = supabase.storage
    .from(ADS_BUCKET)
    .getPublicUrl(storagePath);

  if (!urlData?.publicUrl) {
    throw new Error("Gagal mendapatkan URL publik gambar iklan.");
  }

  return {
    imageUrl: urlData.publicUrl,
    storagePath,
  };
}

export async function removeAdBannerFromStorage(
  storagePath: string | null | undefined
): Promise<void> {
  const trimmed = (storagePath || "").trim();
  if (!trimmed) return;

  const { error } = await supabase.storage.from(ADS_BUCKET).remove([trimmed]);
  if (error) {
    console.warn("[AdsService] Failed to remove old banner from storage:", error.message);
  }
}

/**
 * Broadcasts an ad catalog change to anonymous public landing visitors
 * (since anon RLS only permits reading active rows, broadcast ensures
 * deactivation/deletion/schedule changes also propagate immediately).
 */
export async function notifyPublicAdsChanged(): Promise<void> {
  try {
    const channel = supabase.channel(PUBLIC_ADS_SYNC_CHANNEL);
    await new Promise<void>((resolve) => {
      const timeout = window.setTimeout(() => resolve(), 1500);
      channel.subscribe((status) => {
        if (status === "SUBSCRIBED") {
          window.clearTimeout(timeout);
          resolve();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          window.clearTimeout(timeout);
          resolve();
        }
      });
    });

    await channel.send({
      type: "broadcast",
      event: "ads_changed",
      payload: { timestamp: Date.now() },
    });

    await supabase.removeChannel(channel);
  } catch (err) {
    console.warn("[AdsService] Non-fatal broadcast sync warning:", err);
  }
}

export async function listAllAds(): Promise<PublicAd[]> {
  const { data, error } = await supabase
    .from("public_ads")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  return (data || []) as PublicAd[];
}

export async function listActivePublicAds(): Promise<PublicAd[]> {
  const { data, error } = await supabase
    .from("public_ads")
    .select("*")
    .eq("is_active", true)
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  const nowMs = Date.now();
  return ((data || []) as PublicAd[]).filter((ad) => isAdWithinSchedule(ad, nowMs));
}

export interface CreatePublicAdInput {
  title: string;
  file: File;
  targetUrl?: string | null;
  isActive: boolean;
  startDate?: string | null;
  endDate?: string | null;
  createdBy: string | null;
}

export async function createPublicAd(input: CreatePublicAdInput): Promise<PublicAd> {
  const cleanTitle = input.title.trim();
  if (!cleanTitle) {
    throw new Error("Judul kampanye iklan wajib diisi.");
  }

  let cleanTargetUrl: string | null = null;
  if (input.targetUrl && input.targetUrl.trim()) {
    cleanTargetUrl = sanitizeTargetUrl(input.targetUrl);
    if (!cleanTargetUrl) {
      throw new Error("Format Tautan Tujuan tidak valid. Gunakan URL http:// atau https://.");
    }
  }

  const { imageUrl, storagePath } = await uploadAdBanner(input.file);

  const { data, error } = await supabase
    .from("public_ads")
    .insert({
      title: cleanTitle,
      image_url: imageUrl,
      storage_path: storagePath,
      target_url: cleanTargetUrl,
      is_active: input.isActive,
      start_date: input.startDate || null,
      end_date: input.endDate || null,
      created_by: input.createdBy,
    })
    .select("*")
    .single();

  if (error) {
    await removeAdBannerFromStorage(storagePath);
    throw new Error(`Gagal menyimpan iklan: ${error.message}`);
  }

  void notifyPublicAdsChanged();
  return data as PublicAd;
}

export interface UpdatePublicAdInput {
  id: string;
  title: string;
  existingImageUrl: string;
  existingStoragePath: string;
  newFile?: File | null;
  targetUrl?: string | null;
  isActive: boolean;
  startDate?: string | null;
  endDate?: string | null;
}

export async function updatePublicAd(input: UpdatePublicAdInput): Promise<PublicAd> {
  const cleanTitle = input.title.trim();
  if (!cleanTitle) {
    throw new Error("Judul kampanye iklan wajib diisi.");
  }

  let cleanTargetUrl: string | null = null;
  if (input.targetUrl && input.targetUrl.trim()) {
    cleanTargetUrl = sanitizeTargetUrl(input.targetUrl);
    if (!cleanTargetUrl) {
      throw new Error("Format Tautan Tujuan tidak valid. Gunakan URL http:// atau https://.");
    }
  }

  let nextImageUrl = input.existingImageUrl;
  let nextStoragePath = input.existingStoragePath;
  let uploadedNewPath: string | null = null;

  if (input.newFile) {
    const uploaded = await uploadAdBanner(input.newFile);
    nextImageUrl = uploaded.imageUrl;
    nextStoragePath = uploaded.storagePath;
    uploadedNewPath = uploaded.storagePath;
  }

  const { data, error } = await supabase
    .from("public_ads")
    .update({
      title: cleanTitle,
      image_url: nextImageUrl,
      storage_path: nextStoragePath,
      target_url: cleanTargetUrl,
      is_active: input.isActive,
      start_date: input.startDate || null,
      end_date: input.endDate || null,
    })
    .eq("id", input.id)
    .select("*")
    .single();

  if (error) {
    if (uploadedNewPath) {
      await removeAdBannerFromStorage(uploadedNewPath);
    }
    throw new Error(`Gagal memperbarui iklan: ${error.message}`);
  }

  if (uploadedNewPath && input.existingStoragePath && input.existingStoragePath !== uploadedNewPath) {
    await removeAdBannerFromStorage(input.existingStoragePath);
  }

  void notifyPublicAdsChanged();
  return data as PublicAd;
}

export async function togglePublicAdStatus(id: string, isActive: boolean): Promise<PublicAd> {
  const { data, error } = await supabase
    .from("public_ads")
    .update({ is_active: isActive })
    .eq("id", id)
    .select("*")
    .single();

  if (error) {
    throw new Error(`Gagal mengubah status iklan: ${error.message}`);
  }

  void notifyPublicAdsChanged();
  return data as PublicAd;
}

export async function deletePublicAd(ad: Pick<PublicAd, "id" | "storage_path">): Promise<void> {
  const { error } = await supabase.from("public_ads").delete().eq("id", ad.id);
  if (error) {
    throw new Error(`Gagal menghapus iklan: ${error.message}`);
  }

  await removeAdBannerFromStorage(ad.storage_path);
  void notifyPublicAdsChanged();
}

export async function trackPublicAdMetric(
  adId: string,
  metric: "view" | "click"
): Promise<void> {
  try {
    await supabase.rpc("increment_public_ad_metric", {
      _ad_id: adId,
      _metric: metric,
    });
  } catch {
    // Non-blocking telemetry
  }
}
