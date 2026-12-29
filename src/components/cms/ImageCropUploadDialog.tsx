import { useCallback, useEffect, useRef, useState } from "react";
import Cropper, { type Area } from "react-easy-crop";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { uploadCmsMedia } from "@/services/cms/cmsService";
import type { CmsMediaItem } from "@/services/cms/types";
import { Crop, Loader2, UploadCloud } from "lucide-react";
import { toast } from "sonner";

const ASPECT_PRESETS: Array<{ label: string; value: string; ratio: number | undefined }> = [
  { label: "16:9", value: "16:9", ratio: 16 / 9 },
  { label: "4:3", value: "4:3", ratio: 4 / 3 },
  { label: "1:1", value: "1:1", ratio: 1 },
  { label: "Bebas", value: "free", ratio: undefined },
];

async function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const cleanup = () => {
      img.onload = null;
      img.onerror = null;
    };
    img.onload = () => {
      cleanup();
      resolve(img);
    };
    img.onerror = () => {
      cleanup();
      reject(new Error("Gagal membaca gambar"));
    };
    img.src = src;
  });
}

async function detectImageBlob(blob: Blob): Promise<{ ext: string; mime: string }> {
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return { ext: "jpg", mime: "image/jpeg" };
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => bytes[i] === v)) {
    return { ext: "png", mime: "image/png" };
  }
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const webp = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (riff === "RIFF" && webp === "WEBP") return { ext: "webp", mime: "image/webp" };
  throw new Error("Format gambar hasil crop tidak didukung");
}

