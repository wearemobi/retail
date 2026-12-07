import { Printer } from "lucide-react";
import QRCode from "react-qr-code";
import { Button, cn } from "@retail/common";
import { formatScaledMoney, formatScaledQuantity } from "../../lib/quantity";

export type ThermalPaperWidth = "80mm" | "58mm";

export interface ThermalReceiptLine {
  description: string;
  quantity: number; // 10^-4 scale
  unitPrice: number; // 10^-4 scale
  lineTotal: number; // 10^-4 scale
}

export interface ThermalReceiptData {
  businessName?: string;
  issuerName?: string;
  issuerTradeName?: string;
  issuerNit?: string;
  issuerNrc?: string;
  issuerAddress?: string;
  ambiente?: "00" | "01" | string;
  selloRecibido?: string;
  emissionPoint?: string;
  operatorName?: string;
  documentType?: "01" | "03";
  controlNumber?: string;
  generationCode?: string;
  mhStatus?: string;
  customerName?: string;
  customerTaxId?: string;
  paymentMethod?: string;
  items: ThermalReceiptLine[];
  subtotal: number;
  taxAmount?: number;
  total: number;
  totalPaid?: number;
  changeDue?: number;
  issuedAt?: string;
}

interface ThermalReceiptPrintProps {
  data: ThermalReceiptData;
  width: ThermalPaperWidth;
  onWidthChange: (width: ThermalPaperWidth) => void;
  className?: string;
  printLabel?: string;
}

export function formatMhStatus(status?: string): string | null {
  const normalized = (status ?? "").trim().toUpperCase();
  if (!normalized) return null;
  if (
    ["PENDING", "PENDIENTE", "PENDIENTE DE TRANSMISIÓN", "PENDIENTE DE TRANSMISION"].includes(
      normalized,
    )
  ) {
    return "Pendiente de transmisión";
  }
  if (
    ["PROCESADO", "PROCESSED", "RECEIVED", "STAMPED", "TIMBRADO", "ACEPTADO"].includes(normalized)
  ) {
    return "Timbrado";
  }
  return status?.trim() || null;
}

