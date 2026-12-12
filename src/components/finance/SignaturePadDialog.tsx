import { useEffect, useRef, useState } from "react";
import { FinanceSettings, financeService } from "@/services/financeService";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  PenTool,
  Upload,
  Link2,
  Trash2,
  Landmark,
  Check,
  Eraser,
} from "lucide-react";
import { toast } from "sonner";

interface SignaturePadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: FinanceSettings;
  userId?: string;
  onSaved: (updated: FinanceSettings) => void;
}

export function SignaturePadDialog({
  open,
  onOpenChange,
  settings,
  userId,
  onSaved,
}: SignaturePadDialogProps) {
  const [signatureUrl, setSignatureUrl] = useState<string>(
    settings.digital_signature_url || ""
  );
  const [signerName, setSignerName] = useState(
    settings.signer_name || "Bambang Harmoko"
  );
  const [signerTitle, setSignerTitle] = useState(
    settings.signer_title || "Finance"
  );
  const [bankName, setBankName] = useState(settings.bank_name || "Bank Mandiri");
  const [bankAccountNumber, setBankAccountNumber] = useState(
    settings.bank_account_number || "1490013639838"
  );
  const [bankAccountHolder, setBankAccountHolder] = useState(
    settings.bank_account_holder || "BAMBANG HARMOKO"
  );
  const [saving, setSaving] = useState(false);

  // Canvas drawing state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);

  useEffect(() => {
    if (open) {
      setSignatureUrl(settings.digital_signature_url || "");
      setSignerName(settings.signer_name || "Bambang Harmoko");
      setSignerTitle(settings.signer_title || "Finance");
      setBankName(settings.bank_name || "Bank Mandiri");
      setBankAccountNumber(settings.bank_account_number || "1490013639838");
      setBankAccountHolder(settings.bank_account_holder || "BAMBANG HARMOKO");
      setHasDrawn(false);
    }
  }, [open, settings]);

  // Upload image and resize neatly to lightweight PNG Data URL
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Pilih file gambar (PNG, JPG, WebP, atau SVG)");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 420;
        const maxH = 180;
        const scale = Math.min(maxW / img.width, maxH / img.height, 1);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/png");
        setSignatureUrl(dataUrl);
        toast.success("Gambar tanda tangan berhasil dimuat");
      };
      img.onerror = () => toast.error("Gagal membaca file gambar");
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  };

  // Drawing handlers on canvas
  const getPointerPos = (
    e: React.PointerEvent<HTMLCanvasElement>,
    canvas: HTMLCanvasElement
  ) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.setPointerCapture(e.pointerId);
    const { x, y } = getPointerPos(e, canvas);
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x, y);
    setIsDrawing(true);
    setHasDrawn(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { x, y } = getPointerPos(e, canvas);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    setIsDrawing(false);
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const applyCanvasSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasDrawn) {
      toast.error("Gambar tanda tangan pada kanvas terlebih dahulu");
      return;
    }
    const dataUrl = canvas.toDataURL("image/png");
    setSignatureUrl(dataUrl);
    toast.success("Tanda tangan kanvas diterapkan ke pratinjau");
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await financeService.saveFinanceSettings({
        digital_signature_url: signatureUrl.trim() || null,
        signer_name: signerName.trim() || "Bambang Harmoko",
        signer_title: signerTitle.trim() || "Finance",
        bank_name: bankName.trim() || "Bank Mandiri",
        bank_account_number: bankAccountNumber.trim() || "1490013639838",
        bank_account_holder: bankAccountHolder.trim() || "BAMBANG HARMOKO",
        updated_by: userId || null,
      });
      toast.success("Pengaturan Tanda Tangan Digital & Rekening berhasil disimpan!");
      onSaved(updated);
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err?.message || "Gagal menyimpan pengaturan");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold">
            <PenTool className="h-5 w-5 text-primary" />
            Pengaturan Tanda Tangan Digital & Rekening Penawaran
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-1 text-xs">
          {/* Preview TTD Digital Saat Ini */}
          <div className="p-3 rounded-lg border bg-muted/30 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground">
                Pratinjau Tanda Tangan Digital Saat Ini
              </span>
              {signatureUrl && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-destructive hover:bg-destructive/10 text-[11px]"
                  onClick={() => setSignatureUrl("")}
                >
                  <Trash2 className="h-3.5 w-3.5 mr-1" /> Hapus TTD
                </Button>
              )}
            </div>

            <div className="bg-white rounded border border-dashed border-neutral-300 h-24 flex items-center justify-center p-2">
              {signatureUrl ? (
                <img
                  src={signatureUrl}
                  alt="Tanda Tangan Digital"
                  className="max-h-20 max-w-full object-contain"
                />
              ) : (
                <span className="text-[11px] text-neutral-400 italic">
                  Belum ada Tanda Tangan Digital (Upload gambar, coret di kanvas, atau isi URL)
                </span>
              )}
            </div>
          </div>

          {/* Pilihan Input Tanda Tangan */}
          <Tabs defaultValue="upload" className="w-full">
            <TabsList className="grid grid-cols-3 w-full h-9">
              <TabsTrigger value="upload" className="text-xs gap-1.5">
                <Upload className="h-3.5 w-3.5" /> Upload Gambar
              </TabsTrigger>
              <TabsTrigger value="draw" className="text-xs gap-1.5">
                <PenTool className="h-3.5 w-3.5" /> Gambar Langsung
              </TabsTrigger>
              <TabsTrigger value="url" className="text-xs gap-1.5">
                <Link2 className="h-3.5 w-3.5" /> Path / URL
              </TabsTrigger>
            </TabsList>

            <TabsContent value="upload" className="pt-2 space-y-2">
              <Label className="text-xs">Upload File Tanda Tangan (PNG Transparan / JPG)</Label>
              <Input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={handleFileUpload}
                className="text-xs cursor-pointer"
              />
              <p className="text-[11px] text-muted-foreground">
                Disarankan gambar PNG dengan latar belakang transparan. Gambar otomatis dikompresi agar cetak PDF A4 tetap ringan & tajam.
              </p>
            </TabsContent>

            <TabsContent value="draw" className="pt-2 space-y-2">
              <Label className="text-xs">Coret Tanda Tangan di Area Putih</Label>
              <div className="border rounded-lg overflow-hidden bg-white">
                <canvas
                  ref={canvasRef}
                  width={440}
                  height={160}
                  className="w-full h-36 touch-none cursor-crosshair block"
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                />
              </div>
              <div className="flex items-center justify-between">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1"
                  onClick={clearCanvas}
                >
                  <Eraser className="h-3.5 w-3.5" /> Bersihkan
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-8 text-xs gap-1"
                  onClick={applyCanvasSignature}
                >
                  <Check className="h-3.5 w-3.5" /> Pakai Tanda Tangan Ini
                </Button>
              </div>
            </TabsContent>

            <TabsContent value="url" className="pt-2 space-y-2">
              <Label className="text-xs">URL Gambar atau Path Aset Lokal</Label>
              <Input
                value={signatureUrl}
                onChange={(e) => setSignatureUrl(e.target.value)}
                placeholder="Contoh: /signature.png atau https://..."
                className="text-xs font-mono"
              />
              <p className="text-[11px] text-muted-foreground">
                Anda dapat menaruh file <code>signature.png</code> di folder <code>public/</code> lalu isi <code>/signature.png</code>.
              </p>
            </TabsContent>
          </Tabs>

          {/* Identitas Penandatangan & Informasi Rekening Bank */}
          <div className="pt-3 border-t space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px]">Nama Terang Penandatangan</Label>
                <Input
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  placeholder="Bambang Harmoko"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px]">Jabatan / Bagian</Label>
                <Input
                  value={signerTitle}
                  onChange={(e) => setSignerTitle(e.target.value)}
                  placeholder="Finance"
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="p-3 rounded-lg bg-muted/30 border space-y-2">
              <p className="font-semibold flex items-center gap-1.5 text-foreground">
                <Landmark className="h-3.5 w-3.5 text-primary" />
                Informasi Rekening Pembayaran pada PDF Penawaran
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="space-y-1">
                  <Label className="text-[11px]">Nama Bank</Label>
                  <Input
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="Bank Mandiri"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">Nomor Rekening</Label>
                  <Input
                    value={bankAccountNumber}
                    onChange={(e) => setBankAccountNumber(e.target.value)}
                    placeholder="1490013639838"
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">Atas Nama</Label>
                  <Input
                    value={bankAccountHolder}
                    onChange={(e) => setBankAccountHolder(e.target.value)}
                    placeholder="BAMBANG HARMOKO"
                    className="h-8 text-xs"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Batal
          </Button>
          <Button
            type="button"
            className="gradient-primary"
            onClick={handleSave}
            disabled={saving}
          >
            {saving ? "Menyimpan..." : "Simpan Pengaturan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