async function cropAndEncodeWebp(
  image: HTMLImageElement,
  cropArea: Area,
  maxWidth: number,
  quality: number
): Promise<{ blob: Blob; width: number; height: number }> {
  const scale = cropArea.width > maxWidth ? maxWidth / cropArea.width : 1;
  const targetWidth = Math.max(1, Math.round(cropArea.width * scale));
  const targetHeight = Math.max(1, Math.round(cropArea.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas tidak didukung browser");

  ctx.drawImage(
    image,
    cropArea.x,
    cropArea.y,
    cropArea.width,
    cropArea.height,
    0,
    0,
    targetWidth,
    targetHeight
  );

  const encode = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  let blob = await encode("image/webp");
  if (!blob) blob = await encode("image/jpeg");
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error("Gagal mengonversi gambar");
  return { blob, width: targetWidth, height: targetHeight };
}

interface ImageCropUploadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultFolder?: string;
  defaultAspect?: "16:9" | "4:3" | "1:1" | "free";
  onUploaded: (media: CmsMediaItem) => void;
}

export function ImageCropUploadDialog({
  open,
  onOpenChange,
  defaultFolder = "general",
  defaultAspect = "16:9",
  onUploaded,
}: ImageCropUploadDialogProps) {
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [fileName, setFileName] = useState("image");
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [aspectKey, setAspectKey] = useState<string>(defaultAspect);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [altText, setAltText] = useState("");
  const [folder, setFolder] = useState(defaultFolder);
  const [uploading, setUploading] = useState(false);

  const activeRatio = ASPECT_PRESETS.find((p) => p.value === aspectKey)?.ratio;
  const mountedRef = useRef(true);
  const uploadAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      uploadAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (imageSrc) URL.revokeObjectURL(imageSrc);
    };
  }, [imageSrc]);

  const reset = () => {
    setImageSrc(null);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setCroppedAreaPixels(null);
    setAltText("");
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Pilih file gambar JPG, PNG, atau WebP.");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      toast.error("Ukuran file sumber maksimal 15MB sebelum kompresi WebP.");
      return;
    }
    setFileName(file.name.replace(/\.[^.]+$/, ""));
    setImageSrc(URL.createObjectURL(file));
    setCrop({ x: 0, y: 0 });
    setZoom(1);
  };

  const onCropComplete = useCallback((_: Area, areaPixels: Area) => {
    setCroppedAreaPixels(areaPixels);
  }, []);

  const handleUpload = async () => {
    if (!imageSrc || !croppedAreaPixels) {
      toast.error("Pilih gambar terlebih dahulu.");
      return;
    }
    const controller = new AbortController();
    uploadAbortRef.current = controller;
    let image: HTMLImageElement | null = null;
    setUploading(true);
    try {
      image = await loadImage(imageSrc);
      if (controller.signal.aborted) return;
      const main = await cropAndEncodeWebp(image, croppedAreaPixels, 1600, 0.84);
      if (controller.signal.aborted || !mountedRef.current) return;
      const thumb = await cropAndEncodeWebp(image, croppedAreaPixels, 480, 0.78);
      if (controller.signal.aborted || !mountedRef.current) return;

      const mainType = await detectImageBlob(main.blob);
      const thumbType = await detectImageBlob(thumb.blob);
      const formData = new FormData();
      formData.append("file", new File([main.blob], `${fileName}.${mainType.ext}`, { type: mainType.mime }));
      formData.append("thumb", new File([thumb.blob], `${fileName}_thumb.${thumbType.ext}`, { type: thumbType.mime }));
      formData.append("alt_text", altText.trim());
      formData.append("folder", folder);
      formData.append("width", String(main.width));
      formData.append("height", String(main.height));

      const uploaded = await uploadCmsMedia(formData, { signal: controller.signal });
      if (controller.signal.aborted || !mountedRef.current) return;
      toast.success(`Gambar terunggah (${main.width}×${main.height}px)`);
      onUploaded(uploaded);
      reset();
      onOpenChange(false);
    } catch (err) {
      if (controller.signal.aborted || !mountedRef.current) return;
      toast.error(err instanceof Error ? err.message : "Gagal mengunggah gambar");
    } finally {
      if (image) image.src = "";
      if (uploadAbortRef.current === controller) uploadAbortRef.current = null;
      if (mountedRef.current) setUploading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          uploadAbortRef.current?.abort();
          reset();
        }
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-2xl rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-foreground">
            <Crop className="h-4 w-4 text-primary" />
            Upload, Crop &amp; Kompres Gambar
          </DialogTitle>
          <DialogDescription>
            Pemotongan dan kompresi dilakukan langsung di browser agar hemat CPU/RAM server. Output WebP (fallback PNG/JPEG otomatis jika browser tidak mendukung), maks. 1600px + thumbnail 480px.
          </DialogDescription>
        </DialogHeader>

        {!imageSrc ? (
          <label className="flex flex-col items-center justify-center gap-3 h-56 rounded-2xl border-2 border-dashed border-border bg-muted/60 hover:border-primary hover:bg-primary/5 transition-colors cursor-pointer">
            <UploadCloud className="h-9 w-9 text-primary" />
            <div className="text-center px-4">
              <p className="text-sm font-semibold text-foreground">Klik untuk pilih gambar</p>
              <p className="text-xs text-muted-foreground mt-1">JPG, PNG, atau WebP • Otomatis diubah ke WebP</p>
            </div>
            <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleFileChange} />
          </label>
        ) : (
          <div className="space-y-4">
            <div className="relative h-72 w-full overflow-hidden rounded-2xl bg-[#111318]">
              <Cropper
                image={imageSrc}
                crop={crop}
                zoom={zoom}
                aspect={activeRatio}
                onCropChange={setCrop}
                onZoomChange={setZoom}
                onCropComplete={onCropComplete}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                {ASPECT_PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => setAspectKey(preset.value)}
                    className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                      aspectKey === preset.value
                        ? "bg-foreground text-background"
                        : "bg-muted/60 text-muted-foreground hover:bg-neutral-200"
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 min-w-[160px]">
                <span className="text-xs text-muted-foreground">Zoom</span>
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.05}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="w-full accent-primary"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="cms-media-alt">Alt Text (SEO &amp; Aksesibilitas)</Label>
                <Input
                  id="cms-media-alt"
                  value={altText}
                  onChange={(e) => setAltText(e.target.value)}
                  placeholder="Contoh: Teknisi mengganti thermal paste laptop"
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Folder</Label>
                <Select value={folder} onValueChange={setFolder}>
                  <SelectTrigger className="rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="landing">Landing Page</SelectItem>
                    <SelectItem value="blog">Blog</SelectItem>
                    <SelectItem value="general">Umum</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2">
          {imageSrc && (
            <Button type="button" variant="outline" onClick={reset} disabled={uploading} className="rounded-xl">
              Ganti File
            </Button>
          )}
          <Button
            type="button"
            onClick={() => void handleUpload()}
            disabled={!imageSrc || uploading}
            className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            {uploading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
                Mengunggah...
              </>
            ) : (
              "Crop & Simpan WebP"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
