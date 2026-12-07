import { useEffect, useState } from "react";
import { CheckCircle2, X } from "lucide-react";
import { Button } from "@retail/common";
import { PaymentForm, PaymentReceipt } from "@wearemobi/pay/ui";
import type {
  CustomerOption,
  PaymentMethod,
  PaymentSubmission,
  ReceiptSummary,
} from "@wearemobi/pay";
import {
  WAREHOUSE_ID,
  fetchCustomers,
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
import ThermalReceiptPrint, { type ThermalPaperWidth } from "./ThermalReceiptPrint";

type DocumentType = "01" | "03";

const METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: "Efectivo",
  CARD: "Tarjeta",
  TRANSFER: "Transferencia",
};

const POS_PAYMENT_METHODS: Record<PaymentMethod, string> = {
  CASH: "01",
  CARD: "02",
  TRANSFER: "03",
};

interface CheckoutSuccess {
  orderId?: string;
  displayId?: string;
  folio?: number;
  controlNumber?: string;
  generationCode?: string;
  mhStatus?: string;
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
  const [receiptWidth, setReceiptWidth] = useState<ThermalPaperWidth>("80mm");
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
        documentType,
        paymentLabel,
        receiptItems: params.receiptItems,
        createdAt: new Date().toISOString(),
        status: "PENDING",
      });
      setSuccess({
        ...(params.kind === "ORDER_CHECKOUT"
          ? { orderId: params.orderId, displayId: params.displayId ?? undefined }
          : {}),
        totalPaid: totalPaidFallback,
        changeDue: changeOnSuccess,
        receiptItems: params.receiptItems,
        taxAmount: params.taxAmount,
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
          setSuccess({
            orderId: response.order_id ?? activeOrder.id,
            displayId: response.display_id ?? activeOrder.display_id,
            folio: response.folio_number,
            generationCode: response.fiscal_document?.generation_code,
            mhStatus: response.fiscal_document?.mh_status,
            totalPaid: response.total_paid ? toScaled(Number(response.total_paid)) : totalPaidFallback,
            changeDue: response.change_amount ? toScaled(Number(response.change_amount)) : changeOnSuccess,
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
        setSuccess({
          orderId: response.order_id,
          folio: response.folio_number,
          controlNumber: response.control_number,
          generationCode: typeof raw.generation_code === "string" ? raw.generation_code : undefined,
          mhStatus: typeof raw.mh_status === "string" ? raw.mh_status : undefined,
          totalPaid: response.total_paid ?? totalPaidFallback,
          changeDue: changeOnSuccess,
          receiptItems,
          taxAmount: taxTotal,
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

  const receiptSummary: ReceiptSummary | null = success
    ? {
        status:
          success.contingency || success.mhStatus === "PENDING"
            ? "pending"
            : "stamped",
        documentType: success.documentType,
        totalScaled: success.totalPaid,
        controlNumber: success.controlNumber,
        changeDueScaled: success.changeDue > 0 ? success.changeDue : undefined,
        customerName: success.customerName,
        issuedAt: success.issuedAt,
      }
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
              {orderMode ? "Cobrar orden" : "Cobrar venta"}
            </h2>
            <p className="text-xs text-muted-foreground">
              {displayItemCount} ítem{displayItemCount === 1 ? "" : "s"}
              {orderMode && activeOrder?.display_id ? ` · ${activeOrder.display_id}` : ""}
            </p>
            <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
              <div className="flex items-center justify-between gap-4">
                <span>Subtotal</span>
                <span>{formatScaledMoney(displaySubtotal)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span>{taxLabel}</span>
                <span>{formatScaledMoney(displayTax)}</span>
              </div>
              <div className="flex items-center justify-between gap-4 font-semibold text-foreground">
                <span>Total</span>
                <span>{formatScaledMoney(payableTotal)}</span>
              </div>
            </div>
            {orderMode && activeOrder?.customer_name && (
              <p className="text-[11px] text-muted-foreground">
                {activeOrder.customer_name}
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
            <div
              role="status"
              className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
            >
              <ul className="space-y-1">
                {prerequisites.warnings.map((warning) => (
                  <li key={warning.code} className="flex flex-wrap items-center gap-2">
                    <span>{warning.message}</span>
                    {warning.code === "SHIFT_CLOSED" && onOpenShift && (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        className="h-6 px-2 text-[11px]"
                        onClick={onOpenShift}
                      >
                        Abrir caja
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {success && receiptSummary ? (
            <>
              <div className="flex items-center gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                <div className="flex flex-col gap-0.5">
                  <p className="text-sm font-bold">
                    {success.contingency
                      ? "Venta en contingencia"
                      : orderMode
                        ? "Orden liquidada"
                        : "Venta procesada"}
                  </p>
                  <p className="text-xs">
                    {success.contingency
                      ? "PENDIENTE DE SINCRONIZACIÓN · se enviará al recuperar conexión"
                      : `Total cobrado: ${formatScaledMoney(success.totalPaid)}${success.changeDue > 0 ? ` · Cambio: ${formatScaledMoney(success.changeDue)}` : ""}`}
                  </p>
                  {success.contingency && (
                    <p className="text-xs">
                      Total: {formatScaledMoney(success.totalPaid)}
                      {success.changeDue > 0 ? ` · Cambio: ${formatScaledMoney(success.changeDue)}` : ""}
                    </p>
                  )}
                  {success.idempotencyKey && (
                    <p className="text-[11px] font-mono break-all">
                      Idempotency: {success.idempotencyKey}
                    </p>
                  )}
                  {typeof success.folio === "number" && (
                    <p className="text-xs">Folio: #{success.folio}</p>
                  )}
                  {success.generationCode && (
                    <p className="text-xs break-all">Generación: {success.generationCode}</p>
                  )}
                  {success.controlNumber && (
                    <p className="text-xs break-all">Control: {success.controlNumber}</p>
                  )}
                </div>
              </div>

              <PaymentReceipt summary={receiptSummary} onClose={onClose} />

              <ThermalReceiptPrint
                width={receiptWidth}
                onWidthChange={setReceiptWidth}
                data={{
                  businessName: "MobiWare Retail",
                  tenantId: resolveTenantId(),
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
                  subtotal: success.receiptItems.reduce((a, i) => a + i.lineTotal, 0),
                  taxAmount: success.taxAmount ?? 0,
                  total:
                    success.receiptItems.reduce((a, i) => a + i.lineTotal, 0) +
                    (success.taxAmount ?? 0),
                  totalPaid: success.totalPaid,
                  changeDue: success.changeDue,
                  issuedAt: success.issuedAt,
                }}
              />
            </>
          ) : (
            <>
              <PaymentForm
                totalScaled={payableTotal}
                showDocumentType
                onSearchCustomers={searchCustomers}
                onConfirm={handleConfirm}
                onCancel={onClose}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
