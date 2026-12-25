import { useEffect, useState } from "react";
import { AlertCircle, ArrowLeftRight, Loader2, X } from "lucide-react";
import { Badge, Button, Input } from "@retail/common";
import {
  fetchCashiers,
  handoffShift,
  type Cashier,
  type CashShift,
  type HandoffShiftResult,
} from "../../lib/api";
import { formatScaledMoney, parseMoneyInput, roundToCents } from "../../lib/quantity";

interface ShiftHandoffDialogProps {
  open: boolean;
  shift: CashShift;
  onClose: () => void;
  onCompleted: (result: HandoffShiftResult) => void;
}

function sanitizeMoneyInput(raw: string): string {
  const cleaned = raw.replace(/,/g, ".").replace(/[^\d.]/g, "");
  const [whole = "", ...rest] = cleaned.split(".");
  if (rest.length === 0) return whole;
  return `${whole}.${rest.join("").slice(0, 2)}`;
}

function operatorLabel(cashier: Cashier): string {
  const display = (cashier.display_name ?? "").trim();
  const username = (cashier.username ?? "").trim();
  if (display && username) return `${display} (${username})`;
  return display || username || cashier.id || "";
}

function handoffErrorMessage(e: unknown): string {
  const { status, type } = (e ?? {}) as { status?: number; type?: string };
  if (status === 403) {
    return "Solo un gerente o administrador puede realizar el cambio de turno.";
  }
  if (status === 409) {
    if (type?.endsWith("/handoff-mode-required")) {
      return "Este punto está en modalidad paralela. Cambia la modalidad a secuencial en Configurar caja antes de entregar el turno.";
    }
    if (type?.endsWith("/sequential-shift-settings-conflict")) {
      return "Hay más de un turno abierto en este punto. Cierra los turnos adicionales antes de continuar.";
    }
    return "El turno cambió de estado o ya no está abierto. Actualiza la pantalla e inténtalo de nuevo.";
  }
  if (status === 422) {
    if (type?.endsWith("/difference-reason-required")) {
      return "Indica el motivo de la diferencia (mínimo 4 caracteres) entre el efectivo contado y el esperado.";
    }
    if (type?.endsWith("/handoff-target-required")) {
      return "Selecciona el operador entrante.";
    }
    if (type?.endsWith("/handoff-self")) {
      return "El operador entrante debe ser distinto del operador del turno actual.";
    }
    if (type?.endsWith("/handoff-target-invalid")) {
      return "El operador entrante no existe o no está activo. Selecciona otro operador.";
    }
    return "Revisa los datos del cambio de turno e inténtalo de nuevo.";
  }
  if (status === 404) {
    return "El turno ya no existe. Actualiza la pantalla e inténtalo de nuevo.";
  }
  if (status === 400) {
    return "Revisa el efectivo contado e inténtalo de nuevo.";
  }
  return "No se pudo completar el cambio de turno. Revisa tu conexión e inténtalo de nuevo.";
}

