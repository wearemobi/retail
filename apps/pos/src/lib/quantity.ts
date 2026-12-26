import {
  formatScaledMoney as formatMoneyScaled,
  parseAmountToScaled,
} from "@wearemobi/money";

export {
  QUANTITY_SCALE,
  formatScaledQuantity,
  fromScaled,
  isWeightedUnit,
  roundToCents,
  toScaled,
  unitLabel,
} from "@wearemobi/satellite";

/** Formats a 10^-4 scaled amount (ADR-001) via the shared money SSoT. */
export function formatScaledMoney(scaledValue: number): string {
  return formatMoneyScaled(scaledValue);
}

/** Parses a decimal money input ("12.50", "12,50") into the 10^-4 scale. */
export function parseMoneyInput(raw: string): number | null {
  const normalized = raw.trim().replace(",", ".");
  if (normalized === "") return null;
  return parseAmountToScaled(normalized);
}
