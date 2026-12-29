import { useEffect, useState } from "react";
import { AlertTriangle, ArrowLeft, Check, Printer, X } from "lucide-react";
import { Alert, AlertDescription, AlertTitle, Button } from "@wearemobi/ui";
import { PaymentForm } from "@wearemobi/pay/ui";
import type {
  CustomerOption,
  DocumentType,
  PaymentMethod,
  PaymentSubmission,
} from "@wearemobi/pay";
import {
  WAREHOUSE_ID,
  fetchCustomers,
  fetchTenantFiscalProfile,
  getCurrentEmissionPoint,
  isApiNetworkError,
  newOrderIdempotencyKey,
  resolveTenantId,
  submitCheckout,
  submitOrderCheckout,
  type CheckoutRequest,
  type Customer,
  type Order,
  type OrderCheckoutRequest,
  type OrderItem,
  type TenantFiscalProfile,
} from "../../lib/api";
import { enqueueOfflineSale } from "../../lib/offlineStore";
import {
  cartLineTotal,
  resolveCartTotals,
  roundToCent,
  useCartStore,
} from "../../store/cart.store";
import {
  formatScaledMoney,
  fromScaled,
  toScaled,
} from "../../lib/quantity";
import type { CartItem } from "../../store/cart.store";
import { useAuthStore, storedBusinessId } from "../../store/auth";
import { useCheckoutPrerequisites } from "../../hooks/useCheckoutPrerequisites";
import {
  ThermalReceiptPrint,
  formatMhStatus,
  formatReceiptIssuedAt,
  type ThermalPaperWidth,
} from "@wearemobi/pay/print";

const METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: "Efectivo",
  CARD: "Tarjeta",
  TRANSFER: "Transferencia",
  CHECK: "Cheque",
};

const POS_PAYMENT_METHODS: Record<PaymentMethod, string> = {
  CASH: "01",
  CARD: "02",
  TRANSFER: "03",
  CHECK: "04",
};

interface CheckoutSuccess {
  orderId?: string;
  displayId?: string;
  folio?: number;
  controlNumber?: string;
  generationCode?: string;
  selloRecibido?: string;
  ambiente?: "00" | "01" | string;
  mhStatus?: string;
  subtotal: number;
  total: number;
  totalPaid: number;
  changeDue: number;
  receiptItems: { description: string; quantity: number; unitPrice: number; lineTotal: number }[];
  taxAmount?: number;
  documentType: DocumentType;
  customerName?: string;
  customerTaxId?: string;
  paymentLabel: string;
  issuedAt: string;
  contingency?: boolean;
  idempotencyKey?: string;
}

interface CheckoutDialogProps {
  open: boolean;
  items: CartItem[];
  total: number;
  subtotal?: number;
  taxTotal?: number;
  taxLabel?: string;
  activeOrder?: Order | null;
  orderItems?: OrderItem[];
  onClose: () => void;
  onCompleted: () => void;
  /** Optional: current cash shift (SPEC-WRTL16 prerequisites). */
  currentShiftOpen?: boolean;
  isOnline?: boolean;
  onOpenShift?: () => void;
}

function orderPaymentMethod(
  method: PaymentMethod,
): "CASH" | "CREDIT_CARD" | "TRANSFER" {
  if (method === "CARD") return "CREDIT_CARD";
  if (method === "TRANSFER") return "TRANSFER";
  return "CASH";
}

function toCustomerOption(customer: Customer): CustomerOption {
  return {
    id: String(customer.id ?? customer.tax_id ?? ""),
    name: customer.legal_name || customer.commercial_name || "Cliente",
    taxId: (customer.tax_id ?? "").trim() || undefined,
  };
}

async function searchCustomers(term: string): Promise<CustomerOption[]> {
  const customers = await fetchCustomers(term);
  return customers
    .filter((customer) => (customer.tax_id ?? "").trim() !== "")
    .map(toCustomerOption)
    .filter((customer) => customer.id !== "");
}

