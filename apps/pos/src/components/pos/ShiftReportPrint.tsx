import { Printer } from "lucide-react";
import { Button, cn } from "@retail/common";
import type { CashShiftMovement, CashShiftReport, ShiftMovementSummary } from "../../lib/api";
import { formatScaledMoney, roundToCents } from "../../lib/quantity";
import { formatReceiptIssuedAt } from "./ThermalReceiptPrint";
import {
  thermalPaperClass,
  thermalPrintStyles,
  THERMAL_PAPER_WIDTHS,
  type ThermalPaperWidth,
} from "./thermalPrint";

const MOVEMENT_ORDER = [
  "SALE_CASH",
  "SALE_CARD",
  "SALE_TRANSFER",
  "LATE_SALE",
  "CASH_IN",
  "CASH_OUT",
];

const SALE_MOVEMENT_TYPES = new Set(["SALE_CASH", "SALE_CARD", "SALE_TRANSFER"]);

export interface ShiftReportPrintData {
  kind: "X" | "Z";
  businessName?: string;
  emissionPoint: string;
  operatorName: string;
  openedAt?: string;
  generatedAt?: string;
  closedAt?: string | null;
  openingCash: number;
  cashSales: number;
  cardSales: number;
  transferSales: number;
  totalSales: number;
  cashIn: number;
  cashOut: number;
  expectedCash: number;
  countedCash?: number;
  differenceCash?: number;
  differenceReason?: string;
  zFolio?: number;
  breakdown?: ShiftMovementSummary[];
}

interface ShiftReportPrintProps {
  data: ShiftReportPrintData;
  width: ThermalPaperWidth;
  onWidthChange: (width: ThermalPaperWidth) => void;
  printLabel?: string;
}

export function movementTypeLabel(type?: string): string {
  switch (type) {
    case "CASH_IN":
      return "Entrada";
    case "CASH_OUT":
      return "Salida";
    case "SALE_CASH":
      return "Venta efectivo";
    case "SALE_CARD":
      return "Venta tarjeta";
    case "SALE_TRANSFER":
      return "Venta transferencia";
    case "LATE_SALE":
      return "Venta diferida";
    default:
      return type ?? "Movimiento";
  }
}

export function formatShiftZFolio(folio: number): string {
  return `Z-${String(Math.trunc(folio)).padStart(6, "0")}`;
}

/** Local fallback when the backend predates SPEC-W266 (no `breakdown`). */
function summarizeShiftMovements(
  movements: CashShiftMovement[] | undefined,
): ShiftMovementSummary[] {
  const byType = new Map<string, ShiftMovementSummary>();
  for (const movement of movements ?? []) {
    const existing = byType.get(movement.movement_type);
    if (existing) {
      existing.count += 1;
      existing.amount += movement.amount;
    } else {
      byType.set(movement.movement_type, {
        movement_type: movement.movement_type,
        count: 1,
        amount: movement.amount,
      });
    }
  }
  return Array.from(byType.values()).sort((a, b) => {
    const ra = MOVEMENT_ORDER.indexOf(a.movement_type);
    const rb = MOVEMENT_ORDER.indexOf(b.movement_type);
    if (ra !== -1 && rb !== -1) return ra - rb;
    if (ra !== -1) return -1;
    if (rb !== -1) return 1;
    return a.movement_type.localeCompare(b.movement_type);
  });
}

export function resolveShiftBreakdown(
  report: CashShiftReport | null | undefined,
): ShiftMovementSummary[] {
  if (Array.isArray(report?.breakdown)) return report.breakdown;
  return summarizeShiftMovements(report?.movements);
}

export function resolveShiftSaleCount(report: CashShiftReport | null | undefined): number {
  if (typeof report?.sale_count === "number") return report.sale_count;
  return (report?.movements ?? []).filter((m) => SALE_MOVEMENT_TYPES.has(m.movement_type)).length;
}

