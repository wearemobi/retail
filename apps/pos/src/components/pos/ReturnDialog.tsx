import { useEffect, useMemo, useState } from "react";
import { Alert, AlertDescription, AlertTitle, Badge, Button, QuantityStepper } from "@wearemobi/ui";
import { AlertTriangle, CheckCircle2, RotateCcw, Search, X } from "lucide-react";
import {
  formatScaledMoney,
  formatScaledQuantity,
  fromScaled,
  toScaled,
} from "../../lib/quantity";
import {
  getCurrentEmissionPoint,
  lookupSaleForReturn,
  newOrderIdempotencyKey,
  resolveTenantId,
  submitPosReturn,
  type CreateReturnRequest,
  type ReturnDisposition,
  type ReturnRecord,
  type ReturnRefundMethod,
  type SaleLookupItem,
  type SaleLookupResponse,
} from "../../lib/api";
import { useAuthStore } from "../../store/auth";
import {
  ThermalReceiptPrint,
  formatReceiptIssuedAt,
  type ThermalPaperWidth,
} from "@wearemobi/pay/print";

type Step = "lookup" | "configure" | "receipt";

interface ReturnLine {
  sku: string;
  description: string;
  quantitySold: number;
  quantityReturned: number;
  quantityReturnable: number;
  unitPrice: number;
  returnQuantity: number;
  disposition: ReturnDisposition;
}

interface ReturnDialogProps {
  open: boolean;
  onClose: () => void;
  onCompleted: () => void;
  currentShiftOpen?: boolean;
  isOnline?: boolean;
  onOpenShift?: () => void;
}

const REASON_OPTIONS = [
  "Producto dañado",
  "Error en cobro",
  "Cliente desistió",
  "Producto equivocado",
  "Otro",
] as const;

