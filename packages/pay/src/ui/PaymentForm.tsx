import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  computePaymentTotals,
  formatScaledMoney,
  fromScaled,
  parseMoneyInput,
  type CustomerOption,
  type DocumentType,
  type PaymentLine,
  type PaymentMethod,
  type PaymentSubmission,
} from "../index";

export interface PaymentFormLabels {
  documentType?: string;
  consumidorFinal?: string;
  ccf?: string;
  customer?: string;
  customerOptional?: string;
  customerRequired?: string;
  searchCustomer?: string;
  paymentMethod?: string;
  cash?: string;
  card?: string;
  transfer?: string;
  debit?: string;
  check?: string;
  credit?: string;
  amountReceived?: string;
  exact?: string;
  change?: string;
  tip?: string;
  mixedPayments?: string;
  addPayment?: string;
  reference?: string;
  cancel?: string;
  confirm?: string;
  processing?: string;
  cashInsufficient?: string;
  ccfNeedsCustomer?: string;
}

const DEFAULT_LABELS: Required<PaymentFormLabels> = {
  documentType: "Tipo de documento",
  consumidorFinal: "01 · Consumidor Final",
  ccf: "03 · CCF",
  customer: "Cliente",
  customerOptional: "Cliente (opcional)",
  customerRequired: "Datos del receptor",
  searchCustomer: "Buscar cliente",
  paymentMethod: "Condición de pago",
  cash: "Efectivo",
  card: "Tarjeta",
  transfer: "Transferencia",
  debit: "Débito",
  check: "Cheque",
  credit: "Crédito",
  amountReceived: "Monto recibido",
  exact: "Exacto",
  change: "Cambio",
  tip: "Propina",
  mixedPayments: "Pago mixto",
  addPayment: "Agregar pago",
  reference: "Referencia",
  cancel: "Cancelar",
  confirm: "Confirmar y Emitir",
  processing: "Procesando…",
  cashInsufficient: "El efectivo recibido debe cubrir el total.",
  ccfNeedsCustomer: "Selecciona un cliente con NIT registrado para emitir el CCF.",
};

interface MethodDef {
  value: PaymentMethod;
  code: string;
  labelKey: keyof PaymentFormLabels;
}

const BASE_METHODS: MethodDef[] = [
  { value: "CASH", code: "01", labelKey: "cash" },
  { value: "CREDIT_CARD", code: "02", labelKey: "card" },
  { value: "TRANSFER", code: "03", labelKey: "transfer" },
];

const EXTRA_METHODS: MethodDef[] = [
  { value: "DEBIT_CARD", code: "04", labelKey: "debit" },
  { value: "CHECK", code: "05", labelKey: "check" },
  { value: "CREDIT", code: "06", labelKey: "credit" },
];

export interface PaymentFormProps {
  totalScaled: number;
  showDocumentType?: boolean;
  showTip?: boolean;
  showMixedPayments?: boolean;
  showExtraMethods?: boolean;
  allowedMethods?: PaymentMethod[];
  defaultDocumentType?: DocumentType;
  defaultCustomer?: CustomerOption | null;
  onSearchCustomers?: (term: string) => Promise<CustomerOption[]>;
  onConfirm: (submission: PaymentSubmission) => Promise<void>;
  onCancel?: () => void;
  labels?: PaymentFormLabels;
  confirmLabel?: string;
  disabled?: boolean;
  header?: ReactNode;
}

interface Row {
  id: string;
  method: PaymentMethod;
  amountInput: string;
  reference: string;
}

function mkRow(method: PaymentMethod = "CASH", amountInput = "", reference = ""): Row {
  return { id: `p-${Date.now()}-${Math.random().toString(16).slice(2)}`, method, amountInput, reference };
}

