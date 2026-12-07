import { beforeEach, describe, expect, it } from "vitest";
import type { Product } from "../src/lib/api";
import {
  cartGrandTotal,
  cartLineTotal,
  cartSubtotal,
  cartTaxTotal,
  resolveCartTotals,
  useCartStore,
} from "../src/store/cart.store";

const unitProduct = {
  sku: "SKU-UNIT",
  name: "Café molido",
  base_price: 15000,
  unit_of_measure: "59",
  is_weighable: false,
} as Product;

const weightedProduct = {
  sku: "SKU-KG",
  name: "Queso fresco",
  base_price: 10000,
  unit_of_measure: "36",
  is_weighable: true,
} as Product;

const taxableProduct = {
  sku: "SKU-TAX",
  name: "Producto gravado",
  effective_price: 10000,
  unit_of_measure: "59",
  is_weighable: false,
  tax_type: "TAXABLE",
} as Product;

const exemptProduct = {
  sku: "SKU-EXEMPT",
  name: "Producto exento",
  effective_price: 20000,
  unit_of_measure: "59",
  is_weighable: false,
  tax_type: "EXEMPT",
} as Product;

const nonSubjectProduct = {
  sku: "SKU-NON-SUBJECT",
  name: "Producto no sujeto",
  effective_price: 10000,
  unit_of_measure: "59",
  is_weighable: false,
  tax_type: "NON_SUBJECT",
} as Product;

beforeEach(() => {
  useCartStore.getState().clear();
});

describe("cart store — 10^-4 quantities", () => {
  it("adds an integer product as 1.0000", () => {
    useCartStore.getState().addItem(unitProduct);
    const [item] = useCartStore.getState().items;

    expect(item.quantity).toBe(10000);
    expect(item.isWeighted).toBe(false);
    expect(cartLineTotal(item)).toBe(15000);
    expect(cartSubtotal(useCartStore.getState().items)).toBe(15000);
  });

  it("merges repeated scans of the same SKU", () => {
    useCartStore.getState().addItem(unitProduct);
    useCartStore.getState().addItem(unitProduct);

    expect(useCartStore.getState().items).toHaveLength(1);
    expect(useCartStore.getState().items[0].quantity).toBe(20000);
  });

  it("supports decimal quantities for weighted products", () => {
    useCartStore.getState().addItem(weightedProduct);
    useCartStore.getState().setQuantity("SKU-KG", 2500);
    const [item] = useCartStore.getState().items;

    expect(item.isWeighted).toBe(true);
    expect(item.quantity).toBe(2500);
    expect(cartLineTotal(item)).toBe(2500);
  });

  it("uses is_weighable from the product master over the CAT-014 heuristic", () => {
    const integerWithWeightUom = {
      sku: "SKU-SERVICE",
      name: "Servicio por kg",
      base_price: 5000,
      unit_of_measure: "36",
      is_weighable: false,
    } as Product;
    const decimalWithUnitUom = {
      sku: "SKU-DECIMAL",
      name: "Producto a granel",
      base_price: 5000,
      unit_of_measure: "59",
      is_weighable: true,
    } as Product;

    useCartStore.getState().addItem(integerWithWeightUom);
    useCartStore.getState().addItem(decimalWithUnitUom);

    const items = useCartStore.getState().items;
    expect(items.find((item) => item.sku === "SKU-SERVICE")?.isWeighted).toBe(false);
    expect(items.find((item) => item.sku === "SKU-DECIMAL")?.isWeighted).toBe(true);
  });

  it("removes a line when the quantity reaches zero", () => {
    useCartStore.getState().addItem(unitProduct);
    useCartStore.getState().setQuantity("SKU-UNIT", 0);

    expect(useCartStore.getState().items).toHaveLength(0);
  });

  it("rounds decimal steps using the weighted step", () => {
    useCartStore.getState().addItem(weightedProduct);
    useCartStore.getState().setQuantity("SKU-KG", 10000);
    useCartStore.getState().increment("SKU-KG");

    expect(useCartStore.getState().items[0].quantity).toBe(12500);
    useCartStore.getState().decrement("SKU-KG");
    expect(useCartStore.getState().items[0].quantity).toBe(10000);
  });

  it("adds the scaled pack quantity coming from a barcode scan", () => {
    useCartStore.getState().addItem(unitProduct, 120000);

    const [item] = useCartStore.getState().items;
    expect(item.quantity).toBe(120000);
    expect(cartLineTotal(item)).toBe(180000);
  });

  it("charges tax only on TAXABLE lines using the provided rate", () => {
    useCartStore.getState().addItem(taxableProduct);
    useCartStore.getState().addItem(exemptProduct);
    useCartStore.getState().addItem(nonSubjectProduct);
    const items = useCartStore.getState().items;

    expect(cartSubtotal(items)).toBe(40000);
    expect(cartTaxTotal(items, 1300)).toBe(1300);
    expect(cartGrandTotal(items, 1300)).toBe(41300);
    expect(items.find((item) => item.sku === "SKU-EXEMPT")?.taxType).toBe("EXEMPT");
    expect(items.find((item) => item.sku === "SKU-NON-SUBJECT")?.taxType).toBe("NON_SUBJECT");
  });
});