const REFUND_OPTIONS: { value: ReturnRefundMethod; label: string }[] = [
  { value: "CASH", label: "Efectivo" },
  { value: "CARD", label: "Tarjeta" },
  { value: "TRANSFER", label: "Transferencia" },
  { value: "RECEIVABLE_CREDIT", label: "Abono CxC" },
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function defaultDispositionForReason(reason: string): ReturnDisposition {
  return reason === "Producto dañado" ? "DAMAGED" : "RESTOCK";
}

function formatSaleHeader(sale: SaleLookupResponse): { title: string; subtitle?: string } {
  const candidates = [sale.folio, sale.display_id, sale.fiscal_document?.control_number]
    .map((v) => v?.trim() ?? "")
    .filter((v) => v !== "" && !UUID_RE.test(v));
  const title =
    candidates[0] ??
    (sale.order_id ? `Venta #${sale.order_id.slice(0, 8).toUpperCase()}` : "Venta");
  const control = sale.fiscal_document?.control_number?.trim();
  const subtitle = control && control !== title ? control : undefined;
  return { title, subtitle };
}

function toReturnLine(item: SaleLookupItem, disposition: ReturnDisposition = "RESTOCK"): ReturnLine {
  const sold = item.quantity_sold ?? 0;
  const returned = item.quantity_returned ?? 0;
  const returnable = item.quantity_returnable ?? Math.max(0, sold - returned);
  return {
    sku: item.sku ?? "",
    description: item.description ?? item.sku ?? "Ítem",
    quantitySold: sold,
    quantityReturned: returned,
    quantityReturnable: returnable,
    unitPrice: item.unit_price ?? 0,
    returnQuantity: 0,
    disposition,
  };
}

function normalizeLookupQuery(raw: string): string {
  const value = raw.trim();
  if (!value) return "";
  try {
    const url = new URL(value);
    const codGen = url.searchParams.get("codGen");
    if (codGen) return codGen.trim();
  } catch {
    // not a URL, keep as-is
  }
  return value.replace(/^#/, "").trim();
}

function isDte01(sale: SaleLookupResponse | null): boolean {
  return (sale?.document_type ?? "").trim() === "01";
}

export default function ReturnDialog({
  open,
  onClose,
  onCompleted,
  currentShiftOpen = false,
  onOpenShift,
}: ReturnDialogProps) {
  const [step, setStep] = useState<Step>("lookup");
  const [query, setQuery] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const [sale, setSale] = useState<SaleLookupResponse | null>(null);
  const [lines, setLines] = useState<ReturnLine[]>([]);
  const [reasonChoice, setReasonChoice] = useState<(typeof REASON_OPTIONS)[number]>("Producto dañado");
  const [reasonText, setReasonText] = useState("");
  const [refundMethod, setRefundMethod] = useState<ReturnRefundMethod>("CASH");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [result, setResult] = useState<ReturnRecord | null>(null);
  const [receiptWidth, setReceiptWidth] = useState<ThermalPaperWidth>("80mm");

  const requiresFullInvalidation = isDte01(sale);
  const isPendingDte =
    (sale?.dte_status ?? "").toUpperCase() === "PENDING" ||
    (sale?.document_type ?? "").toUpperCase() === "NONE";
  const selectedLines = useMemo(() => lines.filter((l) => l.returnQuantity > 0), [lines]);
  const returnSubtotal = useMemo(
    () => selectedLines.reduce((sum, l) => sum + Math.round((l.returnQuantity * l.unitPrice) / 10000), 0),
    [selectedLines],
  );

  useEffect(() => {
    if (!open) return;
    setStep("lookup");
    setQuery("");
    setLookupLoading(false);
    setLookupError("");
    setSale(null);
    setLines([]);
    setReasonChoice("Producto dañado");
    setReasonText("");
    setRefundMethod("CASH");
    setSubmitting(false);
    setSubmitError("");
    setResult(null);
  }, [open]);

  if (!open) return null;

  async function handleLookup() {
    const q = normalizeLookupQuery(query);
    if (!q) {
      setLookupError("Ingresa un folio, número de control, código de generación o URL QR.");
      return;
    }
    setLookupLoading(true);
    setLookupError("");
    setSale(null);
    try {
      const found = await lookupSaleForReturn(q);
      const initialDisposition = defaultDispositionForReason(reasonChoice);
      const nextLines = (found.items ?? []).map((item) => toReturnLine(item, initialDisposition));
      const dte01 = (found.document_type ?? "").trim() === "01";
      setSale(found);
      setLines(
        dte01
          ? nextLines.map((l) => ({ ...l, returnQuantity: l.quantityReturnable }))
          : nextLines,
      );
      setStep("configure");
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : "No se encontró la venta.");
    } finally {
      setLookupLoading(false);
    }
  }

  function setLineQuantity(sku: string, units: number) {
    if (requiresFullInvalidation) return;
    const scaled = Math.max(0, toScaled(units));
    setLines((prev) =>
      prev.map((l) => {
        if (l.sku !== sku) return l;
        return { ...l, returnQuantity: Math.min(scaled, l.quantityReturnable) };
      }),
    );
  }

  function setDisposition(sku: string, disposition: ReturnDisposition) {
    setLines((prev) => prev.map((l) => (l.sku === sku ? { ...l, disposition } : l)));
  }

  function handleReasonChange(nextReason: (typeof REASON_OPTIONS)[number]) {
    setReasonChoice(nextReason);
    const nextDisposition = defaultDispositionForReason(nextReason);
    setLines((prev) => prev.map((l) => ({ ...l, disposition: nextDisposition })));
  }

  const reason = (reasonChoice === "Otro" ? reasonText : reasonChoice).trim();
  const needsCashShift = refundMethod === "CASH" && !currentShiftOpen;
  const canSubmit =
    !!sale?.order_id &&
    selectedLines.length > 0 &&
    reason.length > 0 &&
    !needsCashShift &&
    !isPendingDte &&
    !submitting;

  async function handleSubmit() {
    if (!sale?.order_id || !canSubmit || isPendingDte) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      const fullReturn = lines.length > 0 && lines.every((l) => l.returnQuantity > 0 && l.returnQuantity === l.quantityReturnable);
      const fiscalAction = isDte01(sale) ? "INVALIDATION" : "CREDIT_NOTE_05";
      const payload: CreateReturnRequest = {
        original_order_id: sale.order_id,
        return_type: fullReturn ? "FULL" : "PARTIAL",
        fiscal_action: fiscalAction,
        refund_method: refundMethod,
        reason,
        emission_point: getCurrentEmissionPoint(),
        ...(useAuthStore.getState().operatorId ? {} : {}),
        items: selectedLines.map((l) => ({
          sku: l.sku,
          description: l.description,
          quantity_returned: l.returnQuantity,
          unit_price: l.unitPrice,
          disposition: l.disposition,
        })),
      };
      const record = await submitPosReturn(payload, newOrderIdempotencyKey());
      setResult(record);
      setStep("receipt");
      onCompleted();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "No fue posible registrar la devolución.");
    } finally {
      setSubmitting(false);
    }
  }

  const receiptData = result
    ? {
        businessName: "MobiWare Retail",
        tenantId: resolveTenantId(),
        emissionPoint: result.emission_point || getCurrentEmissionPoint(),
        operatorName: useAuthStore.getState().operatorName || undefined,
        documentType: (result.fiscal_action === "CREDIT_NOTE_05" ? "03" : "01") as "01" | "03",
        controlNumber: result.id ? `RET-${result.id.slice(0, 8).toUpperCase()}` : undefined,
        generationCode: sale?.fiscal_document?.generation_code,
        mhStatus: result.fiscal_action === "INVALIDATION" ? "INVALIDACIÓN" : "NOTA DE CRÉDITO 05",
        customerName: sale?.customer_name,
        customerTaxId: sale?.customer_tax_id,
        paymentMethod: REFUND_OPTIONS.find((o) => o.value === result.refund_method)?.label ?? result.refund_method,
        items: (result.items ?? selectedLines).map((item: any) => ({
          description: item.description ?? item.sku ?? "Ítem",
          quantity: item.quantity_returned ?? 0,
          unitPrice: item.unit_price ?? 0,
          lineTotal:
            item.line_total ??
            Math.round(((item.quantity_returned ?? 0) * (item.unit_price ?? 0)) / 10000),
        })),
        subtotal: result.subtotal ?? returnSubtotal,
        taxAmount: result.tax_amount ?? 0,
        total: result.total_refund ?? returnSubtotal,
        totalPaid: result.total_refund ?? returnSubtotal,
        changeDue: 0,
        issuedAt: result.created_at ?? new Date().toISOString(),
      }
    : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Devolución"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2 sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <div className="flex max-h-[92dvh] min-w-0 w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <RotateCcw className="h-4 w-4 text-accent-brand" aria-hidden="true" />
              Devolución
            </h2>
            <p className="text-xs text-muted-foreground">
              {step === "lookup" && "Paso 1 de 3 · Buscar venta origen"}
              {step === "configure" && "Paso 2 de 3 · Configurar devolución"}
              {step === "receipt" && "Paso 3 de 3 · Comprobante de devolución"}
            </p>
          </div>
          <Button
            variant="ghost"
            size="xs"
            onClick={onClose}
            disabled={submitting}
            aria-label="Cerrar"
            className="h-8 w-8 px-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        <div className="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden p-3 sm:p-4">
          {step === "lookup" && (
            <div className="space-y-3">
              <label className="block text-sm font-medium" htmlFor="return-lookup">
                Folio, número de control, código de generación o URL QR
              </label>
              <div className="flex gap-2">
                <input
                  id="return-lookup"
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleLookup();
                    }
                  }}
                  placeholder="Ej. #105, DTE-03-..., codGen o URL QR MH"
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
                <Button
                  type="button"
                  variant="accent"
                  onClick={() => void handleLookup()}
                  disabled={lookupLoading}
                >
                  <Search className="h-4 w-4" aria-hidden="true" />
                  {lookupLoading ? "Buscando…" : "Buscar"}
                </Button>
              </div>
              {lookupError && (
                <Alert variant="destructive">
                  <AlertTitle>No se pudo buscar la venta</AlertTitle>
                  <AlertDescription>{lookupError}</AlertDescription>
                </Alert>
              )}
            </div>
          )}

          {step === "configure" && sale && (() => {
            const header = formatSaleHeader(sale);
            const hasAlerts =
              requiresFullInvalidation || isPendingDte || needsCashShift || Boolean(submitError);
            return (
            <div className="space-y-4">
              <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{header.title}</span>
                  <Badge variant="outline">{sale.document_type === "03" ? "CCF 03" : sale.document_type === "01" ? "CF 01" : sale.document_type === "NONE" ? "Sin DTE" : sale.document_type || "DTE"}</Badge>
                  {isPendingDte && <Badge variant="amber">Pendiente DTE</Badge>}
                  {header.subtitle && (
                    <span className="text-xs text-muted-foreground break-all">{header.subtitle}</span>
                  )}
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {sale.customer_name || "Consumidor final"} · Total {formatScaledMoney(sale.total_amount ?? 0)} · {sale.payment_method || "Pago"}
                  {sale.created_at ? ` · ${formatReceiptIssuedAt(sale.created_at) ?? sale.created_at}` : ""}
                </div>
              </div>

              {hasAlerts && (
                <div className="space-y-2">
                  {requiresFullInvalidation && (
                    <Alert variant="warning">
                      <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                      <AlertTitle>Invalidación total requerida (DTE 01)</AlertTitle>
                      <AlertDescription>
                        Para Consumidor Final (DTE 01) el flujo fiscal aplica invalidación total. Se preseleccionaron todas las unidades retornables.
                      </AlertDescription>
                    </Alert>
                  )}

                  {isPendingDte && (
                    <Alert variant="warning">
                      <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                      <AlertTitle>Devolución bloqueada: Pendiente de DTE</AlertTitle>
                      <AlertDescription>
                        Esta venta está pendiente de DTE. Emite o consolida el DTE desde Facturación antes de procesar una devolución.
                      </AlertDescription>
                    </Alert>
                  )}

                  {needsCashShift && (
                    <Alert variant="destructive">
                      <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                      <AlertTitle>Se requiere turno abierto para reembolso en efectivo</AlertTitle>
                      <AlertDescription className="flex flex-wrap items-center gap-2">
                        <span>Abre caja antes de confirmar una devolución en efectivo.</span>
                        {onOpenShift && (
                          <Button type="button" size="xs" variant="outline" onClick={onOpenShift}>
                            Abrir caja
                          </Button>
                        )}
                      </AlertDescription>
                    </Alert>
                  )}

                  {submitError && (
                    <Alert variant="destructive">
                      <AlertTitle>No se pudo registrar la devolución</AlertTitle>
                      <AlertDescription>{submitError}</AlertDescription>
                    </Alert>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <p className="text-sm font-medium">Ítems a devolver</p>
                {lines.map((line) => (
                  <div key={line.sku} className="rounded-lg border border-border p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{line.description}</p>
                        <p className="text-[11px] text-muted-foreground font-mono">
                          {line.sku} · vendido {formatScaledQuantity(line.quantitySold)} · retornable {formatScaledQuantity(line.quantityReturnable)}
                        </p>
                      </div>
                      <span className="text-xs font-mono">{formatScaledMoney(line.unitPrice)}</span>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="max-w-[220px]">
                        <QuantityStepper
                          value={fromScaled(line.returnQuantity)}
                          onChange={(next) => setLineQuantity(line.sku, next)}
                          min={0}
                          max={fromScaled(line.quantityReturnable)}
                          step={1}
                          allowDecimals={line.quantityReturnable % 10000 !== 0}
                          precision={4}
                          aria-label={`Cantidad a devolver de ${line.description}`}
                          disabled={requiresFullInvalidation}
                        />
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="xs"
                          variant={line.disposition === "RESTOCK" ? "default" : "outline"}
                          aria-pressed={line.disposition === "RESTOCK"}
                          onClick={() => setDisposition(line.sku, "RESTOCK")}
                        >
                          Reingresar a stock
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant={line.disposition === "DAMAGED" ? "destructive" : "outline"}
                          aria-pressed={line.disposition === "DAMAGED"}
                          onClick={() => setDisposition(line.sku, "DAMAGED")}
                        >
                          Dañado / Merma
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <label className="text-sm font-medium" htmlFor="return-reason">Motivo</label>
                  <select
                    id="return-reason"
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={reasonChoice}
                    onChange={(e) => handleReasonChange(e.target.value as (typeof REASON_OPTIONS)[number])}
                  >
                    {REASON_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                  {reasonChoice === "Otro" && (
                    <input
                      aria-label="Detalle del motivo"
                      value={reasonText}
                      onChange={(e) => setReasonText(e.target.value)}
                      placeholder="Describe el motivo"
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    />
                  )}
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium" htmlFor="return-refund">Método de reembolso</label>
                  <select
                    id="return-refund"
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={refundMethod}
                    onChange={(e) => setRefundMethod(e.target.value as ReturnRefundMethod)}
                  >
                    {REFUND_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                <div className="text-sm">
                  <span className="text-muted-foreground">Total a devolver: </span>
                  <span className="font-bold text-foreground">{formatScaledMoney(returnSubtotal)}</span>
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" onClick={() => setStep("lookup")} disabled={submitting}>
                    Atrás
                  </Button>
                  <Button type="button" variant="accent" onClick={() => void handleSubmit()} disabled={!canSubmit}>
                    {submitting ? "Procesando…" : "Confirmar devolución"}
                  </Button>
                </div>
              </div>
            </div>
            );
          })()}

          {step === "receipt" && result && receiptData && (
            <div className="space-y-3">
              <div className="flex items-center gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                <div className="flex flex-col gap-0.5">
                  <p className="text-sm font-bold">Devolución registrada</p>
                  <p className="text-xs">
                    {result.fiscal_action === "INVALIDATION" ? "Invalidación" : "Nota de Crédito 05"} · Total devuelto {formatScaledMoney(result.total_refund ?? 0)}
                  </p>
                  {result.id && <p className="text-[11px] font-mono break-all">ID: {result.id}</p>}
                </div>
              </div>

              <div className="rounded-lg border border-border bg-muted/20 p-3 text-sm space-y-1">
                <p><span className="text-muted-foreground">Acción fiscal:</span> {result.fiscal_action === "INVALIDATION" ? "Invalidación total" : "Nota de Crédito (DTE 05)"}</p>
                <p><span className="text-muted-foreground">Reembolso:</span> {REFUND_OPTIONS.find((o) => o.value === result.refund_method)?.label ?? result.refund_method}</p>
                <p><span className="text-muted-foreground">Estado:</span> {result.fiscal_action ? "Procesada" : "Registrada"}</p>
              </div>

              <ThermalReceiptPrint
                width={receiptWidth}
                onWidthChange={setReceiptWidth}
                printLabel="Imprimir Ticket"
                data={receiptData}
              />

              <div className="flex justify-end gap-2 border-t border-border pt-3">
                <Button type="button" variant="accent" onClick={onClose}>
                  ✓ Listo / Cerrar
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
