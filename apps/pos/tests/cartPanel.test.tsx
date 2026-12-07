import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import CartPanel from "../src/components/pos/CartPanel";
import { useCartStore } from "../src/store/cart.store";
import type { CartItem } from "../src/store/cart.store";

vi.mock("../src/store/auth", () => ({
  storedBusinessId: () => "",
  useAuthStore: { getState: () => ({ businessId: "" }) },
}));

vi.mock("../src/lib/api", () => ({
  createPresaleOrder: vi.fn(),
  getCurrentEmissionPoint: () => "M001",
  newOrderIdempotencyKey: () => "idem-1",
  resolveTenantId: () => "tenant_demo_sv",
  WAREHOUSE_ID: "WH-MAIN",
}));

describe("CartPanel (SPEC-WRTL20)", () => {
  beforeEach(() => {
    useCartStore.getState().clear();
  });
  afterEach(() => cleanup());

  it("renders dynamic tax label and totals from props", () => {
    const items: CartItem[] = [
      {
        sku: "SKU-TAX",
        name: "Producto gravado",
        unitPrice: 10000,
        quantity: 10000,
        unitOfMeasure: "59",
        isWeighted: false,
        taxType: "TAXABLE",
      },
    ];

    render(
      <CartPanel
        items={items}
        onCheckout={() => {}}
        subtotal={10000}
        taxTotal={1500}
        total={11500}
        taxLabel="ISV (15%)"
      />,
    );

    expect(screen.getByText("ISV (15%)")).toBeInTheDocument();
    expect(screen.getAllByText("$1.00").length).toBeGreaterThan(0);
    expect(screen.getByText("$0.15")).toBeInTheDocument();
    expect(screen.getByText("$1.15")).toBeInTheDocument();
  });

  it("shows generic fallback label when provided", () => {
    render(
      <CartPanel
        items={[]}
        onCheckout={() => {}}
        subtotal={0}
        taxTotal={0}
        total={0}
        taxLabel="Impuestos"
      />,
    );

    expect(screen.getByText("Impuestos")).toBeInTheDocument();
    expect(screen.queryByText("IVA 13%")).not.toBeInTheDocument();
  });
});