describe("cart store — SPEC-WRTL16 sub-cent rounding", () => {
  it("rounds $0.50 + 13% tax to $0.57 at whole-cent precision (rateBps=1300)", () => {
    useCartStore.getState().clear();
    const fiftyCentsTaxable = {
      sku: "SKU-050",
      name: "Producto $0.50",
      base_price: 5000,
      unit_of_measure: "59",
      is_weighable: false,
      tax_type: "TAXABLE",
    } as Product;

    useCartStore.getState().addItem(fiftyCentsTaxable);
    const items = useCartStore.getState().items;

    expect(cartSubtotal(items)).toBe(5000);
    expect(cartTaxTotal(items, 1300)).toBe(700);
    expect(cartGrandTotal(items, 1300)).toBe(5700);
  });
});

describe("cart store — SPEC-WRTL20 dynamic tax rate", () => {
  it("computes SV rate (1300 bps) for taxable items and ignores EXEMPT", () => {
    useCartStore.getState().addItem(taxableProduct);
    useCartStore.getState().addItem(exemptProduct);
    const items = useCartStore.getState().items;

    expect(cartSubtotal(items)).toBe(30000);
    expect(cartTaxTotal(items, 1300)).toBe(1300);
    expect(cartGrandTotal(items, 1300)).toBe(31300);
  });

  it("computes HN rate (1500 bps) for taxable items", () => {
    useCartStore.getState().addItem(taxableProduct);
    const items = useCartStore.getState().items;

    expect(cartSubtotal(items)).toBe(10000);
    expect(cartTaxTotal(items, 1500)).toBe(1500);
    expect(cartGrandTotal(items, 1500)).toBe(11500);
  });

  it("returns zero tax for EXEMPT-only carts regardless of rate", () => {
    useCartStore.getState().addItem(exemptProduct);
    const items = useCartStore.getState().items;

    expect(cartTaxTotal(items, 1500)).toBe(0);
    expect(cartGrandTotal(items, 1500)).toBe(20000);
  });

  it("resolveCartTotals prefers server quote when present", () => {
    useCartStore.getState().addItem(taxableProduct);
    const items = useCartStore.getState().items;

    const totals = resolveCartTotals(items, 1300, { subtotal: 10000, taxTotal: 1300, grandTotal: 11300 });
    expect(totals).toEqual({ subtotal: 10000, taxTotal: 1300, grandTotal: 11300 });
  });

  it("resolveCartTotals falls back to local rate when server quote is missing", () => {
    useCartStore.getState().addItem(taxableProduct);
    const items = useCartStore.getState().items;

    const totals = resolveCartTotals(items, 1500, null);
    expect(totals).toEqual({ subtotal: 10000, taxTotal: 1500, grandTotal: 11500 });
  });
});

