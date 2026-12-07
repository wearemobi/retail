import { create } from "zustand";
import { QUANTITY_SCALE, isWeightedUnit, toScaled } from "../lib/quantity";
import { normalizeTaxType, productUnitPrice, type Product, type TaxType } from "../lib/api";

export interface CartItem {
  sku: string;
  name: string;
  unitPrice: number;
  quantity: number;
  unitOfMeasure?: string;
  isWeighted: boolean;
  taxType: TaxType;
}

export interface CartServerQuote {
  subtotal: number;
  taxTotal: number;
  grandTotal: number;
}

interface CartState {
  items: CartItem[];
  /** Tenant tax rate in basis points used for local (offline/fallback) calculation. */
  taxRateBps: number;
  /** Authoritative totals returned by POST /v1/pos/calculate (online). */
  serverQuote: CartServerQuote | null;
  addItem: (product: Product, quantity?: number) => void;
  removeItem: (sku: string) => void;
  setQuantity: (sku: string, scaledQuantity: number) => void;
  increment: (sku: string) => void;
  decrement: (sku: string) => void;
  clear: () => void;
  setTaxRateBps: (rateBps: number) => void;
  setServerQuote: (quote: CartServerQuote | null) => void;
}

export function cartLineTotal(item: CartItem): number {
  return Math.round((item.quantity * item.unitPrice) / QUANTITY_SCALE);
}

export function cartSubtotal(items: CartItem[]): number {
  return items.reduce((total, item) => total + cartLineTotal(item), 0);
}

/**
 * Rounds a 10^-4 scaled amount to the nearest whole cent (100 units = $0.01).
 * Uses Math.round for half-up at the cent boundary (ADR-001 integer arithmetic).
 */
export function roundToCent(scaled: number): number {
  return Math.round(scaled / 100) * 100;
}

function cartLocalRawTax(items: CartItem[], taxRateBps: number): number {
  return items.reduce(
    (total, item) =>
      item.taxType === "TAXABLE"
        ? total + Math.round((cartLineTotal(item) * taxRateBps) / 10000)
        : total,
    0,
  );
}

/**
 * Local (offline/fallback) tax total using the tenant jurisdiction rate.
 * `taxRateBps` is expressed in basis points (1300 = 13%).
 */
export function cartTaxTotal(items: CartItem[], taxRateBps = 0): number {
  return roundToCent(cartSubtotal(items) + cartLocalRawTax(items, taxRateBps)) - cartSubtotal(items);
}

export function cartGrandTotal(items: CartItem[], taxRateBps = 0): number {
  const subtotal = cartSubtotal(items);
  return roundToCent(subtotal + cartLocalRawTax(items, taxRateBps));
}

export interface CartTotals {
  subtotal: number;
  taxTotal: number;
  grandTotal: number;
}

/**
 * Resolves cart totals preferring the server-authoritative quote when present,
 * falling back to local integer arithmetic with the tenant tax rate.
 */
export function resolveCartTotals(
  items: CartItem[],
  taxRateBps: number,
  serverQuote: CartServerQuote | null,
): CartTotals {
  if (serverQuote && items.length > 0) {
    return {
      subtotal: serverQuote.subtotal,
      taxTotal: serverQuote.taxTotal,
      grandTotal: serverQuote.grandTotal,
    };
  }
  const subtotal = cartSubtotal(items);
  const grandTotal = cartGrandTotal(items, taxRateBps);
  return {
    subtotal,
    taxTotal: grandTotal - subtotal,
    grandTotal,
  };
}

export function cartStep(item: CartItem): number {
  return item.isWeighted ? toScaled(0.25) : QUANTITY_SCALE;
}

export const useCartStore = create<CartState>((set, get) => ({
  items: [],
  taxRateBps: 0,
  serverQuote: null,

  addItem: (product, quantity = QUANTITY_SCALE) => {
    const sku = product.sku ?? "";
    if (!sku) return;
    const incoming = Math.max(0, Math.round(quantity));
    if (incoming === 0) return;

    set((state) => {
      const existing = state.items.find((item) => item.sku === sku);
      if (existing) {
        return {
          serverQuote: null,
          items: state.items.map((item) =>
            item.sku === sku
              ? { ...item, quantity: item.quantity + incoming, taxType: normalizeTaxType(product.tax_type) }
              : item,
          ),
        };
      }
      return {
        serverQuote: null,
        items: [
          ...state.items,
          {
            sku,
            name: product.name ?? "Producto",
            unitPrice: productUnitPrice(product),
            quantity: incoming,
            unitOfMeasure: product.unit_of_measure,
            isWeighted: product.is_weighable ?? isWeightedUnit(product.unit_of_measure),
            taxType: normalizeTaxType(product.tax_type),
          },
        ],
      };
    });
  },

  removeItem: (sku) =>
    set((state) => ({ items: state.items.filter((item) => item.sku !== sku), serverQuote: null })),

  setQuantity: (sku, scaledQuantity) => {
    const next = Math.round(scaledQuantity);
    if (next <= 0) {
      get().removeItem(sku);
      return;
    }
    set((state) => ({
      serverQuote: null,
      items: state.items.map((item) =>
        item.sku === sku ? { ...item, quantity: next } : item,
      ),
    }));
  },

  increment: (sku) => {
    const item = get().items.find((candidate) => candidate.sku === sku);
    if (!item) return;
    get().setQuantity(sku, item.quantity + cartStep(item));
  },

  decrement: (sku) => {
    const item = get().items.find((candidate) => candidate.sku === sku);
    if (!item) return;
    get().setQuantity(sku, item.quantity - cartStep(item));
  },

  clear: () => set({ items: [], serverQuote: null }),
  setTaxRateBps: (taxRateBps) => set({ taxRateBps }),
  setServerQuote: (serverQuote) => set({ serverQuote }),
}));
