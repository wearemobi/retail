import { useEffect, useState } from "react";
import { AlertCircle, Loader2, Wallet, X } from "lucide-react";
import { Badge, Button, Input } from "@retail/common";
import {
  closeShift,
  fetchCurrentShift,
  fetchShiftReport,
  fetchTenantFiscalProfile,
  getCurrentEmissionPoint,
  openShift,
  recordShiftMovement,
  type CashShift,
  type CashShiftReport,
} from "../../lib/api";
import { formatScaledMoney, parseMoneyInput, roundToCents } from "../../lib/quantity";
import { useAuthStore } from "../../store/auth";
import ShiftReportPrint, {
  formatShiftZFolio,
  movementTypeLabel,
  resolveShiftBreakdown,
  resolveShiftSaleCount,
  type ShiftReportPrintData,
} from "./ShiftReportPrint";
import { formatReceiptIssuedAt, type ThermalPaperWidth } from "./ThermalReceiptPrint";

interface ShiftDrawerDialogProps {
  open: boolean;
  onClose: () => void;
  onShiftChange?: (shift: CashShift | null) => void;
  onShiftOpened?: (info: { emissionPoint: string; openingCash: number }) => void;
}

function sanitizeMoneyInput(raw: string): string {
  const cleaned = raw.replace(/,/g, ".").replace(/[^\d.]/g, "");
  const [whole = "", ...rest] = cleaned.split(".");
  if (rest.length === 0) return whole;
  return `${whole}.${rest.join("").slice(0, 2)}`;
}

function shiftBadge(status?: string) {
  return status === "OPEN" ? (
    <Badge variant="default">Abierta</Badge>
  ) : status === "CLOSED" ? (
    <Badge variant="secondary">Cerrada</Badge>
  ) : null;
}

function differenceBadge(diff: number | null | undefined) {
  if (diff == null) return null;
  if (diff === 0) return <Badge className="bg-emerald-500/15 text-emerald-600">Cuadrado</Badge>;
  if (diff > 0) return <Badge className="bg-amber-500/15 text-amber-700">Sobrante</Badge>;
  return <Badge className="bg-destructive/15 text-destructive">Faltante</Badge>;
}

const CLOSE_ROLES = ["MANAGER", "ADMIN"];

function hasCloseRole(roles: string[] | undefined): boolean {
  return (roles ?? []).some((role) => CLOSE_ROLES.includes(role.trim().toUpperCase()));
}

function shiftErrorMessage(e: unknown, fallback: string): string {
  const { status, type } = (e ?? {}) as { status?: number; type?: string };
  if (status === 403) {
    return "Solo un gerente o administrador puede cerrar el turno. Pide autorización a tu supervisor.";
  }
  if (type?.endsWith("/difference-reason-required")) {
    return "Indica el motivo de la diferencia (mínimo 4 caracteres) entre el efectivo contado y el esperado.";
  }
  if (type?.endsWith("/reference-required")) {
    return "Agrega el comprobante o referencia para registrar una salida de caja.";
  }
  return e instanceof Error ? e.message : fallback;
}

