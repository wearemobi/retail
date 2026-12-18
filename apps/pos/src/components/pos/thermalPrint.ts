export type ThermalPaperWidth = "80mm" | "58mm";

export const THERMAL_PAPER_WIDTHS: readonly ThermalPaperWidth[] = ["80mm", "58mm"];

export function thermalPaperClass(width: ThermalPaperWidth): string {
  return width === "58mm" ? "w-[210px]" : "w-[300px]";
}

export function thermalPrintStyles(width: ThermalPaperWidth): string {
  const paper = width === "58mm" ? "58mm" : "80mm";
  return `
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
            width: ${paper} !important;
            max-width: ${paper} !important;
          }
          .thermal-print-controls { display: none !important; }
        }
      `;
}
