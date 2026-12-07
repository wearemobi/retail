import { afterEach, describe, expect, it, vi } from "vitest";
import { calculateCart, _resetTenantCountryCodeCache } from "../src/lib/api";
import { resolveTaxConfig } from "../src/lib/tax";
import { useAuthStore } from "../src/store/auth";

afterEach(() => {
  vi.unstubAllGlobals();
  _resetTenantCountryCodeCache();
  useAuthStore.setState({
    token: "",
    tenantId: "tenant_demo_sv",
    operatorId: "",
    operatorName: "",
    roles: [],
    expiresAtUnix: 0,
    businessId: "",
  } as never);
});

describe("resolveTaxConfig (SPEC-WRTL20)", () => {
  it("maps SV to 13% and HN to 15%", () => {
    expect(resolveTaxConfig("SV")).toMatchObject({ label: "IVA (13%)", rateBps: 1300 });
    expect(resolveTaxConfig("HN")).toMatchObject({ label: "ISV (15%)", rateBps: 1500 });
    expect(resolveTaxConfig("CR")).toMatchObject({ label: "IVA (13%)", rateBps: 1300 });
  });

  it("falls back to generic Impuestos with 0 bps", () => {
    expect(resolveTaxConfig(undefined)).toMatchObject({ label: "Impuestos", rateBps: 0 });
    expect(resolveTaxConfig("")).toMatchObject({ label: "Impuestos", rateBps: 0 });
    expect(resolveTaxConfig("XX")).toMatchObject({ label: "Impuestos", rateBps: 0 });
  });
});

describe("calculateCart (SPEC-WRTL20)", () => {
  it("posts items to /v1/pos/calculate and returns server totals", async () => {
    useAuthStore.setState({
      token: "tok_test",
      tenantId: "tenant_demo_sv",
      operatorId: "op1",
      operatorName: "Ana",
      roles: ["CASHIER"],
      expiresAtUnix: 9_999_999_999,
      businessId: "biz1",
    } as never);

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          cart: {
            subtotal: 10000,
            tax_total: 1300,
            discount_total: 0,
            total_amount: 11300,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const quote = await calculateCart([
      { sku: "SKU-TAX", description: "Producto gravado", quantity: 10000, unit_price: 10000, discount_amount: 0 },
    ]);

    expect(quote).toEqual({ subtotal: 10000, taxTotal: 1300, discountTotal: 0, totalAmount: 11300 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toContain("/v1/pos/calculate");
    expect(init.method).toBe("POST");
    const body = JSON.parse(String(init.body));
    expect(body.items[0]).toMatchObject({ sku: "SKU-TAX", quantity: 10000, unit_price: 10000 });
    expect((init.headers as Record<string, string>)["X-Tenant-Id"]).toBe("tenant_demo_sv");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok_test");
  });

  it("throws on non-ok response so caller can degrade offline", async () => {
    useAuthStore.setState({
      token: "tok_test",
      tenantId: "tenant_demo_sv",
      operatorId: "op1",
      operatorName: "Ana",
      roles: ["CASHIER"],
      expiresAtUnix: 9_999_999_999,
      businessId: "biz1",
    } as never);

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    await expect(
      calculateCart([{ sku: "SKU-TAX", quantity: 10000, unit_price: 10000 }]),
    ).rejects.toThrow();
  });
});