export default function ShiftHandoffDialog({
  open,
  shift,
  onClose,
  onCompleted,
}: ShiftHandoffDialogProps) {
  const [cashiers, setCashiers] = useState<Cashier[]>([]);
  const [loadingCashiers, setLoadingCashiers] = useState(false);
  const [cashiersError, setCashiersError] = useState("");
  const [countedCash, setCountedCash] = useState("");
  const [differenceReason, setDifferenceReason] = useState("");
  const [forceReason, setForceReason] = useState(false);
  const [incomingOperatorId, setIncomingOperatorId] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setCountedCash("");
    setDifferenceReason("");
    setForceReason(false);
    setIncomingOperatorId("");
    setNotes("");
    setError("");
    setBusy(false);
    setCashiers([]);
    setCashiersError("");
    setLoadingCashiers(true);
    fetchCashiers()
      .then((items) => {
        if (!cancelled) setCashiers(Array.isArray(items) ? items : []);
      })
      .catch(() => {
        if (cancelled) return;
        setCashiers([]);
        setCashiersError("No se pudieron cargar los operadores activos. Cierra el diálogo e inténtalo de nuevo.");
      })
      .finally(() => {
        if (!cancelled) setLoadingCashiers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, shift.id]);

  if (!open) return null;

  const eligibleCashiers = cashiers.filter(
    (cashier) => (cashier.id ?? "").trim() !== "" && cashier.id !== shift.operator_id,
  );

  const expectedCash = shift.expected_cash ?? 0;
  const parsedCounted = parseMoneyInput(countedCash);
  const countedMissing = parsedCounted == null;
  const rawDifference = parsedCounted != null ? parsedCounted - expectedCash : null;
  const differenceCents = rawDifference != null ? roundToCents(rawDifference) : null;
  const differenceRequired = forceReason || (differenceCents != null && differenceCents !== 0);
  const differenceReasonValid = differenceReason.trim().length >= 4;
  const reasonMissing = differenceRequired && !differenceReasonValid;
  const incomingMissing = incomingOperatorId.trim() === "";
  const subCentResidue =
    rawDifference != null && rawDifference !== 0 && differenceCents === 0;

  const canSubmit =
    !busy &&
    !loadingCashiers &&
    !cashiersError &&
    !countedMissing &&
    !reasonMissing &&
    !incomingMissing;

  async function handleSubmit() {
    if (parsedCounted == null) {
      setError("Ingresa el efectivo contado.");
      return;
    }
    if (differenceRequired && !differenceReasonValid) {
      setError("Indica el motivo de la diferencia (mínimo 4 caracteres).");
      return;
    }
    if (incomingMissing) {
      setError("Selecciona el operador entrante.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await handoffShift(shift.id, {
        counted_cash: parsedCounted,
        difference_reason: differenceRequired ? differenceReason.trim() : undefined,
        incoming_operator_id: incomingOperatorId,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      onCompleted(result);
    } catch (e) {
      const { type } = (e ?? {}) as { type?: string };
      if (type?.endsWith("/difference-reason-required")) {
        setForceReason(true);
      }
      setError(handoffErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="shift-handoff-title"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4 text-accent-brand" aria-hidden="true" data-icon="inline-start" />
            <h2 id="shift-handoff-title" className="text-base font-bold">Cambiar turno</h2>
          </div>
          <Button
            variant="ghost"
            size="xs"
            className="h-8 w-8 px-0"
            onClick={onClose}
            disabled={busy}
            aria-label="Cerrar cambio de turno"
          >
            <X className="h-4 w-4" aria-hidden="true" data-icon="inline-end" />
          </Button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
          <div className="flex flex-col gap-1 rounded-xl border border-border p-3 text-xs">
            <p className="text-muted-foreground">Turno saliente</p>
            <p className="font-semibold">
              {shift.operator_name || shift.operator_id || "Operador actual"}
            </p>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
              <span>Punto: <strong className="text-foreground">{shift.emission_point || "—"}</strong></span>
              <span>
                Efectivo esperado:{" "}
                <strong className="font-mono text-foreground">{formatScaledMoney(expectedCash)}</strong>
              </span>
            </div>
          </div>

          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/15 px-3 py-2 text-xs text-destructive">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" data-icon="inline-start" />
              <span>{error}</span>
            </div>
          )}

          {cashiersError && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/15 px-3 py-2 text-xs text-destructive">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" data-icon="inline-start" />
              <span>{cashiersError}</span>
            </div>
          )}

          <label className="flex flex-col gap-1 text-xs font-medium">
            Efectivo contado (USD)
            <Input
              type="text"
              inputMode="decimal"
              value={countedCash}
              onChange={(e) => {
                setCountedCash(sanitizeMoneyInput(e.target.value));
                setForceReason(false);
              }}
              aria-invalid={countedMissing}
              aria-required="true"
              data-invalid={countedMissing || undefined}
              placeholder="0.00"
            />
            <span className="text-[11px] font-normal text-muted-foreground">
              Cuenta el efectivo físico del cajón. Se usará como fondo inicial del turno entrante.
            </span>
          </label>

          <div className="flex flex-col gap-2 rounded-xl border border-border p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Diferencia</span>
              <span className="font-mono font-semibold" data-testid="handoff-difference">
                {differenceCents != null ? formatScaledMoney(differenceCents) : "—"}
              </span>
            </div>
            {differenceCents != null && (
              <div className="flex items-center gap-2">
                {differenceCents === 0 ? (
                  <Badge className="bg-emerald-500/15 text-emerald-600">Cuadrado</Badge>
                ) : differenceCents > 0 ? (
                  <Badge className="bg-amber-500/15 text-amber-700">Sobrante</Badge>
                ) : (
                  <Badge className="bg-destructive/15 text-destructive">Faltante</Badge>
                )}
              </div>
            )}
            {subCentResidue && (
              <p className="text-[11px] text-muted-foreground">
                Residuo sub-centavo por redondeo; no requiere motivo.
              </p>
            )}
            <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
              <span className="text-muted-foreground">Fondo inicial del turno entrante</span>
              <span className="font-mono font-semibold" data-testid="incoming-opening-cash">
                {parsedCounted != null ? formatScaledMoney(parsedCounted) : "—"}
              </span>
            </div>
          </div>

          {differenceRequired && (
            <label className="flex flex-col gap-1 text-xs font-medium">
              Motivo de diferencia
              <Input
                value={differenceReason}
                onChange={(e) => setDifferenceReason(e.target.value)}
                aria-invalid={!differenceReasonValid}
                aria-required="true"
                data-invalid={!differenceReasonValid || undefined}
              />
              <span className="text-[11px] font-normal text-muted-foreground">
                Mínimo 4 caracteres.
              </span>
            </label>
          )}

          <label className="flex flex-col gap-1 text-xs font-medium">
            Operador entrante
            <select
              aria-label="Operador entrante"
              value={incomingOperatorId}
              onChange={(e) => setIncomingOperatorId(e.target.value)}
              disabled={loadingCashiers || busy || Boolean(cashiersError)}
              aria-required="true"
              aria-invalid={incomingMissing}
              data-invalid={incomingMissing || undefined}
              className="flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
              <option value="">
                {loadingCashiers ? "Cargando operadores activos…" : "Selecciona un operador"}
              </option>
              {eligibleCashiers.map((cashier) => (
                <option key={cashier.id} value={cashier.id}>
                  {operatorLabel(cashier)}
                </option>
              ))}
            </select>
            {!loadingCashiers && !cashiersError && eligibleCashiers.length === 0 && (
              <span className="text-[11px] font-normal text-muted-foreground">
                No hay otros operadores activos disponibles para recibir el turno.
              </span>
            )}
          </label>

          <label className="flex flex-col gap-1 text-xs font-medium">
            Notas (opcional)
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Entrega de turno mañana"
            />
          </label>

          <div className="flex items-center justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
            <Button variant="accent" onClick={() => void handleSubmit()} disabled={!canSubmit}>
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" data-icon="inline-start" />
              ) : null}
              Confirmar cambio de turno
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
