import { useEffect, useMemo, useRef, useState } from "react";
import {
  financeService,
  FinanceSavedCustomer,
  normalizePhoneForMatch,
} from "@/services/financeService";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Building2,
  CheckCircle2,
  Loader2,
  MapPin,
  Phone,
  Search,
  User,
  X,
} from "lucide-react";

interface CustomerAutocompleteInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  selectedCustomerId?: string | null;
  onSelectCustomer: (customer: FinanceSavedCustomer) => void;
  onClearSelection?: () => void;
  initialCustomers?: FinanceSavedCustomer[];
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  showSearchIcon?: boolean;
}

export function CustomerAutocompleteInput({
  value,
  onChange,
  selectedCustomerId = null,
  onSelectCustomer,
  onClearSelection,
  initialCustomers = [],
  placeholder = "Nama Pelanggan / Cari Nama, Instansi, atau No. HP...",
  className = "h-8 text-xs",
  disabled = false,
  showSearchIcon = false,
}: CustomerAutocompleteInputProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [remoteResults, setRemoteResults] = useState<FinanceSavedCustomer[]>([]);

  const trimmedQuery = value.trim();
  const canSearch = trimmedQuery.length >= 2;

  // Instant local matches from already-loaded pool
  const localMatches = useMemo(() => {
    if (!canSearch) return initialCustomers.slice(0, 6);
    const lowerQ = trimmedQuery.toLowerCase();
    const normDigits = normalizePhoneForMatch(trimmedQuery);
    return initialCustomers
      .filter((c) => {
        const nameMatch = (c.customer_name || "").toLowerCase().includes(lowerQ);
        const compMatch = (c.nama_perusahaan || "").toLowerCase().includes(lowerQ);
        const phoneMatch =
          (c.customer_phone || "").toLowerCase().includes(lowerQ) ||
          (normDigits.length >= 2 &&
            normalizePhoneForMatch(c.customer_phone).includes(normDigits));
        return nameMatch || compMatch || phoneMatch;
      })
      .slice(0, 12);
  }, [initialCustomers, trimmedQuery, canSearch]);

  // Debounced live DB query when >= 2 characters typed
  useEffect(() => {
    if (!open || !canSearch) {
      setRemoteResults([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await financeService.searchCustomers(trimmedQuery, 12);
        if (!cancelled) {
          setRemoteResults(res);
        }
      } catch {
        if (!cancelled) {
          setRemoteResults([]);
        }
      } finally {
        if (!cancelled) {
          setSearching(false);
        }
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmedQuery, open, canSearch]);

  // Deduplicate merged remote + local matches by id / normalized phone
  const suggestions = useMemo(() => {
    const merged: FinanceSavedCustomer[] = [];
    const seenKeys = new Set<string>();

    const addIfNew = (c: FinanceSavedCustomer) => {
      const phoneKey = normalizePhoneForMatch(c.customer_phone);
      const dedupKey = c.id || phoneKey || `${c.customer_name}-${c.customer_phone}`;
      if (seenKeys.has(dedupKey)) return;
      seenKeys.add(dedupKey);
      merged.push(c);
    };

    remoteResults.forEach(addIfNew);
    localMatches.forEach(addIfNew);
    return merged.slice(0, 12);
  }, [remoteResults, localMatches]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handlePick = (c: FinanceSavedCustomer) => {
    onSelectCustomer(c);
    setOpen(false);
  };

  return (
    <div className="relative w-full" ref={containerRef}>
      <div className="relative flex items-center">
        {showSearchIcon && (
          <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 pointer-events-none" />
        )}
        <Input
          value={value}
          disabled={disabled}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
          }}
          onChange={(e) => {
            const nextVal = e.target.value;
            onChange(nextVal);
            if (selectedCustomerId && onClearSelection) {
              onClearSelection();
            }
            setOpen(true);
          }}
          placeholder={placeholder}
          className={`${className} ${showSearchIcon ? "pl-8" : ""} ${
            selectedCustomerId ? "pr-24 border-emerald-500/50" : ""
          }`}
        />
        {selectedCustomerId && (
          <div className="absolute right-1.5 flex items-center gap-1">
            <Badge
              variant="outline"
              className="text-[9px] px-1.5 py-0 h-5 bg-emerald-500/10 text-emerald-500 border-emerald-500/40 gap-0.5 pointer-events-none"
              title="Terhubung ke Database Pelanggan"
            >
              <CheckCircle2 className="h-2.5 w-2.5" />
              <span>Terhubung</span>
            </Badge>
            {onClearSelection && (
              <button
                type="button"
                onClick={() => {
                  onClearSelection();
                  setOpen(false);
                }}
                className="h-5 w-5 rounded hover:bg-muted flex items-center justify-center text-muted-foreground hover:text-foreground"
                title="Lepas tautan pelanggan"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )}
      </div>

      {open && !disabled && (canSearch || suggestions.length > 0) && (
        <div className="absolute z-50 left-0 right-0 mt-1 bg-popover border border-border rounded-lg shadow-xl max-h-60 overflow-y-auto divide-y divide-border/60">
          <div className="px-2.5 py-1.5 bg-muted/40 flex items-center justify-between text-[10px] text-muted-foreground">
            <span>
              {canSearch
                ? `Hasil pencarian pelanggan (${suggestions.length})`
                : "Pelanggan tersimpan terbaru (ketik min. 2 huruf/angka)"}
            </span>
            {searching && <Loader2 className="h-3 w-3 animate-spin text-primary" />}
          </div>

          {suggestions.length === 0 ? (
            <div className="p-3 text-center text-[11px] text-muted-foreground">
              {searching
                ? "Mencari di database pelanggan..."
                : `Tidak ada pelanggan cocok dengan "${trimmedQuery}". Data baru akan otomatis disimpan saat terbit.`}
            </div>
          ) : (
            suggestions.map((c) => {
              const isSelected = selectedCustomerId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handlePick(c)}
                  className={`w-full text-left px-3 py-2 transition-colors flex items-start justify-between gap-2 ${
                    isSelected
                      ? "bg-emerald-500/10 hover:bg-emerald-500/15"
                      : "hover:bg-muted/70"
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <User className="h-3 w-3 text-primary shrink-0" />
                      <span className="font-semibold text-xs text-foreground truncate">
                        {c.customer_name}
                      </span>
                      {c.nama_perusahaan && (
                        <Badge
                          variant="outline"
                          className="text-[9.5px] px-1.5 py-0 border-blue-500/30 bg-blue-500/10 text-blue-500 gap-0.5 max-w-[160px] truncate"
                        >
                          <Building2 className="h-2.5 w-2.5 shrink-0" />
                          <span className="truncate">{c.nama_perusahaan}</span>
                        </Badge>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap text-[10.5px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1 font-mono text-foreground/90">
                        <Phone className="h-2.5 w-2.5 text-emerald-500 shrink-0" />
                        {c.customer_phone}
                      </span>
                      {c.customer_address && (
                        <span className="inline-flex items-center gap-1 truncate max-w-[240px]">
                          <MapPin className="h-2.5 w-2.5 text-amber-500 shrink-0" />
                          <span className="truncate">{c.customer_address}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <Badge
                    variant={isSelected ? "default" : "outline"}
                    className="text-[9.5px] px-1.5 py-0 shrink-0 mt-0.5"
                  >
                    {isSelected ? "Dipilih ✓" : "Pilih"}
                  </Badge>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
