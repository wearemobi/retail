import { useMemo } from "react";

export type CheckoutBlockerCode =
  | "EMPTY_CART"
  | "CCF_CUSTOMER_REQUIRED"
  | "CREDIT_CUSTOMER_REQUIRED"
  | "FISCAL_NOT_READY";

export type CheckoutWarningCode = "SHIFT_CLOSED" | "INSUFFICIENT_STOCK";

export interface CheckoutPrerequisite {
  code: CheckoutBlockerCode | CheckoutWarningCode;
  message: string;
}

export interface CheckoutPrerequisitesInput {
  itemCount: number;
  isOnline?: boolean;
  /** True when there is an OPEN cash shift; false when explicitly closed/missing. */
  currentShiftOpen?: boolean;
  documentType?: "01" | "03";
  customerTaxId?: string | null;
  hasCustomer?: boolean;
  paymentIsCredit?: boolean;
  insufficientStockSkus?: string[];
  fiscalReady?: boolean;
  /** When false/undefined, fiscal readiness is unknown and must not block checkout. */
  fiscalReadinessKnown?: boolean;
}

export interface CheckoutPrerequisitesResult {
  blockers: CheckoutPrerequisite[];
  warnings: CheckoutPrerequisite[];
  canCheckout: boolean;
}

function hasTaxId(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

export function evaluateCheckoutPrerequisites(
  input: CheckoutPrerequisitesInput,
): CheckoutPrerequisitesResult {
  const blockers: CheckoutPrerequisite[] = [];
  const warnings: CheckoutPrerequisite[] = [];

  if (input.itemCount <= 0) {
    blockers.push({
      code: "EMPTY_CART",
      message: "Agrega al menos un producto antes de cobrar.",
    });
  }

  if (input.documentType === "03") {
    const hasCustomer = input.hasCustomer === true || hasTaxId(input.customerTaxId);
    const customerHasTaxId = hasTaxId(input.customerTaxId);
    if (!hasCustomer || !customerHasTaxId) {
      blockers.push({
        code: "CCF_CUSTOMER_REQUIRED",
        message: "El Crédito Fiscal (03) requiere un cliente con NIT/NRC.",
      });
    }
  }

  if (input.paymentIsCredit === true && input.hasCustomer !== true) {
    blockers.push({
      code: "CREDIT_CUSTOMER_REQUIRED",
      message: "Una venta a crédito requiere seleccionar un cliente.",
    });
  }

  // Fiscal readiness blocks only when explicitly known as not ready and we are not offline/contingency.
  const fiscalKnown = input.fiscalReadinessKnown === true;
  const fiscalBlocks = fiscalKnown && input.fiscalReady === false && input.isOnline !== false;
  if (fiscalBlocks) {
    blockers.push({
      code: "FISCAL_NOT_READY",
      message: "La configuración fiscal no está lista para emitir DTE en este momento.",
    });
  }

  if (input.currentShiftOpen === false) {
    warnings.push({
      code: "SHIFT_CLOSED",
      message: "No hay un turno de caja abierto. Puedes abrir caja antes de cobrar.",
    });
  }

  const insufficient = (input.insufficientStockSkus ?? []).filter((sku) => sku.trim().length > 0);
  if (insufficient.length > 0) {
    warnings.push({
      code: "INSUFFICIENT_STOCK",
      message: `Stock insuficiente para: ${insufficient.join(", ")}. La venta no se bloquea en mostrador.`,
    });
  }

  return { blockers, warnings, canCheckout: blockers.length === 0 };
}

export function useCheckoutPrerequisites(
  input: CheckoutPrerequisitesInput,
): CheckoutPrerequisitesResult {
  return useMemo(
    () => evaluateCheckoutPrerequisites(input),
    [
      input.itemCount,
      input.isOnline,
      input.currentShiftOpen,
      input.documentType,
      input.customerTaxId,
      input.hasCustomer,
      input.paymentIsCredit,
      input.fiscalReady,
      input.fiscalReadinessKnown,
      (input.insufficientStockSkus ?? []).join("|"),
    ],
  );
}
