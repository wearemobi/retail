export interface TaxConfig {
  /** ISO-like country code used to resolve the tenant jurisdiction. */
  countryCode: string;
  /** Display label for the tax line (e.g. "IVA (13%)"). */
  label: string;
  /** Tax rate in basis points (1/100 of a percent). 1300 = 13%. */
  rateBps: number;
}

const TAX_BY_COUNTRY: Record<string, TaxConfig> = {
  SV: { countryCode: "SV", label: "IVA (13%)", rateBps: 1300 },
  HN: { countryCode: "HN", label: "ISV (15%)", rateBps: 1500 },
  CR: { countryCode: "CR", label: "IVA (13%)", rateBps: 1300 },
};

export const DEFAULT_TAX_CONFIG: TaxConfig = {
  countryCode: "",
  label: "Impuestos",
  rateBps: 0,
};

/**
 * Resolves the tenant tax configuration for the given country code.
 * Falls back to a generic zero-rate "Impuestos" label when the jurisdiction
 * is unknown so the POS never hardcodes a country-specific rate.
 */
export function resolveTaxConfig(countryCode?: string | null): TaxConfig {
  const normalized = (countryCode ?? "").trim().toUpperCase();
  if (!normalized) return DEFAULT_TAX_CONFIG;
  return TAX_BY_COUNTRY[normalized] ?? { ...DEFAULT_TAX_CONFIG, countryCode: normalized };
}