export function formatReceiptIssuedAt(value?: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("es-SV", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export function mhVerificationUrl(
  generationCode?: string,
  issuedAt?: string,
  ambiente?: string,
): string | null {
  if (!generationCode) return null;
  const date = issuedAt ? issuedAt.slice(0, 10) : new Date().toISOString().slice(0, 10);
  const env = ambiente === "00" || ambiente === "01" ? ambiente : "00";
  const params = new URLSearchParams({
    ambiente: env,
    codGen: generationCode,
    fechaEmi: date,
  });
  return `https://admin.factura.gob.sv/consultaPublica?${params.toString()}`;
}

function docLabel(type?: string): string {
  if (type === "03") return "CCF 03";
  if (type === "01") return "Consumidor Final 01";
  return "Comprobante";
}

export default function ThermalReceiptPrint({
  data,
  width,
  onWidthChange,
  className,
  printLabel = "Imprimir Ticket",
}: ThermalReceiptPrintProps) {
  const verifyUrl = mhVerificationUrl(data.generationCode, data.issuedAt, data.ambiente);
  const paperClass = width === "58mm" ? "w-[210px]" : "w-[300px]";
  const mhStatus = formatMhStatus(data.mhStatus);
  const issuedAt = formatReceiptIssuedAt(data.issuedAt);
  const issuerTitle =
    data.issuerTradeName?.trim() ||
    data.businessName?.trim() ||
    data.issuerName?.trim() ||
    "MobiWare Retail";
  const issuerLegalName = data.issuerName?.trim();
  const showLegalName = Boolean(issuerLegalName && issuerLegalName !== issuerTitle);

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="thermal-print-controls flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Ancho</span>
          <div className="flex gap-1">
            {(["80mm", "58mm"] as const).map((option) => (
              <Button
                key={option}
                type="button"
                size="xs"
                variant={width === option ? "default" : "outline"}
                onClick={() => onWidthChange(option)}
                aria-pressed={width === option}
              >
                {option}
              </Button>
            ))}
          </div>
        </div>
        <Button type="button" variant="accent" size="sm" onClick={() => window.print()}>
          <Printer className="h-4 w-4" aria-hidden="true" />
          {printLabel}
        </Button>
      </div>

      <div className="thermal-print-area overflow-auto rounded-lg border border-border bg-white p-3 text-black">
        <article
          className={cn(
            "thermal-receipt mx-auto bg-white text-black font-mono text-[11px] leading-snug",
            paperClass,
          )}
        >
          <header className="flex flex-col gap-1 border-b border-dashed border-black/40 pb-2 text-center">
            <p className="text-xs font-bold uppercase">{issuerTitle}</p>
            {showLegalName && <p className="break-words">{issuerLegalName}</p>}
            {data.issuerNit && <p>NIT: {data.issuerNit}</p>}
            {data.issuerNrc && <p>NRC: {data.issuerNrc}</p>}
            {data.issuerAddress && <p className="break-words">{data.issuerAddress}</p>}
            {data.emissionPoint && <p>Punto: {data.emissionPoint}</p>}
            {data.operatorName && <p>Cajero: {data.operatorName}</p>}
            <p>{docLabel(data.documentType)}</p>
            {issuedAt && <p>{issuedAt}</p>}
          </header>

          <section className="flex flex-col gap-1 border-b border-dashed border-black/40 py-2">
            {data.customerName && <p>Cliente: {data.customerName}</p>}
            {data.customerTaxId && <p>NIT/NRC: {data.customerTaxId}</p>}
            {data.paymentMethod && <p>Pago: {data.paymentMethod}</p>}
          </section>

          <section className="flex flex-col gap-1 border-b border-dashed border-black/40 py-2">
            {data.items.map((item, idx) => (
              <div key={`${item.description}-${idx}`} className="flex flex-col gap-0.5">
                <p className="break-words">{item.description}</p>
                <div className="flex justify-between gap-2">
                  <span>
                    {formatScaledQuantity(item.quantity)} x {formatScaledMoney(item.unitPrice)}
                  </span>
                  <span>{formatScaledMoney(item.lineTotal)}</span>
                </div>
              </div>
            ))}
          </section>

          <section className="flex flex-col gap-1 border-b border-dashed border-black/40 py-2">
            <div className="flex justify-between gap-2">
              <span>Subtotal</span>
              <span>{formatScaledMoney(data.subtotal)}</span>
            </div>
            {typeof data.taxAmount === "number" && (
              <div className="flex justify-between gap-2">
                <span>Impuestos</span>
                <span>{formatScaledMoney(data.taxAmount)}</span>
              </div>
            )}
            <div className="flex justify-between gap-2 font-bold">
              <span>TOTAL</span>
              <span>{formatScaledMoney(data.total)}</span>
            </div>
            {typeof data.totalPaid === "number" && (
              <div className="flex justify-between gap-2">
                <span>Pagado</span>
                <span>{formatScaledMoney(data.totalPaid)}</span>
              </div>
            )}
            {typeof data.changeDue === "number" && data.changeDue > 0 && (
              <div className="flex justify-between gap-2">
                <span>Vuelto</span>
                <span>{formatScaledMoney(data.changeDue)}</span>
              </div>
            )}
          </section>

          {(data.controlNumber || data.generationCode || data.selloRecibido || mhStatus || verifyUrl) && (
            <footer className="flex flex-col gap-1 pt-2 text-center">
              {data.controlNumber && <p className="break-all">Control: {data.controlNumber}</p>}
              {data.generationCode && (
                <p className="break-all text-[10px]">Generación: {data.generationCode}</p>
              )}
              {data.selloRecibido && (
                <p className="break-all text-[10px]">Sello de Recepción: {data.selloRecibido}</p>
              )}
              {mhStatus && <p>MH: {mhStatus}</p>}
              {verifyUrl && (
                <div className="mt-1 flex flex-col items-center gap-1">
                  <div className="bg-white p-1">
                    <QRCode value={verifyUrl} size={120} level="M" />
                  </div>
                  <p className="text-[10px]">Escanea para verificar en MH (DGII)</p>
                </div>
              )}
            </footer>
          )}
        </article>
      </div>

      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .thermal-print-area, .thermal-print-area * { visibility: visible !important; }
          .thermal-print-area {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            border: 0 !important;
            padding: 0 !important;
            margin: 0 !important;
            background: white !important;
          }
          .thermal-receipt {
            width: ${width === "58mm" ? "58mm" : "80mm"} !important;
            max-width: ${width === "58mm" ? "58mm" : "80mm"} !important;
          }
          .thermal-print-controls { display: none !important; }
        }
      `}</style>
    </div>
  );
}