export default function CheckoutDialog({
  open,
  items,
  total,
  subtotal,
  taxTotal,
  taxLabel = "Impuestos",
  activeOrder = null,
  orderItems = [],
  onClose,
  onCompleted,
  currentShiftOpen,
  isOnline = true,
  onOpenShift,
}: CheckoutDialogProps) {
  const orderMode = activeOrder !== null;
  const activeTotal = orderMode ? activeOrder.total_amount ?? 0 : total;
  // Normalize to whole-cent multiples to avoid sub-cent residues (SPEC-WRTL16 / ADR-001).
  const payableTotal = roundToCent(activeTotal);
  const displayItemCount = orderMode ? orderItems.length : items.length;
  const taxRateBps = useCartStore((s) => s.taxRateBps);
  const serverQuote = useCartStore((s) => s.serverQuote);
  const localFallback = !orderMode ? resolveCartTotals(items, taxRateBps, serverQuote) : null;
  const orderLinesSubtotal = orderMode
    ? orderItems.reduce((sum, it) => sum + (it.line_total ?? 0), 0)
    : 0;
  const displayTax = orderMode
    ? Math.max(0, payableTotal - roundToCent(orderLinesSubtotal))
    : (taxTotal ?? localFallback?.taxTotal ?? 0);
  const displaySubtotal = orderMode
    ? roundToCent(orderLinesSubtotal)
    : (subtotal ?? localFallback?.subtotal ?? roundToCent(total - (taxTotal ?? 0)));
  const prerequisites = useCheckoutPrerequisites({
    itemCount: orderMode ? orderItems.length : items.length,
    isOnline,
    currentShiftOpen,
  });
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<CheckoutSuccess | null>(null);
  const [showTicketView, setShowTicketView] = useState(false);
  const [receiptWidth, setReceiptWidth] = useState<ThermalPaperWidth>("80mm");
  const [fiscalProfile, setFiscalProfile] = useState<TenantFiscalProfile | null>(null);

  useEffect(() => {
    if (!open) {
      setShowTicketView(false);
      return;
    }
    let cancelled = false;
    fetchTenantFiscalProfile()
      .then((profile) => {
        if (!cancelled && profile) setFiscalProfile(profile);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open]);
  const operatorName = useAuthStore((s) => s.operatorName);
  const emissionPoint = getCurrentEmissionPoint();
  const authBusinessId = useAuthStore((s) => s.businessId ?? "");
  const resolvedStoredBusinessId =
    typeof storedBusinessId === "function" ? storedBusinessId(resolveTenantId()) : "";
  const businessId = (authBusinessId || resolvedStoredBusinessId || "").trim();

  const openOrderId = activeOrder?.id;

  useEffect(() => {
    if (!open) return;
    setSubmitting(false);
    setSuccess(null);
    // `activeTotal` is intentionally read only when the dialog opens;
    // clearing the cart after a successful sale must not reset the receipt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, openOrderId]);

  if (!open) return null;

  async function handleConfirm(submission: PaymentSubmission) {
    setSubmitting(true);

    const idempotencyKey = newOrderIdempotencyKey();
    const tenantId = resolveTenantId();
    const { documentType, customer } = submission;
    const primaryMethod = submission.payments[0]?.method ?? "CASH";
    const paymentLabel = METHOD_LABELS[primaryMethod];
    const totalPaidFallback = submission.totalPaidScaled;
    const changeOnSuccess = submission.changeDueScaled;

    function handleContingency(params: {
      kind: "ORDER_CHECKOUT" | "POS_CHECKOUT";
      orderId?: string;
      displayId?: string | null;
      payload: CheckoutRequest | OrderCheckoutRequest;
      total: number;
      receiptItems: CheckoutSuccess["receiptItems"];
      taxAmount?: number;
      customerName?: string;
      customerTaxId?: string;
    }) {
      enqueueOfflineSale(tenantId, {
        idempotencyKey,
        tenantId,
        kind: params.kind,
        orderId: params.orderId,
        payload: params.payload,
        total: params.total,
        customerName: params.customerName,
        customerTaxId: params.customerTaxId,
        // The NONE document type is already preserved in `payload.document_type`.
        documentType: documentType === "NONE" ? undefined : documentType,
        paymentLabel,
        receiptItems: params.receiptItems,
        createdAt: new Date().toISOString(),
        status: "PENDING",
      });
      setSuccess({
        ...(params.kind === "ORDER_CHECKOUT"
          ? { orderId: params.orderId, displayId: params.displayId ?? undefined }
          : {}),
        subtotal: displaySubtotal,
        total: params.total,
        totalPaid: roundToCent(totalPaidFallback),
        changeDue: roundToCent(changeOnSuccess),
        receiptItems: params.receiptItems,
        taxAmount: params.taxAmount ?? displayTax,
        ambiente: fiscalProfile?.ambiente,
        documentType,
        customerName: params.customerName,
        customerTaxId: params.customerTaxId,
        paymentLabel,
        issuedAt: new Date().toISOString(),
        contingency: true,
        idempotencyKey,
      });
      onCompleted();
    }

    try {
      if (orderMode && activeOrder?.id) {
        const payload: OrderCheckoutRequest = {
          document_type: documentType,
          emission_point: emissionPoint,
          payments: submission.payments.map((line) => ({
            payment_method: orderPaymentMethod(line.method),
            amount: fromScaled(line.amountScaled),
          })),
        };
        if (customer) {
          payload.customer = {
            customer_id: customer.id,
            name: customer.name,
            tax_id: customer.taxId ?? "",
            document_type: "36",
          };
        }

        const receiptItems = orderItems.map((it) => ({
          description: it.name ?? it.sku ?? "Ítem",
          quantity: it.quantity ?? 0,
          unitPrice: it.unit_price ?? 0,
          lineTotal: it.line_total ?? Math.round(((it.quantity ?? 0) * (it.unit_price ?? 0)) / 10000),
        }));

        try {
          const response = await submitOrderCheckout(activeOrder.id, payload, idempotencyKey);
          const rawFiscal = (response.fiscal_document ?? {}) as Record<string, unknown>;
          const paidScaled = response.total_paid
            ? roundToCent(toScaled(Number(response.total_paid)))
            : roundToCent(totalPaidFallback);
          const changeScaled = response.change_amount
            ? roundToCent(toScaled(Number(response.change_amount)))
            : roundToCent(Math.max(0, paidScaled - payableTotal));
          setSuccess({
            orderId: response.order_id ?? activeOrder.id,
            displayId: response.display_id ?? activeOrder.display_id,
            folio: response.folio_number,
            controlNumber:
              typeof rawFiscal.control_number === "string" ? rawFiscal.control_number : undefined,
            generationCode: response.fiscal_document?.generation_code,
            selloRecibido:
              typeof rawFiscal.sello_recibido === "string"
                ? rawFiscal.sello_recibido
                : typeof rawFiscal.stamp === "string"
                  ? rawFiscal.stamp
                  : undefined,
            ambiente:
              typeof rawFiscal.ambiente === "string" ? rawFiscal.ambiente : fiscalProfile?.ambiente,
            mhStatus: response.fiscal_document?.mh_status,
            subtotal: displaySubtotal,
            taxAmount: displayTax,
            total: payableTotal,
            totalPaid: paidScaled,
            changeDue: changeScaled,
            receiptItems,
            documentType,
            customerName: customer?.name ?? activeOrder.customer_name,
            customerTaxId: customer?.taxId,
            paymentLabel,
            issuedAt: new Date().toISOString(),
          });
          onCompleted();
          return;
        } catch (err) {
          if (!isApiNetworkError(err)) throw err;
          handleContingency({
            kind: "ORDER_CHECKOUT",
            orderId: activeOrder.id,
            displayId: activeOrder.display_id,
            payload,
            total: payableTotal,
            receiptItems,
            customerName: customer?.name ?? activeOrder.customer_name,
            customerTaxId: customer?.taxId,
          });
          return;
        }
      }

      const body: CheckoutRequest = {
        ...(businessId ? { business_id: businessId } : { warehouse_id: WAREHOUSE_ID }),
        emission_point: emissionPoint,
        payment_method: POS_PAYMENT_METHODS[primaryMethod],
        document_type: documentType,
        currency: "USD",
        items: items.map((item) => ({
          sku: item.sku,
          description: item.name,
          quantity: item.quantity,
          unit_price: item.unitPrice,
          discount_amount: 0,
        })),
      };

      if (customer) {
        body.customer_id = customer.id;
      }

      const receiptItems = items.map((item) => ({
        description: item.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        lineTotal: cartLineTotal(item),
      }));

      try {
        const response = await submitCheckout(body, idempotencyKey);
        const raw = response as Record<string, unknown>;
        const rawPaid = roundToCent(
          typeof response.total_paid === "number" ? response.total_paid : totalPaidFallback,
        );
        const paidScaled = Math.max(payableTotal, rawPaid);
        const changeScaled = roundToCent(
          changeOnSuccess > 0 ? changeOnSuccess : Math.max(0, paidScaled - payableTotal),
        );
        setSuccess({
          orderId: response.order_id,
          folio: response.folio_number,
          controlNumber: response.control_number,
          generationCode: typeof raw.generation_code === "string" ? raw.generation_code : undefined,
          selloRecibido:
            typeof raw.sello_recibido === "string"
              ? raw.sello_recibido
              : typeof raw.stamp === "string"
                ? raw.stamp
                : undefined,
          ambiente: typeof raw.ambiente === "string" ? raw.ambiente : fiscalProfile?.ambiente,
          mhStatus: typeof raw.mh_status === "string" ? raw.mh_status : undefined,
          subtotal: displaySubtotal,
          taxAmount: displayTax,
          total: payableTotal,
          totalPaid: paidScaled,
          changeDue: changeScaled,
          receiptItems,
          documentType,
          customerName: customer?.name,
          customerTaxId: customer?.taxId,
          paymentLabel,
          issuedAt: new Date().toISOString(),
        });
        onCompleted();
      } catch (err) {
        if (!isApiNetworkError(err)) throw err;
        handleContingency({
          kind: "POS_CHECKOUT",
          payload: body,
          total: payableTotal,
          receiptItems,
          taxAmount: taxTotal,
          customerName: customer?.name,
          customerTaxId: customer?.taxId,
        });
      }
    } catch (err) {
      throw err instanceof Error
        ? err
        : new Error(
            orderMode
              ? "No fue posible liquidar la orden."
              : "No fue posible procesar la venta.",
          );
    } finally {
      setSubmitting(false);
    }
  }

  const receiptStatusLabel = success
    ? success.documentType === "NONE"
      ? "Pendiente de DTE"
      : success.contingency || success.mhStatus === "PENDING"
        ? "Pendiente"
        : formatMhStatus(success.mhStatus) ?? "Timbrado"
    : null;
  const receiptIssuedAt = success
    ? formatReceiptIssuedAt(success.issuedAt) ?? success.issuedAt
    : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={orderMode ? "Cobrar orden" : "Cobrar venta"}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2 sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <div className="flex max-h-[92dvh] min-w-0 w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <h2 className="text-base font-bold">
              {success
                ? success.contingency
                  ? "Venta en contingencia"
                  : orderMode
                    ? "Orden liquidada"
                    : "Venta procesada"
                : orderMode
                  ? "Cobrar orden"
                  : "Cobrar venta"}
            </h2>
            {success ? (
              <p className="text-xs text-muted-foreground">
                {typeof success.folio === "number" ? `Folio #${success.folio}` : "Comprobante emitido"}
                {success.displayId ? ` · ${success.displayId}` : ""}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground tabular-nums">
                {displayItemCount} ítem{displayItemCount === 1 ? "" : "s"}
                {orderMode && activeOrder?.display_id ? ` · ${activeOrder.display_id}` : ""}
                {` · Subtotal ${formatScaledMoney(displaySubtotal)} · ${taxLabel} ${formatScaledMoney(displayTax)}`}
                {orderMode && activeOrder?.customer_name ? (
                  <>
                    {" · "}
                    <span className="font-medium text-foreground">{activeOrder.customer_name}</span>
                  </>
                ) : null}
              </p>
            )}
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
          {prerequisites.warnings.length > 0 && !success && (
            <div className="space-y-2">
              {prerequisites.warnings.map((warning) => (
                <Alert key={warning.code} role="status" variant="warning">
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber-800 dark:text-amber-400"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <AlertTitle>
                      {warning.code === "SHIFT_CLOSED"
                        ? "Turno de caja cerrado"
                        : "Advertencia de cobro"}
                    </AlertTitle>
                    <AlertDescription>{warning.message}</AlertDescription>
                  </div>
                  {warning.code === "SHIFT_CLOSED" && onOpenShift && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="shrink-0 self-center border-amber-300 bg-card text-foreground hover:bg-amber-100/70 dark:border-amber-800 dark:hover:bg-amber-900/50"
                      onClick={onOpenShift}
                    >
                      Abrir caja
                    </Button>
                  )}
                </Alert>
              ))}
            </div>
          )}

          {success ? (
            showTicketView ? (
              <ThermalReceiptPrint
                width={receiptWidth}
                onWidthChange={setReceiptWidth}
                data={{
                  businessName:
                    fiscalProfile?.tradeName || fiscalProfile?.legalName || "MobiWare Retail",
                  issuerName: fiscalProfile?.legalName,
                  issuerTradeName: fiscalProfile?.tradeName,
                  issuerNit: fiscalProfile?.nit,
                  issuerNrc: fiscalProfile?.nrc,
                  issuerAddress: fiscalProfile?.address,
                  ambiente: success.ambiente ?? fiscalProfile?.ambiente,
                  selloRecibido: success.selloRecibido,
                  emissionPoint,
                  operatorName: operatorName || undefined,
                  documentType: success.documentType,
                  controlNumber: success.controlNumber,
                  generationCode: success.generationCode,
                  mhStatus: success.mhStatus,
                  customerName: success.customerName,
                  customerTaxId: success.customerTaxId,
                  paymentMethod: success.paymentLabel,
                  items: success.receiptItems,
                  subtotal: success.subtotal,
                  taxAmount: success.taxAmount ?? 0,
                  total: success.total,
                  totalPaid: success.totalPaid,
                  changeDue: success.changeDue,
                  issuedAt: success.issuedAt,
                }}
              />
            ) : (
              <>
                {success.contingency && (
                  <Alert variant="warning">
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0 text-amber-800 dark:text-amber-400"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <AlertTitle>Venta en contingencia</AlertTitle>
                      <AlertDescription>
                        PENDIENTE DE SINCRONIZACIÓN · se enviará al recuperar conexión
                      </AlertDescription>
                      {success.idempotencyKey && (
                        <p className="pt-0.5 font-mono text-[11px] break-all opacity-75">
                          Idempotency: {success.idempotencyKey}
                        </p>
                      )}
                    </div>
                  </Alert>
                )}

                <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 text-card-foreground">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex flex-col gap-0.5">
                      <h3 className="text-sm font-semibold">Comprobante</h3>
                      <p className="text-xs text-muted-foreground">
                        {success.documentType === "03"
                          ? "Crédito Fiscal"
                          : success.documentType === "NONE"
                            ? "Ticket interno · Sin DTE"
                            : "Consumidor Final"}
                      </p>
                    </div>
                    <span
                      data-testid="receipt-status"
                      className={
                        receiptStatusLabel === "Timbrado"
                          ? "rounded-full bg-foreground px-3 py-1 text-xs font-semibold text-background"
                          : "rounded-full bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground"
                      }
                    >
                      {receiptStatusLabel}
                    </span>
                  </div>

                  <div className="flex flex-col gap-1 rounded-xl bg-muted px-4 py-3">
                    <p className="text-xs text-muted-foreground">Total cobrado</p>
                    <p className="text-3xl font-semibold tabular-nums" data-testid="receipt-total">
                      {formatScaledMoney(success.totalPaid)}
                    </p>
                    {success.changeDue > 0 && (
                      <p className="text-xs text-muted-foreground">
                        Vuelto: <span className="font-semibold text-foreground">{formatScaledMoney(success.changeDue)}</span>
                      </p>
                    )}
                  </div>

                  <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                    {success.controlNumber && (
                      <div className="rounded-lg border border-border px-3 py-2">
                        <dt className="text-muted-foreground">Número de Control</dt>
                        <dd className="font-mono text-xs break-all">{success.controlNumber}</dd>
                      </div>
                    )}
                    {success.generationCode && (
                      <div className="rounded-lg border border-border px-3 py-2">
                        <dt className="text-muted-foreground">Código de Generación</dt>
                        <dd className="font-mono text-xs break-all">{success.generationCode}</dd>
                      </div>
                    )}
                    {success.customerName && (
                      <div className="rounded-lg border border-border px-3 py-2">
                        <dt className="text-muted-foreground">Cliente</dt>
                        <dd className="font-medium">{success.customerName}</dd>
                      </div>
                    )}
                    {receiptIssuedAt && (
                      <div className="rounded-lg border border-border px-3 py-2">
                        <dt className="text-muted-foreground">Emitido</dt>
                        <dd className="font-medium">{receiptIssuedAt}</dd>
                      </div>
                    )}
                  </dl>
                </div>
              </>
            )
          ) : (
            <>
              <PaymentForm
                totalScaled={payableTotal}
                showDocumentType
                showSkipDte={Boolean(fiscalProfile?.allowDeferredDte)}
                onSearchCustomers={searchCustomers}
                onConfirm={handleConfirm}
                onCancel={onClose}
              />
            </>
          )}
        </div>

        {success && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3">
            {showTicketView ? (
              <Button
                type="button"
                variant="outline"
                size="default"
                className="px-4 font-semibold"
                onClick={() => setShowTicketView(false)}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Volver al comprobante
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="default"
                className="px-4 font-semibold"
                onClick={() => setShowTicketView(true)}
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                Imprimir Ticket
              </Button>
            )}
            <Button
              type="button"
              size="default"
              className="px-4 font-semibold"
              onClick={onClose}
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              Listo / Cerrar
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