export default function ShiftReportPrint({
  data,
  width,
  onWidthChange,
  printLabel,
}: ShiftReportPrintProps) {
  const isZ = data.kind === "Z";
  const paperClass = thermalPaperClass(width);
  const businessName = data.businessName?.trim() || "MobiWare Retail";
  const title = isZ ? "CIERRE Z (DEFINITIVO)" : "CORTE X (CONTROL)";
  const openedAt = formatReceiptIssuedAt(data.openedAt);
  const generatedAt = formatReceiptIssuedAt(data.generatedAt);
  const closedAt = formatReceiptIssuedAt(data.closedAt ?? undefined);
  const zFolioLabel = typeof data.zFolio === "number" ? formatShiftZFolio(data.zFolio) : null;
  const breakdown = data.breakdown ?? [];
  const hasCounted = typeof data.countedCash === "number";
  const roundedDifference =
    typeof data.differenceCash === "number" ? roundToCents(data.differenceCash) : null;
  const actionLabel = printLabel ?? (isZ ? "Imprimir Ticket Z" : "Imprimir Ticket X");

  return (
    <div className="flex flex-col gap-3">
      <div className="thermal-print-controls flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Ancho</span>
          <div className="flex gap-1">
            {THERMAL_PAPER_WIDTHS.map((option) => (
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
          {actionLabel}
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
            <p className="text-xs font-bold uppercase">{businessName}</p>
            <p className="font-bold">{title}</p>
            <p>Punto: {data.emissionPoint}</p>
            <p>Cajero: {data.operatorName}</p>
            {openedAt && <p>Apertura: {openedAt}</p>}
            {generatedAt && <p>Generado: {generatedAt}</p>}
            {closedAt && <p>Cierre: {closedAt}</p>}
            {zFolioLabel && <p className="font-bold">Folio Z: {zFolioLabel}</p>}
          </header>

          <section className="flex flex-col gap-1 border-b border-dashed border-black/40 py-2">
            <div className="flex justify-between gap-2">
              <span>Fondo inicial</span>
              <span>{formatScaledMoney(data.openingCash)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Venta efectivo</span>
              <span>{formatScaledMoney(data.cashSales)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Venta tarjeta</span>
              <span>{formatScaledMoney(data.cardSales)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Venta transferencia</span>
              <span>{formatScaledMoney(data.transferSales)}</span>
            </div>
            <div className="flex justify-between gap-2 font-bold">
              <span>TOTAL VENTAS</span>
              <span>{formatScaledMoney(data.totalSales)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Entradas</span>
              <span>{formatScaledMoney(data.cashIn)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Salidas</span>
              <span>{formatScaledMoney(data.cashOut)}</span>
            </div>
            <div className="flex justify-between gap-2 font-bold">
              <span>Efectivo esperado</span>
              <span>{formatScaledMoney(data.expectedCash)}</span>
            </div>
            {hasCounted && (
              <div className="flex justify-between gap-2">
                <span>Efectivo contado</span>
                <span>{formatScaledMoney(data.countedCash as number)}</span>
              </div>
            )}
            {roundedDifference != null && (
              <div className="flex justify-between gap-2">
                <span>Diferencia</span>
                <span>{formatScaledMoney(roundedDifference)}</span>
              </div>
            )}
            {data.differenceReason && <p>Motivo: {data.differenceReason}</p>}
          </section>

          {breakdown.length > 0 && (
            <section className="flex flex-col gap-1 border-b border-dashed border-black/40 py-2">
              <p className="font-bold">Desglose por tipo</p>
              {breakdown.map((row) => (
                <div key={row.movement_type} className="flex justify-between gap-2">
                  <span>
                    {movementTypeLabel(row.movement_type)} x{row.count}
                  </span>
                  <span>{formatScaledMoney(row.amount)}</span>
                </div>
              ))}
            </section>
          )}

          <footer className="flex flex-col gap-1 pt-2 text-center">
            {isZ ? (
              <>
                <p className="font-bold">CIERRE DEFINITIVO</p>
                {zFolioLabel && <p className="font-bold">Folio Z: {zFolioLabel}</p>}
              </>
            ) : (
              <>
                <p className="font-bold">DOCUMENTO DE CONTROL — NO CIERRA TURNO</p>
                <p>Entregó: ______________________</p>
                <p>Recibió: ______________________</p>
                <p>Supervisor: ___________________</p>
              </>
            )}
          </footer>
        </article>
      </div>

      <style>{thermalPrintStyles(width)}</style>
    </div>
  );
}
