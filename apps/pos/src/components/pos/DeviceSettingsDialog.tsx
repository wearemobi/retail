import { useEffect, useState } from "react";
import { AlertCircle, Loader2, Settings, X } from "lucide-react";
import { Button, Input } from "@retail/common";
import { getEmissionPoint, setEmissionPoint, isValidEmissionPoint, DEFAULT_EMISSION_POINT } from "../../lib/emissionPoint";
import {
  fetchTenantEmissionPoints,
  getShiftSettings,
  resolveTenantId,
  upsertShiftSettings,
} from "../../lib/api";
import type {
  CashShift,
  ShiftMode,
  TenantEmissionPointOption,
} from "../../lib/api";
import { useAuthStore } from "../../store/auth";

interface Props {
  open: boolean;
  onClose: () => void;
  currentShift: CashShift | null;
  onSaved: (emissionPoint: string) => void;
}

const MODE_ROLES = ["MANAGER", "ADMIN"];

function hasManagerRole(roles: string[] | undefined): boolean {
  return (roles ?? []).some((role) => MODE_ROLES.includes(role.trim().toUpperCase()));
}

function modeLabel(mode: ShiftMode): string {
  return mode === "SEQUENTIAL" ? "Secuencial" : "Paralelo";
}

function modeErrorMessage(e: unknown): string {
  const { status, type, message } = (e ?? {}) as {
    status?: number;
    type?: string;
    message?: string;
  };
  if (status === 403) {
    return "Solo un gerente o administrador puede cambiar la modalidad de caja.";
  }
  if (type?.endsWith("/sequential-shift-settings-conflict")) {
    return "No puedes activar la modalidad secuencial mientras haya más de un turno abierto en este punto. Cierra los turnos adicionales primero.";
  }
  if (status === 409) {
    return "No se pudo aplicar la modalidad por un conflicto con los turnos abiertos. Actualiza e inténtalo de nuevo.";
  }
  if (status === 400) {
    return "La modalidad seleccionada no es válida. Elige Paralelo o Secuencial.";
  }
  return message || "No se pudo guardar la modalidad de caja.";
}

function emissionPointLabel(point: TenantEmissionPointOption): string {
  const parts = [point.code];
  if (point.name) parts.push(point.name);
  const base = parts.join(" · ");
  return point.business_name ? `${base} — ${point.business_name}` : base;
}

export default function DeviceSettingsDialog({ open, onClose, currentShift, onSaved }: Props) {
  const tenantId = resolveTenantId();
  const roles = useAuthStore((s) => s.roles);
  const canEditMode = hasManagerRole(roles);
  const [value, setValue] = useState(DEFAULT_EMISSION_POINT);
  const [error, setError] = useState("");
  const [points, setPoints] = useState<TenantEmissionPointOption[]>([]);
  const [loadingPoints, setLoadingPoints] = useState(false);
  const [pointsLoaded, setPointsLoaded] = useState(false);
  const [mode, setMode] = useState<ShiftMode>("PARALLEL");
  const [modeLoading, setModeLoading] = useState(false);
  const [savingMode, setSavingMode] = useState(false);
  const [modeError, setModeError] = useState("");
  const [modeNotice, setModeNotice] = useState("");

  const selectedPoint = value.trim().toUpperCase();
  const validSelectedPoint = isValidEmissionPoint(selectedPoint);

  useEffect(() => {
    if (!open) return;
    const current = getEmissionPoint(tenantId);
    setValue(current);
    setError("");
    setModeError("");
    setModeNotice("");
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

  useEffect(() => {
    if (!open || !validSelectedPoint) return;
    let cancelled = false;
    setModeLoading(true);
    setModeError("");
    setModeNotice("");
    getShiftSettings(selectedPoint)
      .then((settings) => {
        if (!cancelled) setMode(settings.mode === "SEQUENTIAL" ? "SEQUENTIAL" : "PARALLEL");
      })
      .catch(() => {
        if (cancelled) return;
        setMode("PARALLEL");
        setModeError("No se pudo cargar la modalidad del punto; se muestra modo paralelo por defecto.");
      })
      .finally(() => {
        if (!cancelled) setModeLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, validSelectedPoint, selectedPoint]);

  if (!open) return null;

  const shiftOpen = currentShift?.status === "OPEN";
  const showSelect = !loadingPoints && pointsLoaded && points.length > 0;

  function handleSave() {
    if (shiftOpen) {
      setError("No puedes cambiar el punto de emisión con un turno abierto. Cierra el turno antes de continuar.");
      return;
    }
    if (!validSelectedPoint) {
      setError("Formato inválido. Usa 4 caracteres alfanuméricos, por ejemplo M001 o P001.");
      return;
    }
    try {
      const saved = setEmissionPoint(tenantId, selectedPoint);
      onSaved(saved);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el punto de emisión.");
    }
  }

  async function handleApplyMode() {
    if (!canEditMode) return;
    if (!validSelectedPoint) {
      setModeError("Formato inválido del punto de emisión. Usa 4 caracteres alfanuméricos, por ejemplo M001 o P001.");
      return;
    }
    setSavingMode(true);
    setModeError("");
    setModeNotice("");
    try {
      const saved = await upsertShiftSettings({
        emission_point: selectedPoint,
        mode,
      });
      setMode(saved.mode === "SEQUENTIAL" ? "SEQUENTIAL" : "PARALLEL");
      setModeNotice(`Modalidad ${modeLabel(saved.mode)} aplicada para ${selectedPoint}.`);
    } catch (e) {
      setModeError(modeErrorMessage(e));
    } finally {
      setSavingMode(false);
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

        <div className="flex max-h-[85vh] flex-col gap-4 overflow-y-auto p-4">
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

          <div className="flex flex-col gap-2 rounded-xl border border-border p-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Modalidad de caja</span>
              <select
                aria-label="Modalidad de caja"
                data-testid="shift-mode-select"
                value={mode}
                onChange={(e) => {
                  setMode(e.target.value === "SEQUENTIAL" ? "SEQUENTIAL" : "PARALLEL");
                  setModeError("");
                  setModeNotice("");
                }}
                disabled={!canEditMode || modeLoading || !validSelectedPoint}
                className="flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              >
                <option value="PARALLEL">Paralelo (turnos independientes)</option>
                <option value="SEQUENTIAL">Secuencial (un turno por caja)</option>
              </select>
              <span className="text-[11px] text-muted-foreground">
                {!canEditMode
                  ? "Solo un gerente o administrador puede cambiar la modalidad de caja."
                  : modeLoading
                    ? "Cargando modalidad del punto de emisión…"
                    : mode === "SEQUENTIAL"
                      ? "Un solo turno abierto por punto; el cambio de operador se realiza con Cambiar turno."
                      : "Varios operadores pueden vender en paralelo; cada turno es independiente."}
              </span>
            </label>

            {modeError && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/15 px-3 py-2 text-xs text-destructive">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{modeError}</span>
              </div>
            )}
            {modeNotice && (
              <p role="status" className="text-xs text-emerald-600 dark:text-emerald-400">
                {modeNotice}
              </p>
            )}

            {canEditMode && (
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleApplyMode()}
                disabled={savingMode || modeLoading || !validSelectedPoint}
              >
                {savingMode ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" data-icon="inline-start" />
                ) : null}
                Aplicar modalidad
              </Button>
            )}
          </div>

          <div className="flex items-center justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Cancelar</Button>
            <Button variant="accent" onClick={handleSave} disabled={shiftOpen}>Guardar</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
