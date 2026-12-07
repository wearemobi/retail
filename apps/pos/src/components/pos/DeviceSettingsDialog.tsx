import { useEffect, useState } from "react";
import { AlertCircle, Settings, X } from "lucide-react";
import { Button, Input } from "@retail/common";
import { getEmissionPoint, setEmissionPoint, isValidEmissionPoint, DEFAULT_EMISSION_POINT } from "../../lib/emissionPoint";
import { fetchTenantEmissionPoints, resolveTenantId } from "../../lib/api";
import type { CashShift, TenantEmissionPointOption } from "../../lib/api";

interface Props {
  open: boolean;
  onClose: () => void;
  currentShift: CashShift | null;
  onSaved: (emissionPoint: string) => void;
}

function emissionPointLabel(point: TenantEmissionPointOption): string {
  const parts = [point.code];
  if (point.name) parts.push(point.name);
  const base = parts.join(" · ");
  return point.business_name ? `${base} — ${point.business_name}` : base;
}

export default function DeviceSettingsDialog({ open, onClose, currentShift, onSaved }: Props) {
  const tenantId = resolveTenantId();
  const [value, setValue] = useState(DEFAULT_EMISSION_POINT);
  const [error, setError] = useState("");
  const [points, setPoints] = useState<TenantEmissionPointOption[]>([]);
  const [loadingPoints, setLoadingPoints] = useState(false);
  const [pointsLoaded, setPointsLoaded] = useState(false);

  useEffect(() => {
    if (!open) return;
    const current = getEmissionPoint(tenantId);
    setValue(current);
    setError("");
    setLoadingPoints(true);
    setPointsLoaded(false);
    let cancelled = false;
    fetchTenantEmissionPoints()
      .then((items) => {
        if (cancelled) return;
        setPoints(items);
        setPointsLoaded(true);
        if (items.length > 0) {
          const codes = new Set(items.map((p) => p.code));
          if (!codes.has(current)) {
            const preferred = items.find((p) => p.is_default) ?? items[0];
            if (preferred) setValue(preferred.code);
          }
        }
      })
      .catch(() => {
        if (cancelled) return;
        setPoints([]);
        setPointsLoaded(true); // loaded with fallback (offline/error)
      })
      .finally(() => {
        if (!cancelled) setLoadingPoints(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, tenantId]);

  if (!open) return null;

  const shiftOpen = currentShift?.status === "OPEN";
  const showSelect = !loadingPoints && pointsLoaded && points.length > 0;

  function handleSave() {
    if (shiftOpen) {
      setError("No puedes cambiar el punto de emisión con un turno abierto. Cierra el turno antes de continuar.");
      return;
    }
    const normalized = value.trim().toUpperCase();
    if (!isValidEmissionPoint(normalized)) {
      setError("Formato inválido. Usa 4 caracteres alfanuméricos, por ejemplo M001 o P001.");
      return;
    }
    try {
      const saved = setEmissionPoint(tenantId, normalized);
      onSaved(saved);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el punto de emisión.");
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Configurar caja"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="flex w-full max-w-md flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-accent-brand" aria-hidden="true" />
            <h2 className="text-base font-bold">Configurar caja</h2>
          </div>
          <Button variant="ghost" size="xs" className="h-8 w-8 px-0" onClick={onClose} aria-label="Cerrar configuración">
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        <div className="flex flex-col gap-4 p-4">
          <p className="text-xs text-muted-foreground">
            El punto de emisión identifica esta caja física. Se guarda localmente por tenant y se usa en turnos y checkout.
          </p>

          {shiftOpen && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Hay un turno abierto en este dispositivo. Cierra el turno antes de cambiar el punto de emisión.</span>
            </div>
          )}

          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/15 px-3 py-2 text-xs text-destructive">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">Punto de emisión</span>
            {showSelect ? (
              <select
                aria-label="Punto de emisión"
                value={value}
                onChange={(e) => setValue(e.target.value.toUpperCase())}
                disabled={shiftOpen}
                className="flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              >
                {points.map((point) => (
                  <option key={`${point.business_name}-${point.code}`} value={point.code}>
                    {emissionPointLabel(point)}
                  </option>
                ))}
              </select>
            ) : (
              <Input
                value={value}
                onChange={(e) => setValue(e.target.value.toUpperCase())}
                placeholder="M001"
                aria-label="Punto de emisión"
                maxLength={4}
                className="font-mono uppercase"
                disabled={shiftOpen || loadingPoints}
              />
            )}
            <span className="text-[11px] text-muted-foreground">
              {loadingPoints
                ? "Cargando puntos de emisión registrados…"
                : showSelect
                  ? "Selecciona la caja registrada para este dispositivo."
                  : "Formato: 4 caracteres alfanuméricos (ej. M001, P001)."}
            </span>
          </label>

          <div className="flex items-center justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Cancelar</Button>
            <Button variant="accent" onClick={handleSave} disabled={shiftOpen}>Guardar</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
