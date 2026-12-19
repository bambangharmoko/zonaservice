import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
  XCircle,
} from "lucide-react";
import type { ExcelParseResult } from "@/lib/excelImport";

export interface ExcelPreviewColumn {
  key: string;
  label: string;
  align?: "left" | "right" | "center";
}

interface ExcelImportDialogProps<T> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  columns: ExcelPreviewColumn[];
  parseFile: (buffer: ArrayBuffer) => Promise<ExcelParseResult<T>> | ExcelParseResult<T>;
  onDownloadTemplate: () => void | Promise<void>;
  onConfirmImport: (validItems: T[]) => Promise<void>;
  formatExtraSummary?: (result: ExcelParseResult<T>) => string | null;
  formatCellValue?: (key: string, value: string | number) => string;
}

export function ExcelImportDialog<T>({
  open,
  onOpenChange,
  title,
  description,
  columns,
  parseFile,
  onDownloadTemplate,
  onConfirmImport,
  formatExtraSummary,
  formatCellValue,
}: ExcelImportDialogProps<T>) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [parsing, setParsing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [result, setResult] = useState<ExcelParseResult<T> | null>(null);

  useEffect(() => {
    if (!open) {
      setFileName("");
      setParseError(null);
      setResult(null);
      setParsing(false);
      setSaving(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }, [open]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith(".xlsx") && !lowerName.endsWith(".xls")) {
      setParseError("Format file tidak didukung. Pilih file Excel (.xlsx atau .xls).");
      setResult(null);
      return;
    }

    setFileName(file.name);
    setParseError(null);
    setParsing(true);

    try {
      const buffer = await file.arrayBuffer();
      const parsed = await parseFile(buffer);
      if (parsed.totalRows === 0) {
        if (parsed.skippedExampleCount > 0) {
          setParseError(
            `File hanya berisi ${parsed.skippedExampleCount} baris contoh template (otomatis diabaikan agar tidak menjadi transaksi nyata). Silakan isi data asli Anda pada baris di bawahnya lalu unggah ulang.`
          );
        } else {
          setParseError("File Excel tidak memiliki baris data (hanya header kosong).");
        }
        setResult(null);
      } else {
        setResult(parsed);
      }
    } catch (err: any) {
      setParseError(err?.message || "Gagal membaca file Excel. Pastikan format sesuai template.");
      setResult(null);
    } finally {
      setParsing(false);
    }
  };

  const handleConfirm = async () => {
    if (!result || result.validItems.length === 0) return;
    setSaving(true);
    try {
      await onConfirmImport(result.validItems);
      onOpenChange(false);
    } catch {
      // Parent handles toast notification on failure
    } finally {
      setSaving(false);
    }
  };

  const extraSummary = result && formatExtraSummary ? formatExtraSummary(result) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <FileSpreadsheet className="h-5 w-5 text-emerald-500" />
            <span>{title}</span>
          </DialogTitle>
          <DialogDescription className="text-xs">{description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 overflow-y-auto flex-1 pr-1 py-1">
          {/* File Upload Area */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 rounded-lg border border-dashed border-border bg-muted/20 p-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Upload className="h-4 w-4 text-muted-foreground shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-medium truncate">
                  {fileName || "Pilih file Excel (.xlsx / .xls) untuk divalidasi"}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Sistem menampilkan pratinjau validasi terlebih dahulu sebelum menyimpan ke database
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={downloading}
                onClick={async () => {
                  setDownloading(true);
                  try {
                    await onDownloadTemplate();
                  } finally {
                    setDownloading(false);
                  }
                }}
                className="text-xs gap-1.5 h-8"
              >
                {downloading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>Unduh Template</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={parsing || saving}
                onClick={() => fileInputRef.current?.click()}
                className="text-xs gap-1.5 h-8"
              >
                {parsing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                <span>{fileName ? "Ganti File" : "Pilih File Excel"}</span>
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                onChange={handleFileChange}
                className="hidden"
                data-testid="excel-file-input"
              />
            </div>
          </div>

          {parseError && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
              <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{parseError}</span>
            </div>
          )}

          {result && (
            <>
              {/* Validation Summary Bar */}
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="text-xs py-1 px-2.5">
                  Sheet: {result.sheetName}
                </Badge>
                <Badge variant="outline" className="text-xs py-1 px-2.5">
                  Total Baris: {result.totalRows}
                </Badge>
                <Badge
                  variant="outline"
                  className="text-xs py-1 px-2.5 border-emerald-500/40 bg-emerald-500/10 text-emerald-500 gap-1"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Valid: {result.validCount}</span>
                </Badge>
                <Badge
                  variant="outline"
                  className={`text-xs py-1 px-2.5 gap-1 ${
                    result.errorCount > 0
                      ? "border-destructive/40 bg-destructive/10 text-destructive"
                      : "text-muted-foreground"
                  }`}
                >
                  <XCircle className="h-3.5 w-3.5" />
                  <span>Error / Ditolak: {result.errorCount}</span>
                </Badge>
                {result.skippedExampleCount > 0 && (
                  <Badge
                    variant="outline"
                    className="text-xs py-1 px-2.5 border-amber-500/40 bg-amber-500/10 text-amber-500"
                  >
                    Contoh Diabaikan: {result.skippedExampleCount}
                  </Badge>
                )}
                {extraSummary && (
                  <Badge
                    variant="outline"
                    className="text-xs py-1 px-2.5 border-blue-500/40 bg-blue-500/10 text-blue-500 ml-auto font-semibold"
                  >
                    {extraSummary}
                  </Badge>
                )}
              </div>

              {result.errorCount > 0 && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-500 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    {result.validCount > 0
                      ? `${result.errorCount} baris bertanda merah tidak akan disimpan. Anda dapat memperbaiki file Excel terlebih dahulu atau langsung mengimpor ${result.validCount} baris yang valid saja.`
                      : `Seluruh ${result.errorCount} baris gagal validasi. Perbaiki error pada file Excel lalu unggah ulang.`}
                  </span>
                </div>
              )}

              {/* Preview Table */}
              <div className="rounded-lg border border-border overflow-x-auto max-h-[42vh]">
                <table className="w-full text-xs text-left">
                  <thead className="bg-muted/80 text-muted-foreground uppercase text-[10px] tracking-wider sticky top-0 z-10 border-b border-border">
                    <tr>
                      <th className="py-2 px-2.5 whitespace-nowrap">Baris</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">Status</th>
                      {columns.map((col) => (
                        <th
                          key={col.key}
                          className={`py-2 px-2.5 whitespace-nowrap ${
                            col.align === "right"
                              ? "text-right"
                              : col.align === "center"
                              ? "text-center"
                              : ""
                          }`}
                        >
                          {col.label}
                        </th>
                      ))}
                      <th className="py-2 px-2.5 min-w-[200px]">Keterangan Validasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {result.rows.map((row) => (
                      <tr
                        key={row.rowNumber}
                        className={
                          row.isValid
                            ? "hover:bg-muted/20"
                            : "bg-destructive/10 hover:bg-destructive/15"
                        }
                      >
                        <td className="py-2 px-2.5 font-mono text-muted-foreground">
                          #{row.rowNumber}
                        </td>
                        <td className="py-2 px-2.5 whitespace-nowrap">
                          {row.isValid ? (
                            <span className="inline-flex items-center gap-1 text-emerald-500 font-medium">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Valid
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-destructive font-medium">
                              <XCircle className="h-3.5 w-3.5" /> Error
                            </span>
                          )}
                        </td>
                        {columns.map((col) => {
                          const rawVal = row.rawPreview[col.key] ?? "-";
                          const displayVal = formatCellValue
                            ? formatCellValue(col.key, rawVal)
                            : String(rawVal);
                          return (
                            <td
                              key={col.key}
                              className={`py-2 px-2.5 whitespace-nowrap ${
                                col.align === "right"
                                  ? "text-right font-mono"
                                  : col.align === "center"
                                  ? "text-center"
                                  : ""
                              }`}
                            >
                              {displayVal}
                            </td>
                          );
                        })}
                        <td className="py-2 px-2.5 text-[11px]">
                          {row.isValid ? (
                            <span className="text-emerald-500">Siap diimpor</span>
                          ) : (
                            <ul className="list-disc list-inside text-destructive space-y-0.5">
                              {row.errors.map((errMsg, idx) => (
                                <li key={idx}>{errMsg}</li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <DialogFooter className="pt-2 border-t gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            Batal
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={saving || parsing || !result || result.validCount === 0}
            onClick={handleConfirm}
            className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>
              {saving
                ? "Menyimpan..."
                : result && result.validCount > 0
                ? `Import ${result.validCount} Baris Valid`
                : "Import Data"}
            </span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