export default function ShiftDrawerDialog({
  open,
  onClose,
  onShiftChange,
  onShiftOpened,
}: ShiftDrawerDialogProps) {
  const operatorId = useAuthStore((s) => s.operatorId);
  const operatorName = useAuthStore((s) => s.operatorName);
  const businessId = useAuthStore((s) => s.businessId);
  const roles = useAuthStore((s) => s.roles);
  const canCloseShift = hasCloseRole(roles);
  const emissionPoint = getCurrentEmissionPoint();
  const [shift, setShift] = useState<CashShift | null>(null);
  const [report, setReport] = useState<CashShiftReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [openingCash, setOpeningCash] = useState("0.00");
  const [movementType, setMovementType] = useState<"CASH_IN" | "CASH_OUT">("CASH_IN");
  const [movementAmount, setMovementAmount] = useState("");
  const [movementReason, setMovementReason] = useState("");
  const [movementReference, setMovementReference] = useState("");
  const [countedCash, setCountedCash] = useState("");
  const [differenceReason, setDifferenceReason] = useState("");
  const [forceReason, setForceReason] = useState(false);
  const [busy, setBusy] = useState(false);
  const [businessName, setBusinessName] = useState("MobiWare Retail");
  const [controlCountedCash, setControlCountedCash] = useState("");
  const [ticketWidth, setTicketWidth] = useState<ThermalPaperWidth>("80mm");
  const [showTicket, setShowTicket] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetchTenantFiscalProfile()
      .then((profile) => {
        if (!cancelled && profile) {
          setBusinessName(profile.tradeName || profile.legalName || "MobiWare Retail");
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    setForceReason(false);
    setControlCountedCash("");
    setShowTicket(false);
    fetchCurrentShift(operatorId, emissionPoint)
      .then(async (current) => {
        if (cancelled) return;
        setShift(current);
        onShiftChange?.(current);
        if (current?.id) {
          const rep = await fetchShiftReport(current.id);
          if (!cancelled) setReport(rep);
        } else {
          setReport(null);
        }
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, operatorId, onShiftChange]);

  if (!open) return null;

  async function refresh(id: string) {
    const [current, rep] = await Promise.all([
      fetchCurrentShift(operatorId, emissionPoint),
      fetchShiftReport(id),
    ]);
    setShift(current);
    setReport(rep);
    setForceReason(false);
    onShiftChange?.(current);
  }

  async function handleOpen() {
    const scaled = parseMoneyInput(openingCash);
    if (scaled == null) {
      setError("Ingresa un fondo inicial válido.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const created = await openShift({
        business_id: businessId || undefined,
        emission_point: emissionPoint,
        operator_id: operatorId,
        operator_name: operatorName || operatorId,
        opening_cash: scaled,
      });
      setShift(created);
      onShiftChange?.(created);
      onShiftOpened?.({ emissionPoint, openingCash: scaled });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo abrir el turno.");
    } finally {
      setBusy(false);
    }
  }

  async function handleMovement() {
    if (!shift) return;
    const scaled = parseMoneyInput(movementAmount);
    if (scaled == null || scaled <= 0) {
      setError("Ingresa un monto mayor a 0.");
      return;
    }
    if (!movementReason.trim()) {
      setError("La razón del movimiento es requerida.");
      return;
    }
    if (movementType === "CASH_OUT" && !movementReference.trim()) {
      setError("El comprobante o referencia es obligatorio para una salida de caja.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await recordShiftMovement(shift.id, {
        movement_type: movementType,
        amount: scaled,
        reason: movementReason.trim(),
        reference: movementReference.trim() || undefined,
        operator_id: operatorId,
      });
      setMovementAmount("");
      setMovementReason("");
      setMovementReference("");
      await refresh(shift.id);
    } catch (e) {
      setError(shiftErrorMessage(e, "No se pudo registrar el movimiento."));
    } finally {
      setBusy(false);
    }
  }

  async function handleClose() {
    if (!shift) return;
    const scaled = parseMoneyInput(countedCash);
    if (scaled == null) {
      setError("Ingresa el efectivo contado.");
      return;
    }
    // The reason is only required for a real cent-level difference, matching
    // the backend comparison (SPEC-W259). forceReason covers the fallback when
    // the backend still answers difference-reason-required.
    const needsReason = roundToCents(scaled - (active?.expected_cash ?? 0)) !== 0 || forceReason;
    if (needsReason && differenceReason.trim().length < 4) {
      setError("El motivo de diferencia es obligatorio (mínimo 4 caracteres).");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await closeShift(shift.id, {
        counted_cash: scaled,
        difference_reason: needsReason ? differenceReason.trim() : undefined,
      });
      setShift(result.shift);
      setReport(result.report);
      setCountedCash("");
      setDifferenceReason("");
      setForceReason(false);
      setShowTicket(false);
      onShiftChange?.(result.shift.status === "OPEN" ? result.shift : null);
    } catch (e) {
      // Fallback: the backend may still enforce the reason (SPEC-W259 not
      // deployed yet). Reveal the field instead of blocking the form.
      const { type } = (e ?? {}) as { type?: string };
      if (type?.endsWith("/difference-reason-required")) {
        setForceReason(true);
      }
      setError(shiftErrorMessage(e, "No se pudo cerrar el turno."));
    } finally {
      setBusy(false);
    }
  }

  const active = shift?.status === "OPEN" ? shift : null;
  const closed = shift?.status === "CLOSED" ? shift : null;
  const closedDifferenceCents = closed?.difference_cash != null ? roundToCents(closed.difference_cash) : null;
  const parsedCounted = parseMoneyInput(countedCash);
  const countedDifference = parsedCounted != null ? parsedCounted - (active?.expected_cash ?? 0) : null;
  const countedDifferenceCents = countedDifference != null ? roundToCents(countedDifference) : null;
  const differenceRequired = forceReason || (countedDifferenceCents != null && countedDifferenceCents !== 0);
  const differenceReasonValid = differenceReason.trim().length >= 4;
  const referenceRequired = movementType === "CASH_OUT";
  const referenceMissing = referenceRequired && movementReference.trim() === "";

  const activeBreakdown = resolveShiftBreakdown(report);
  const activeSaleCount = resolveShiftSaleCount(report);
  const controlCountedScaled = parseMoneyInput(controlCountedCash);
  const controlDifferenceScaled =
    controlCountedScaled != null ? controlCountedScaled - (active?.expected_cash ?? 0) : null;
  const controlDifferenceCents =
    controlDifferenceScaled != null ? roundToCents(controlDifferenceScaled) : null;

  const xTicketData: ShiftReportPrintData | null = active
    ? {
        kind: "X",
        businessName,
        emissionPoint: active.emission_point || emissionPoint,
        operatorName: active.operator_name || operatorName || operatorId,
        openedAt: active.opened_at,
        generatedAt: report?.generated_at,
        closedAt: active.closed_at,
        openingCash: active.opening_cash ?? 0,
        cashSales: active.cash_sales ?? 0,
        cardSales: active.card_sales ?? 0,
        transferSales: active.transfer_sales ?? 0,
        totalSales:
          active.total_sales ??
          (active.cash_sales ?? 0) + (active.card_sales ?? 0) + (active.transfer_sales ?? 0),
        cashIn: active.cash_in ?? 0,
        cashOut: active.cash_out ?? 0,
        expectedCash: active.expected_cash ?? 0,
        countedCash: controlCountedScaled ?? undefined,
        differenceCash: controlDifferenceCents ?? undefined,
        breakdown: activeBreakdown,
      }
    : null;

  const zTicketData: ShiftReportPrintData | null = closed
    ? {
        kind: "Z",
        businessName,
        emissionPoint: closed.emission_point || emissionPoint,
        operatorName: closed.operator_name || operatorName || operatorId,
        openedAt: closed.opened_at,
        generatedAt: report?.generated_at,
        closedAt: closed.closed_at,
        openingCash: closed.opening_cash ?? 0,
        cashSales: closed.cash_sales ?? 0,
        cardSales: closed.card_sales ?? 0,
        transferSales: closed.transfer_sales ?? 0,
        totalSales:
          closed.total_sales ??
          (closed.cash_sales ?? 0) + (closed.card_sales ?? 0) + (closed.transfer_sales ?? 0),
        cashIn: closed.cash_in ?? 0,
        cashOut: closed.cash_out ?? 0,
        expectedCash: closed.expected_cash ?? 0,
        countedCash: closed.counted_cash ?? undefined,
        differenceCash: closed.difference_cash ?? undefined,
        differenceReason: closed.difference_reason ?? undefined,
        zFolio: closed.z_folio ?? undefined,
        breakdown: resolveShiftBreakdown(report),
      }
    : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="shift-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        className={`flex max-h-[92vh] w-full flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl ${
          active || closed ? "max-w-xl" : "max-w-md"
        }`}
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <Wallet className="h-4 w-4 text-accent-brand" aria-hidden="true" data-icon="inline-start" />
            <h2 id="shift-dialog-title" className="text-base font-bold">Turno de Caja</h2>
            {shiftBadge(shift?.status)}
          </div>
          <Button variant="ghost" size="xs" className="h-8 w-8 px-0" onClick={onClose} disabled={busy} aria-label="Cerrar">
            <X className="h-4 w-4" aria-hidden="true" data-icon="inline-end" />
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {loading && <p className="text-sm text-muted-foreground">Cargando turno…</p>}
          {error && (
            <div role="alert" className="mb-3 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/15 px-3 py-2 text-xs text-destructive">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" data-icon="inline-start" />
              <span>{error}</span>
            </div>
          )}

          {!loading && !active && !closed && (
            <div className="flex flex-col gap-3 rounded-xl border border-border p-4">
              <h3 className="text-sm font-semibold">Apertura de Turno</h3>
              <p className="text-xs text-muted-foreground">
                Punto {emissionPoint} · Operador {operatorName || operatorId}
              </p>
              <label className="flex flex-col gap-1 text-xs font-medium">
                Fondo inicial (USD)
                <Input
                  type="text"
                  inputMode="decimal"
                  value={openingCash}
                  onChange={(e) => setOpeningCash(sanitizeMoneyInput(e.target.value))}
                />
              </label>
              <Button variant="accent" onClick={() => void handleOpen()} disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                Abrir caja
              </Button>
            </div>
          )}

          {active && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span>Punto de emisión: <strong className="text-foreground">{active.emission_point || emissionPoint}</strong></span>
                <span>Operador: <strong className="text-foreground">{active.operator_name || operatorName || operatorId}</strong></span>
                {active.opened_at && <span>Apertura: {formatReceiptIssuedAt(active.opened_at)}</span>}
                {report?.generated_at && <span>Generado: {formatReceiptIssuedAt(report.generated_at)}</span>}
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Fondo inicial</p><p className="font-bold">{formatScaledMoney(active.opening_cash)}</p></div>
                <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Ventas efectivo</p><p className="font-bold">{formatScaledMoney(active.cash_sales ?? 0)}</p></div>
                <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Ventas tarjeta</p><p className="font-bold">{formatScaledMoney(active.card_sales ?? 0)}</p></div>
                <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Ventas transferencia</p><p className="font-bold">{formatScaledMoney(active.transfer_sales ?? 0)}</p></div>
                <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Total ventas</p><p className="font-bold">{formatScaledMoney(active.total_sales ?? (active.cash_sales ?? 0) + (active.card_sales ?? 0) + (active.transfer_sales ?? 0))}</p></div>
                <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Entradas</p><p className="font-bold">{formatScaledMoney(active.cash_in ?? 0)}</p></div>
                <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Salidas</p><p className="font-bold">{formatScaledMoney(active.cash_out ?? 0)}</p></div>
                <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Efectivo esperado</p><p className="font-bold">{formatScaledMoney(active.expected_cash ?? 0)}</p></div>
              </div>

              <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Desglose por tipo</h3>
                  <span className="text-[11px] text-muted-foreground">Ventas: {activeSaleCount}</span>
                </div>
                {activeBreakdown.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Sin movimientos registrados.</p>
                ) : (
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-muted-foreground">
                        <th className="py-1 font-medium">Tipo</th>
                        <th className="py-1 text-right font-medium">Cant.</th>
                        <th className="py-1 text-right font-medium">Monto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeBreakdown.map((row) => (
                        <tr key={row.movement_type} className="border-t border-border">
                          <td className="py-1">{movementTypeLabel(row.movement_type)}</td>
                          <td className="py-1 text-right font-mono">{row.count}</td>
                          <td className="py-1 text-right font-mono">{formatScaledMoney(row.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
                <h3 className="text-sm font-semibold">Conteo de control X</h3>
                <p className="text-[11px] text-muted-foreground">Control local: no cierra el turno ni se guarda.</p>
                <label className="flex flex-col gap-1 text-xs font-medium">
                  Conteo de control (USD)
                  <Input
                    type="text"
                    inputMode="decimal"
                    value={controlCountedCash}
                    onChange={(e) => setControlCountedCash(sanitizeMoneyInput(e.target.value))}
                  />
                </label>
                {controlDifferenceCents != null && (
                  <p className="text-xs">
                    Diferencia local: <span className="font-mono font-semibold">{formatScaledMoney(controlDifferenceCents)}</span>
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
                <h3 className="text-sm font-semibold">Entrega de turno</h3>
                <p className="text-xs text-muted-foreground">
                  <strong className="text-foreground">Ruta con supervisor (MANAGER/ADMIN):</strong> ejecutar el Cierre Z para sellar la responsabilidad y abrir un turno nuevo con el fondo declarado por el entrante.
                </p>
                <p className="text-xs text-muted-foreground">
                  <strong className="text-foreground">Ruta sin supervisor:</strong> imprimir el Corte X de entrega con el conteo y las firmas; un supervisor debe cerrar el Z. El turno saliente puede permanecer abierto.
                </p>
              </div>

              <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
                <h3 className="text-sm font-semibold">Movimiento de caja chica</h3>
                <div className="flex gap-2">
                  <Button type="button" variant={movementType === "CASH_IN" ? "default" : "outline"} size="sm" onClick={() => setMovementType("CASH_IN")}>Entrada</Button>
                  <Button type="button" variant={movementType === "CASH_OUT" ? "default" : "outline"} size="sm" onClick={() => setMovementType("CASH_OUT")}>Salida</Button>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-xs font-medium">
                    Monto (USD)
                    <Input
                      type="text"
                      inputMode="decimal"
                      value={movementAmount}
                      onChange={(e) => setMovementAmount(sanitizeMoneyInput(e.target.value))}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium">Razón<Input value={movementReason} onChange={(e) => setMovementReason(e.target.value)} /></label>
                </div>
                {referenceRequired && (
                  <label className="flex flex-col gap-1 text-xs font-medium">
                    Comprobante / referencia
                    <Input
                      value={movementReference}
                      onChange={(e) => setMovementReference(e.target.value)}
                      aria-invalid={referenceMissing}
                      aria-required="true"
                      data-invalid={referenceMissing || undefined}
                    />
                  </label>
                )}
                <Button variant="outline" onClick={() => void handleMovement()} disabled={busy || referenceMissing}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" data-icon="inline-start" /> : null}
                  Registrar movimiento
                </Button>
              </div>

              {canCloseShift && (
                <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
                  <h3 className="text-sm font-semibold">Cierre Definitivo Z</h3>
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
                    />
                  </label>
                  {countedDifference != null && countedDifferenceCents != null && (
                    <p className="text-xs text-muted-foreground">
                      Diferencia: {formatScaledMoney(countedDifferenceCents)}
                    </p>
                  )}
                  {!differenceRequired && countedDifference != null && countedDifference !== 0 && (
                    <p className="text-[11px] text-muted-foreground">Residuo sub-centavo por redondeo; no requiere motivo.</p>
                  )}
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
                      <span className="text-[11px] font-normal text-muted-foreground">Mínimo 4 caracteres.</span>
                    </label>
                  )}
                  <Button
                    variant="accent"
                    onClick={() => void handleClose()}
                    disabled={busy || (differenceRequired && !differenceReasonValid)}
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" data-icon="inline-start" /> : null}
                    Cerrar turno (Z)
                  </Button>
                </div>
              )}

              <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Ticket térmico X</h3>
                  <Button type="button" variant="outline" size="sm" onClick={() => setShowTicket((v) => !v)} aria-expanded={showTicket}>
                    {showTicket ? "Ocultar ticket X" : "Ver ticket X"}
                  </Button>
                </div>
                {showTicket && xTicketData && (
                  <ShiftReportPrint
                    data={xTicketData}
                    width={ticketWidth}
                    onWidthChange={setTicketWidth}
                    printLabel="Imprimir Corte X"
                  />
                )}
              </div>
            </div>
          )}

          {closed && (
            <div className="flex flex-col gap-3 rounded-xl border border-border p-4">
              <div className="flex items-center gap-2"><h3 className="text-sm font-semibold">Cierre Z</h3>{differenceBadge(closedDifferenceCents)}</div>
              {closed.z_folio != null && (
                <p className="text-sm">
                  Folio Z: <span className="font-mono font-bold">{formatShiftZFolio(closed.z_folio)}</span>
                </p>
              )}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 text-sm">
                <div><p className="text-muted-foreground text-xs">Esperado</p><p className="font-bold">{formatScaledMoney(closed.expected_cash ?? 0)}</p></div>
                <div><p className="text-muted-foreground text-xs">Contado</p><p className="font-bold">{formatScaledMoney(closed.counted_cash ?? 0)}</p></div>
                <div><p className="text-muted-foreground text-xs">Diferencia</p><p className="font-bold">{formatScaledMoney(closedDifferenceCents ?? 0)}</p></div>
              </div>
              {closed.difference_reason && (
                <p className="text-xs text-muted-foreground">Motivo: {closed.difference_reason}</p>
              )}
              <div className="flex flex-col gap-2 border-t border-border pt-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Ticket térmico Z</h3>
                  <Button type="button" variant="outline" size="sm" onClick={() => setShowTicket((v) => !v)} aria-expanded={showTicket}>
                    {showTicket ? "Ocultar ticket Z" : "Ver ticket Z"}
                  </Button>
                </div>
                {showTicket && zTicketData && (
                  <ShiftReportPrint
                    data={zTicketData}
                    width={ticketWidth}
                    onWidthChange={setTicketWidth}
                    printLabel="Imprimir Corte Z"
                  />
                )}
              </div>
            </div>
          )}

          {report && report.movements && report.movements.length > 0 && (
            <div className="mt-4 flex flex-col gap-2">
              <h3 className="text-sm font-semibold">Movimientos ({report.movement_count ?? report.movements.length})</h3>
              <ul className="flex flex-col gap-1 text-xs">
                {report.movements.map((m, i) => (
                  <li key={m.id ?? i} className="flex items-center justify-between rounded border border-border px-2 py-1">
                    <span>{movementTypeLabel(m.movement_type)} · {m.reason || "—"}</span>
                    <span className="font-mono">{formatScaledMoney(m.amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
