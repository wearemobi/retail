import { describe, expect, it } from "vitest";
import { evaluateCheckoutPrerequisites } from "../src/hooks/useCheckoutPrerequisites";

describe("useCheckoutPrerequisites (SPEC-WRTL16)", () => {
  it("blocks checkout when cart is empty", () => {
    const result = evaluateCheckoutPrerequisites({ itemCount: 0, currentShiftOpen: true });
    expect(result.canCheckout).toBe(false);
    expect(result.blockers.map((b) => b.code)).toContain("EMPTY_CART");
  });

  it("blocks CCF 03 without customer tax id", () => {
    const result = evaluateCheckoutPrerequisites({
      itemCount: 1,
      documentType: "03",
      hasCustomer: false,
      customerTaxId: "",
      currentShiftOpen: true,
    });
    expect(result.canCheckout).toBe(false);
    expect(result.blockers.map((b) => b.code)).toContain("CCF_CUSTOMER_REQUIRED");
  });

  it("allows CCF 03 when customer has tax id", () => {
    const result = evaluateCheckoutPrerequisites({
      itemCount: 1,
      documentType: "03",
      hasCustomer: true,
      customerTaxId: "0614-121024-101-9",
      currentShiftOpen: true,
      isOnline: true,
    });
    expect(result.canCheckout).toBe(true);
    expect(result.blockers).toHaveLength(0);
  });

  it("blocks credit sale without customer", () => {
    const result = evaluateCheckoutPrerequisites({
      itemCount: 2,
      paymentIsCredit: true,
      hasCustomer: false,
      currentShiftOpen: true,
    });
    expect(result.canCheckout).toBe(false);
    expect(result.blockers.map((b) => b.code)).toContain("CREDIT_CUSTOMER_REQUIRED");
  });

  it("blocks when fiscal readiness is known not ready online", () => {
    const result = evaluateCheckoutPrerequisites({
      itemCount: 1,
      fiscalReadinessKnown: true,
      fiscalReady: false,
      isOnline: true,
      currentShiftOpen: true,
    });
    expect(result.canCheckout).toBe(false);
    expect(result.blockers.map((b) => b.code)).toContain("FISCAL_NOT_READY");
  });

  it("does not block fiscal readiness when offline/contingency", () => {
    const result = evaluateCheckoutPrerequisites({
      itemCount: 1,
      fiscalReadinessKnown: true,
      fiscalReady: false,
      isOnline: false,
      currentShiftOpen: true,
    });
    expect(result.canCheckout).toBe(true);
    expect(result.blockers).toHaveLength(0);
  });

  it("warns when shift is closed but does not block", () => {
    const result = evaluateCheckoutPrerequisites({
      itemCount: 1,
      currentShiftOpen: false,
      isOnline: true,
    });
    expect(result.canCheckout).toBe(true);
    expect(result.warnings.map((w) => w.code)).toContain("SHIFT_CLOSED");
  });

  it("warns on insufficient stock but does not block", () => {
    const result = evaluateCheckoutPrerequisites({
      itemCount: 1,
      currentShiftOpen: true,
      insufficientStockSkus: ["SKU-1"],
    });
    expect(result.canCheckout).toBe(true);
    expect(result.warnings.map((w) => w.code)).toContain("INSUFFICIENT_STOCK");
    expect(result.warnings[0].message).toContain("SKU-1");
  });
});
