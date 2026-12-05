/** ADR-001: all monetary values are integer minor units scaled by 10^-4. */
export const MONEY_SCALE = 10000;

export type DocumentType = "01" | "03";
export type PaymentMethod = "CASH" | "CREDIT_CARD" | "TRANSFER" | "DEBIT_CARD" | "CHECK" | "CREDIT";

export interface PaymentLine {
  method: PaymentMethod;
  amountScaled: number; // 10^-4
  reference?: string;
}

export interface CustomerOption {
  id: string | number;
  name: string;
  taxId?: string;
}

export interface PaymentSubmission {
  documentType: DocumentType;
  customer: CustomerOption | null;
  payments: PaymentLine[];
  tipScaled: number;
  totalScaled: number;
  totalPaidScaled: number;
  changeDueScaled: number;
}

export interface ReceiptSummary {
  status: "STAMPED" | "PENDING" | "CONTINGENCY";
  controlNumber?: string;
  generationCode?: string;
  totalPaidScaled: number;
  changeDueScaled: number;
  issuedAt: string;
}

export interface PaymentTotals {
  requiredAmount: number;
  totalPaid: number;
  cashPaid: number;
  nonCashPaid: number;
  changeDue: number;
  remaining: number;
}

export function computePaymentTotals(
  orderTotalScaled: number,
  tipScaled: number,
  payments: { method: PaymentMethod; amountScaled: number }[],
): PaymentTotals {
  const requiredAmount = orderTotalScaled + tipScaled;
  const totalPaid = payments.reduce((a, p) => a + p.amountScaled, 0);
  const cashPaid = payments
    .filter((p) => p.method === "CASH")
    .reduce((a, p) => a + p.amountScaled, 0);
  const nonCashPaid = totalPaid - cashPaid;
  const changeDue = Math.max(0, cashPaid - Math.max(0, requiredAmount - nonCashPaid));
  const remaining = Math.max(0, requiredAmount - totalPaid);
  return { requiredAmount, totalPaid, cashPaid, nonCashPaid, changeDue, remaining };
}

export function fromScaled(units: number): number {
  return units / MONEY_SCALE;
}

export function toScaled(amount: number): number {
  return Math.round(amount * MONEY_SCALE);
}

export function formatScaledMoney(units: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(fromScaled(units));
}

export function parseMoneyInput(value: string): number | null {
  const normalized = value.trim().replace(",", ".");
  if (normalized === "") return null;
  if (!/^\d+(\.\d{0,4})?$/.test(normalized)) return null;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return toScaled(parsed);
}
