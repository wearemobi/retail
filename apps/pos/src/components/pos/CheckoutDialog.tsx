import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@retail/common";
import { PaymentForm, PaymentReceipt } from "@wearemobi/pay/ui";
import type { CustomerOption, PaymentSubmission, ReceiptSummary } from "@wearemobi/pay";
import { fromScaled } from "@wearemobi/pay";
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
  type Order,
  type OrderCheckoutRequest,
  type OrderItem,
} from "../../lib/api";
import { enqueueOfflineSale } from "../../lib/offlineStore";
import { cartLineTotal, cartTaxTotal } from "../../store/cart.store";
import { formatScaledMoney, toScaled } from "../../lib/quantity";
import type { CartItem } from "../../store/cart.store";
import { storedBusinessId, useAuthStore } from "../../store/auth";
import ThermalReceiptPrint, { type ThermalPaperWidth } from "./ThermalReceiptPrint";

interface CheckoutSuccess {
  summary: ReceiptSummary;
  orderId?: string;
  displayId?: string;
  folio?: number;
  controlNumber?: string;
  generationCode?: string;
  mhStatus?: string;
  receiptItems: { description: string; quantity: number; unitPrice: number; lineTotal: number }[];
  taxAmount?: number;
  documentType: "01" | "03";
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
  activeOrder?: Order | null;
  orderItems?: OrderItem[];
  onClose: () => void;
  onCompleted: () => void;
}

function paymentLabel(methods: PaymentSubmission["payments"]): string {
  const labels: Record<string, string> = {
    CASH: "Efectivo",
    CREDIT_CARD: "Tarjeta",
    TRANSFER: "Transferencia",
    DEBIT_CARD: "Débito",
    CHECK: "Cheque",
    CREDIT: "Crédito",
  };
  const uniq = Array.from(new Set(methods.map((p) => labels[p.method] ?? p.method)));
  return uniq.join(" + ");
}

function legacyPaymentMethod(method: PaymentSubmission["payments"][number]["method"]): "01" | "02" | "03" | "04" | "05" {
  if (method === "CREDIT_CARD" || method === "DEBIT_CARD") return "02";
  if (method === "TRANSFER") return "03";
  if (method === "CHECK") return "04";
  if (method === "CREDIT") return "05";
  return "01";
}

function orderPaymentMethod(method: PaymentSubmission["payments"][number]["method"]): "CASH" | "CREDIT_CARD" | "TRANSFER" {
  if (method === "CREDIT_CARD" || method === "DEBIT_CARD") return "CREDIT_CARD";
  if (method === "TRANSFER") return "TRANSFER";
  return "CASH";
}

async function searchCustomers(term: string): Promise<CustomerOption[]> {
  // fetchCustomers already falls back to offline cache (offlineStore.ts)
  const results = await fetchCustomers(term);
  return results.map((c) => ({
    id: c.id as string | number,
    name: c.legal_name || c.commercial_name || "Cliente",
    taxId: c.tax_id ?? undefined,
  }));
}