export function PaymentForm({
  totalScaled,
  showDocumentType = true,
  showTip = false,
  showMixedPayments = false,
  showExtraMethods = false,
  allowedMethods,
  defaultDocumentType = "01",
  defaultCustomer = null,
  onSearchCustomers,
  onConfirm,
  onCancel,
  labels: labelOverrides,
  confirmLabel,
  disabled = false,
  header,
}: PaymentFormProps) {
  const l = { ...DEFAULT_LABELS, ...labelOverrides };
  const [documentType, setDocumentType] = useState<DocumentType>(defaultDocumentType);
  const [customer, setCustomer] = useState<CustomerOption | null>(defaultCustomer);
  const [customerTerm, setCustomerTerm] = useState("");
  const [customerResults, setCustomerResults] = useState<CustomerOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>("CASH");
  const [amountTendered, setAmountTendered] = useState(fromScaled(totalScaled).toFixed(2));
  const [tipInput, setTipInput] = useState("");
  const [tipPercent, setTipPercent] = useState<number | null>(0);
  const [mixed, setMixed] = useState(false);
  const [rows, setRows] = useState<Row[]>([mkRow("CASH", fromScaled(totalScaled).toFixed(2))]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setAmountTendered(fromScaled(totalScaled).toFixed(2));
    setRows([mkRow("CASH", fromScaled(totalScaled).toFixed(2))]);
  }, [totalScaled]);

  useEffect(() => {
    if (!onSearchCustomers || !showDocumentType) return;
    const term = customerTerm.trim();
    if (term.length < 2) { setCustomerResults([]); return; }
    let cancelled = false;
    setSearching(true);
    const t = window.setTimeout(() => {
      onSearchCustomers(term)
        .then((r) => { if (!cancelled) setCustomerResults(r); })
        .catch(() => { if (!cancelled) setCustomerResults([]); })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, 250);
    return () => { cancelled = true; window.clearTimeout(t); setSearching(false); };
  }, [customerTerm, onSearchCustomers, showDocumentType]);

  const methodDefs = useMemo(() => {
    const defs = [...BASE_METHODS, ...(showExtraMethods ? EXTRA_METHODS : [])];
    if (!allowedMethods || allowedMethods.length === 0) return defs;
    return defs.filter((d) => allowedMethods.includes(d.value));
  }, [showExtraMethods, allowedMethods]);

  const tipScaled = useMemo(() => {
    if (!showTip) return 0;
    if (tipPercent !== null) return Math.round((totalScaled * tipPercent) / 100);
    return parseMoneyInput(tipInput) ?? 0;
  }, [showTip, tipPercent, tipInput, totalScaled]);

  const activePayments: PaymentLine[] = useMemo(() => {
    if (showMixedPayments && mixed) {
      return rows.map((r) => ({
        method: r.method,
        amountScaled: parseMoneyInput(r.amountInput) ?? 0,
        ...(r.reference.trim() ? { reference: r.reference.trim() } : {}),
      }));
    }
    if (selectedMethod === "CASH") {
      return [{ method: "CASH", amountScaled: parseMoneyInput(amountTendered) ?? 0 }];
    }
    return [{ method: selectedMethod, amountScaled: totalScaled + tipScaled }];
  }, [showMixedPayments, mixed, rows, selectedMethod, amountTendered, totalScaled, tipScaled]);

  const totals = useMemo(
    () => computePaymentTotals(totalScaled, tipScaled, activePayments.map((p) => ({ method: p.method, amountScaled: p.amountScaled }))),
    [totalScaled, tipScaled, activePayments],
  );

  const customerValid = documentType === "01" || (!!customer && !!(customer.taxId ?? "").trim());
  const hasCash = activePayments.some((p) => p.method === "CASH");
  const cashValid = !hasCash || totals.changeDue >= 0 && totals.totalPaid >= (totalScaled + tipScaled - (totals.nonCashPaid));
  const canSubmit =
    !disabled &&
    !submitting &&
    totalScaled > 0 &&
    customerValid &&
    totals.remaining === 0 &&
    cashValid &&
    activePayments.every((p) => p.amountScaled > 0);

  async function handleSubmit() {
    if (!canSubmit) return;
    setSubmitting(true);
    setError("");
    try {
      await onConfirm({
        documentType,
        customer: documentType === "03" ? customer : customer,
        payments: activePayments,
        tipScaled,
        totalScaled,
        totalPaidScaled: totals.totalPaid,
        changeDueScaled: totals.changeDue,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "No fue posible procesar el pago.");
    } finally {
      setSubmitting(false);
    }
  }

  const showCashInput = !mixed && selectedMethod === "CASH";
  const cashAmountScaled = showCashInput ? (parseMoneyInput(amountTendered) ?? 0) : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {header}
        {error && (
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/15 px-3 py-2 text-xs text-destructive">
            {error}
          </div>
        )}

        {showDocumentType && (
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-muted-foreground">{l.documentType}</span>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setDocumentType("01")}
                className={`rounded-lg border px-3 py-2.5 text-xs font-semibold ${documentType === "01" ? "border-primary bg-primary/10 text-primary" : "border-border bg-background text-foreground"}`}>
                {l.consumidorFinal}
              </button>
              <button type="button" onClick={() => setDocumentType("03")}
                className={`rounded-lg border px-3 py-2.5 text-xs font-semibold ${documentType === "03" ? "border-primary bg-primary/10 text-primary" : "border-border bg-background text-foreground"}`}>
                {l.ccf}
              </button>
            </div>

            <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
              <span className="text-xs font-semibold">{documentType === "03" ? l.customerRequired : l.customerOptional}</span>
              <input
                value={customerTerm}
                onChange={(e) => setCustomerTerm(e.target.value)}
                placeholder={l.searchCustomer}
                aria-label={l.searchCustomer}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
              />
              {searching && <p className="text-[11px] text-muted-foreground">Buscando…</p>}
              {customer && (
                <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{customer.name}</p>
                    {customer.taxId && <p className="truncate text-[11px] text-muted-foreground">{customer.taxId}</p>}
                  </div>
                  <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => { setCustomer(null); setCustomerTerm(""); }} aria-label="Quitar cliente">✕</button>
                </div>
              )}
              {customerResults.length > 0 && !customer && (
                <ul className="max-h-40 divide-y divide-border overflow-y-auto rounded-lg border border-border bg-background">
                  {customerResults.map((c) => (
                    <li key={String(c.id)}>
                      <button type="button" className="flex w-full flex-col gap-0.5 px-2.5 py-1.5 text-left hover:bg-muted" onClick={() => { setCustomer(c); setCustomerResults([]); setCustomerTerm(c.name); }}>
                        <span className="truncate text-xs font-medium">{c.name}</span>
                        {c.taxId && <span className="truncate text-[11px] text-muted-foreground">{c.taxId}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {documentType === "03" && !customerValid && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400">{l.ccfNeedsCustomer}</p>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">{l.paymentMethod}</span>
            {showMixedPayments && (
              <button type="button" className="text-[11px] text-primary underline-offset-2 hover:underline" onClick={() => setMixed((v) => !v)}>
                {l.mixedPayments}
              </button>
            )}
          </div>

          {!mixed && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {methodDefs.map((m) => (
                <button key={m.value} type="button"
                  onClick={() => { setSelectedMethod(m.value); if (m.value !== "CASH") setAmountTendered(""); }}
                  className={`h-9 rounded-lg border px-2 text-xs font-medium ${selectedMethod === m.value ? "border-primary bg-primary/10 text-primary" : "border-border bg-background text-foreground"}`}>
                  {m.code} · {l[m.labelKey]}
                </button>
              ))}
            </div>
          )}

          {mixed && showMixedPayments && (
            <div className="space-y-2">
              {rows.map((row) => (
                <div key={row.id} className="grid grid-cols-12 gap-2">
                  <select value={row.method} onChange={(e) => setRows((rs) => rs.map((r) => r.id === row.id ? { ...r, method: e.target.value as PaymentMethod } : r))}
                    className="col-span-4 h-9 rounded-md border border-input bg-background px-2 text-xs">
                    {methodDefs.map((m) => <option key={m.value} value={m.value}>{l[m.labelKey]}</option>)}
                  </select>
                  <input inputMode="decimal" value={row.amountInput} onChange={(e) => setRows((rs) => rs.map((r) => r.id === row.id ? { ...r, amountInput: e.target.value } : r))}
                    placeholder="0.00" className="col-span-3 h-9 rounded-md border border-input bg-background px-2 text-xs" />
                  <input value={row.reference} onChange={(e) => setRows((rs) => rs.map((r) => r.id === row.id ? { ...r, reference: e.target.value } : r))}
                    placeholder={l.reference} className="col-span-4 h-9 rounded-md border border-input bg-background px-2 text-xs" />
                  <button type="button" className="col-span-1 text-muted-foreground hover:text-destructive" onClick={() => setRows((rs) => rs.length > 1 ? rs.filter((r) => r.id !== row.id) : rs)} aria-label="Quitar">✕</button>
                </div>
              ))}
              <button type="button" className="text-xs text-primary underline-offset-2 hover:underline" onClick={() => setRows((rs) => [...rs, mkRow("CASH", fromScaled(totals.remaining).toFixed(2))])}>
                + {l.addPayment}
              </button>
            </div>
          )}
        </div>

        {showTip && (
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-muted-foreground">{l.tip}</span>
            <div className="flex flex-wrap gap-2">
              {[0, 10].map((pct) => (
                <button key={pct} type="button" onClick={() => { setTipPercent(pct); setTipInput(""); }}
                  className={`h-8 rounded-md border px-3 text-xs ${tipPercent === pct ? "border-primary bg-primary/10 text-primary" : "border-border bg-background"}`}>
                  {pct}%
                </button>
              ))}
              <input inputMode="decimal" value={tipInput} onChange={(e) => { setTipPercent(null); setTipInput(e.target.value); }} placeholder="Otro"
                className="h-8 w-24 rounded-md border border-input bg-background px-2 text-xs" />
            </div>
          </div>
        )}

        {showCashInput && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">{l.amountReceived}</span>
              <button type="button" className="text-[11px] text-primary underline-offset-2 hover:underline" onClick={() => setAmountTendered(fromScaled(totalScaled + tipScaled).toFixed(2))}>
                {l.exact}
              </button>
            </div>
            <input inputMode="decimal" value={amountTendered} onChange={(e) => setAmountTendered(e.target.value)} placeholder="0.00"
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" />
            <div className="flex flex-wrap gap-2">
              {["5", "10", "20", "50"].map((b) => (
                <button key={b} type="button" className="h-7 rounded-md border border-border bg-background px-2 text-xs" onClick={() => setAmountTendered(Number(b).toFixed(2))}>${b}</button>
              ))}
            </div>
            {cashAmountScaled >= totalScaled + tipScaled ? (
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-muted-foreground">{l.change}</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">{formatScaledMoney(Math.max(0, cashAmountScaled - (totalScaled + tipScaled)))}</span>
              </div>
            ) : (
              <p className="text-[11px] text-amber-600 dark:text-amber-400">{l.cashInsufficient}</p>
            )}
          </div>
        )}

        {mixed && (
          <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs">
            <div className="flex justify-between"><span>Total</span><span className="font-medium">{formatScaledMoney(totals.requiredAmount)}</span></div>
            <div className="flex justify-between"><span>Pagado</span><span className="font-medium">{formatScaledMoney(totals.totalPaid)}</span></div>
            <div className="flex justify-between"><span>Restante</span><span className={totals.remaining > 0 ? "text-amber-600" : "text-emerald-600"}>{formatScaledMoney(totals.remaining)}</span></div>
            <div className="flex justify-between"><span>{l.change}</span><span className="font-medium">{formatScaledMoney(totals.changeDue)}</span></div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
        {onCancel && (
          <button type="button" className="h-9 rounded-md px-3 text-sm text-muted-foreground hover:bg-muted" onClick={onCancel} disabled={submitting}>
            {l.cancel}
          </button>
        )}
        <button type="button" className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50" onClick={() => void handleSubmit()} disabled={!canSubmit}>
          {submitting ? l.processing : (confirmLabel ?? `${l.confirm} · ${formatScaledMoney(totalScaled + tipScaled)}`)}
        </button>
      </div>
    </div>
  );
}
