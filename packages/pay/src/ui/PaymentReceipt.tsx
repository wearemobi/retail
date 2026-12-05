import { formatScaledMoney, type ReceiptSummary } from "../index";

export interface PaymentReceiptProps {
  summary: ReceiptSummary;
  onClose?: () => void;
  onDownloadPdf?: () => void;
  onSendEmail?: () => void;
  closeLabel?: string;
  title?: string;
  children?: React.ReactNode;
}

export function PaymentReceipt({
  summary,
  onClose,
  onDownloadPdf,
  onSendEmail,
  closeLabel = "Listo / Cerrar",
  title,
  children,
}: PaymentReceiptProps) {
  const stamped = summary.status === "STAMPED";
  const pending = summary.status === "PENDING" || summary.status === "CONTINGENCY";
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      <div className={`flex items-center gap-3 rounded-lg border p-3 ${stamped ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"}`}>
        <div className="flex flex-col gap-0.5">
          <p className="text-sm font-bold">{title ?? (stamped ? "Comprobante emitido" : "Comprobante pendiente")}</p>
          <p className="text-xs">
            Total cobrado: {formatScaledMoney(summary.totalPaidScaled)}
            {summary.changeDueScaled > 0 ? ` · Cambio: ${formatScaledMoney(summary.changeDueScaled)}` : ""}
          </p>
          {summary.controlNumber && <p className="text-xs break-all">Control: {summary.controlNumber}</p>}
          {summary.generationCode && <p className="text-xs break-all">Generación: {summary.generationCode}</p>}
          {pending && <p className="text-[11px]">PENDIENTE DE SINCRONIZACIÓN</p>}
        </div>
      </div>

      {children}

      <div className="flex flex-wrap gap-2">
        {onDownloadPdf && (
          <button type="button" className="h-9 rounded-md border border-border px-3 text-sm" onClick={onDownloadPdf}>Descargar PDF</button>
        )}
        {onSendEmail && (
          <button type="button" className="h-9 rounded-md border border-border px-3 text-sm" onClick={onSendEmail}>Enviar por correo</button>
        )}
        {onClose && (
          <button type="button" className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground" onClick={onClose}>{closeLabel}</button>
        )}
      </div>
    </div>
  );
}