function normalizeCustomerId(id: string | number | undefined): number | null {
  if (typeof id === "number" && Number.isFinite(id)) return id;
  if (typeof id === "string" && id.trim() !== "") {
    const n = Number(id);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export default function CheckoutDialog({
  open,
  items,
  total,
  activeOrder = null,
  orderItems = [],
  onClose,
  onCompleted,
}: CheckoutDialogProps) {
  const orderMode = activeOrder !== null;
  const activeTotal = orderMode ? (activeOrder.total_amount ?? 0) : total;
  const displayItemCount = orderMode ? orderItems.length : items.length;
  const [success, setSuccess] = useState<CheckoutSuccess | null>(null);
  const [receiptWidth, setReceiptWidth] = useState<ThermalPaperWidth>("80mm");
  const operatorName = useAuthStore((s) => s.operatorName);
  const tenantId = resolveTenantId();
  const emissionPoint = getCurrentEmissionPoint();
  const businessId = storedBusinessId(tenantId) || undefined;
  const openOrderId = activeOrder?.id;

  useEffect(() => {
    if (!open) return;
    setSuccess(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, openOrderId]);

  if (!open) return null;

  async function handleConfirm(submission: PaymentSubmission) {
    const idempotencyKey = newOrderIdempotencyKey();
    const tenantId = resolveTenantId();
    const pLabel = paymentLabel(submission.payments);
    const issuedAt = new Date().toISOString();
    const customerName = submission.customer?.name;
    const customerTaxId = submission.customer?.taxId;
    const totalPaidScaled = submission.totalPaidScaled;
    const changeDueScaled = submission.changeDueScaled;

    const confirmContingency = (params: {
      kind: "ORDER_CHECKOUT" | "POS_CHECKOUT";
      orderId?: string;
      displayId?: string | null;
      payload: CheckoutRequest | OrderCheckoutRequest;
      total: number;
      receiptItems: CheckoutSuccess["receiptItems"];
      taxAmount?: number;
    }) => {
      enqueueOfflineSale(tenantId, {
        idempotencyKey,
        tenantId,
        kind: params.kind,
        orderId: params.orderId,
        payload: params.payload,
        total: params.total,
        customerName,
        customerTaxId,
        documentType: submission.documentType,
        paymentLabel: pLabel,
        receiptItems: params.receiptItems,
        createdAt: issuedAt,
        status: "PENDING",
      });
      setSuccess({
        summary: {
          status: "CONTINGENCY",
          totalPaidScaled,
          changeDueScaled,
          issuedAt,
        },
        ...(params.kind === "ORDER_CHECKOUT"
          ? { orderId: params.orderId, displayId: params.displayId ?? undefined }
          : {}),
        receiptItems: params.receiptItems,
        taxAmount: params.taxAmount,
        documentType: submission.documentType,
        customerName,
        customerTaxId,
        paymentLabel: pLabel,
        issuedAt,
        contingency: true,
        idempotencyKey,
      });
      onCompleted();
    };

    if (orderMode && activeOrder?.id) {
      const first = submission.payments[0];
      const payload: OrderCheckoutRequest = {
        document_type: submission.documentType,
        emission_point: emissionPoint,
        payments: [
          {
            payment_method: orderPaymentMethod(first?.method ?? "CASH"),
            amount: fromScaled(first?.amountScaled ?? activeTotal),
          },
        ],
      };
      if (submission.customer && String(submission.customer.id).trim()) {
        payload.customer = {
          customer_id: String(submission.customer.id),
          name: submission.customer.name,
          tax_id: submission.customer.taxId ?? "",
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
          summary: {
            status: (response.fiscal_document?.mh_status === "STAMPED" ? "STAMPED" : "PENDING"),
            controlNumber: response.fiscal_document?.control_number,
            generationCode: response.fiscal_document?.generation_code,
            totalPaidScaled: response.total_paid ? toScaled(Number(response.total_paid)) : activeTotal,
            changeDueScaled: response.change_amount ? toScaled(Number(response.change_amount)) : changeDueScaled,
            issuedAt,
          },
          orderId: response.order_id ?? activeOrder.id,
          displayId: response.display_id ?? activeOrder.display_id,
          folio: response.folio_number,
          generationCode: response.fiscal_document?.generation_code,
          controlNumber: response.fiscal_document?.control_number,
          mhStatus: response.fiscal_document?.mh_status,
          receiptItems,
          documentType: submission.documentType,
          customerName,
          customerTaxId,
          paymentLabel: pLabel,
          issuedAt,
        });
        onCompleted();
        return;
      } catch (err) {
        if (!isApiNetworkError(err)) throw err;
        confirmContingency({
          kind: "ORDER_CHECKOUT",
          orderId: activeOrder.id,
          displayId: activeOrder.display_id,
          payload,
          total: activeTotal,
          receiptItems,
        });
        return;
      }
    }

    const first = submission.payments[0];
    const body: CheckoutRequest = {
      ...(businessId ? { business_id: businessId } : { warehouse_id: WAREHOUSE_ID }),
      emission_point: emissionPoint,
      payment_method: legacyPaymentMethod(first?.method ?? "CASH"),
      document_type: submission.documentType,
      currency: "USD",
      items: items.map((item) => ({
        sku: item.sku,
        description: item.name,
        quantity: item.quantity,
        unit_price: item.unitPrice,
        discount_amount: 0,
      })),
    };
    const numericCustomerId = normalizeCustomerId(submission.customer?.id);
    if (numericCustomerId !== null) {
      body.customer_id = String(numericCustomerId);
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
      const generationCode = typeof raw.generation_code === "string" ? raw.generation_code : undefined;
      const mhStatus = typeof raw.mh_status === "string" ? raw.mh_status : undefined;
      setSuccess({
        summary: {
          status: mhStatus === "STAMPED" ? "STAMPED" : "PENDING",
          controlNumber: response.control_number,
          generationCode,
          totalPaidScaled: response.total_paid ?? activeTotal,
          changeDueScaled: changeDueScaled,
          issuedAt,
        },
        orderId: response.order_id,
        folio: response.folio_number,
        controlNumber: response.control_number,
        generationCode,
        mhStatus,
        receiptItems,
        taxAmount: cartTaxTotal(items),
        documentType: submission.documentType,
        customerName,
        customerTaxId,
        paymentLabel: pLabel,
        issuedAt,
      });
      onCompleted();
    } catch (err) {
      if (!isApiNetworkError(err)) throw err;
      confirmContingency({
        kind: "POS_CHECKOUT",
        payload: body,
        total,
        receiptItems,
        taxAmount: cartTaxTotal(items),
      });
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={orderMode ? "Cobrar orden" : "Cobrar venta"}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="min-w-0 flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <h2 className="text-base font-bold">{orderMode ? "Cobrar orden" : "Cobrar venta"}</h2>
            <p className="text-xs text-muted-foreground">
              {displayItemCount} ítem{displayItemCount === 1 ? "" : "s"} · Total{" "}
              <span className="font-semibold text-foreground">{formatScaledMoney(activeTotal)}</span>
              {orderMode && activeOrder?.display_id ? ` · ${activeOrder.display_id}` : ""}
            </p>
            {orderMode && activeOrder?.customer_name && (
              <p className="text-[11px] text-muted-foreground">{activeOrder.customer_name}</p>
            )}
          </div>
          <Button variant="ghost" size="xs" onClick={onClose} aria-label="Cerrar" className="h-8 w-8 px-0">
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        {success ? (
          <div className="min-w-0 flex min-h-0 flex-1 flex-col">
            <PaymentReceipt
              summary={success.summary}
              title={success.contingency ? "Venta en contingencia" : orderMode ? "Orden liquidada" : "Venta procesada"}
              onClose={onClose}
              closeLabel="Nueva venta"
            >
              {success.contingency && success.idempotencyKey && (
                <p className="text-[11px] font-mono break-all text-muted-foreground">Idempotency: {success.idempotencyKey}</p>
              )}
              {typeof success.folio === "number" && <p className="text-xs text-muted-foreground">Folio: #{success.folio}</p>}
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
                  total: success.receiptItems.reduce((a, i) => a + i.lineTotal, 0) + (success.taxAmount ?? 0),
                  totalPaid: success.summary.totalPaidScaled,
                  changeDue: success.summary.changeDueScaled,
                  issuedAt: success.issuedAt,
                }}
              />
            </PaymentReceipt>
          </div>
        ) : (
          <PaymentForm
            totalScaled={activeTotal}
            showDocumentType
            showTip={false}
            showMixedPayments={false}
            showExtraMethods={false}
            allowedMethods={["CASH", "CREDIT_CARD", "TRANSFER"]}
            defaultDocumentType="01"
            defaultCustomer={activeOrder?.customer_id ? {
              id: activeOrder.customer_id,
              name: activeOrder.customer_name ?? "",
              taxId: activeOrder.customer_tax_id,
            } : null}
            onSearchCustomers={searchCustomers}
            onConfirm={handleConfirm}
            onCancel={onClose}
            confirmLabel={`Cobrar ${formatScaledMoney(activeTotal)}`}
          />
        )}
      </div>
    </div>
  );
}
