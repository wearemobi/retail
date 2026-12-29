import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  fetchCustomers,
  fetchTenantFiscalProfile,
  submitCheckout,
  submitOrderCheckout,
  type Order,
  type OrderItem,
  type TenantFiscalProfile,
} from "../src/lib/api";
import type { CartItem } from "../src/store/cart.store";
import CheckoutDialog from "../src/components/pos/CheckoutDialog";

vi.mock("../src/lib/api", () => ({
  WAREHOUSE_ID: "WH-MAIN",
  getCurrentEmissionPoint: () => "M001",
  resolveTenantId: () => "tenant_demo",
  fetchTenantFiscalProfile: vi.fn().mockResolvedValue(null),
  newOrderIdempotencyKey: () => "idem-test",
  isApiNetworkError: () => false,
  submitCheckout: vi.fn(),
  submitOrderCheckout: vi.fn(),
  fetchCustomers: vi.fn(),
}));
vi.mock("../src/lib/offlineStore", () => ({
  enqueueOfflineSale: vi.fn(),
}));

const items: CartItem[] = [
  {
    sku: "SKU-KG",
    name: "Queso fresco",
    unitPrice: 15000,
    quantity: 20000,
    unitOfMeasure: "36",
    isWeighted: true,
    taxType: "TAXABLE",
  },
];

const total = 30000;

beforeEach(() => {
  vi.mocked(submitCheckout).mockReset();
  vi.mocked(submitOrderCheckout).mockReset();
  vi.mocked(fetchCustomers).mockReset();
  vi.mocked(fetchTenantFiscalProfile).mockReset();
  vi.mocked(fetchTenantFiscalProfile).mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
});

describe("CheckoutDialog (SPEC-WRTL1)", () => {
  it("submits a Consumidor Final sale in 10^-4 units", async () => {
    vi.mocked(submitCheckout).mockResolvedValue({
      order_id: "ord-1",
      folio_number: 101,
      total_paid: 30000,
      control_number: "DTE-01-M001P001-000000000000101",
      status: "COMPLETED",
    } as never);

    const onCompleted = vi.fn();
    render(
      <CheckoutDialog
        open
        items={items}
        total={total}
        onClose={vi.fn()}
        onCompleted={onCompleted}
      />,
    );

    expect(screen.getByTestId("pay-total")).toHaveTextContent("$3.00");
    expect(screen.getByTestId("pay-change")).toHaveTextContent("$0.00");
    fireEvent.click(screen.getByRole("button", { name: /Confirmar y Emitir/ }));

    await waitFor(() => expect(submitCheckout).toHaveBeenCalledTimes(1));
    const body = vi.mocked(submitCheckout).mock.calls[0][0];
    expect(body).toMatchObject({
      emission_point: "M001",
      payment_method: "01",
      document_type: "01",
      currency: "USD",
    });
    expect(body.items).toEqual([
      {
        sku: "SKU-KG",
        description: "Queso fresco",
        quantity: 20000,
        unit_price: 15000,
        discount_amount: 0,
      },
    ]);
    expect(body.customer_id).toBeUndefined();

    await screen.findByText("Venta procesada");
    expect(onCompleted).toHaveBeenCalledTimes(1);
  });

  it("requires a customer with tax id for CCF and sends customer_id", async () => {
    vi.mocked(submitCheckout).mockResolvedValue({
      order_id: "ord-2",
      folio_number: 102,
      total_paid: 30000,
      control_number: "DTE-03-M001P001-000000000000102",
      status: "COMPLETED",
    } as never);
    vi.mocked(fetchCustomers).mockResolvedValue([
      {
        id: 42,
        legal_name: "ACME S.A. de C.V.",
        commercial_name: "ACME",
        tax_id: "0614-121024-101-9",
      },
    ] as never);

    render(
      <CheckoutDialog
        open
        items={items}
        total={total}
        onClose={vi.fn()}
        onCompleted={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /03 · Crédito Fiscal/ }));
    expect(screen.getByRole("button", { name: /Confirmar y Emitir/ })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Buscar cliente"), {
      target: { value: "ACME" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Buscar/ }));
    const result = await screen.findByText("ACME S.A. de C.V.");
    fireEvent.click(result);

    fireEvent.click(screen.getByRole("button", { name: /Confirmar y Emitir/ }));

    await waitFor(() => expect(submitCheckout).toHaveBeenCalledTimes(1));
    const body = vi.mocked(submitCheckout).mock.calls[0][0];
    expect(body.document_type).toBe("03");
    expect(body.customer_id).toBe("42");
  });
});

describe("CheckoutDialog — SPEC-WRTL16 sub-cent rounding", () => {
  it("shows $0.57 for a $0.50 taxable item and enables Confirmar y Emitir", async () => {
    vi.mocked(submitCheckout).mockResolvedValue({
      order_id: "ord-57",
      folio_number: 201,
      total_paid: 5700,
      control_number: "DTE-01-M001P001-000000000000201",
      status: "COMPLETED",
    } as never);

    const onCompleted = vi.fn();
    const fiftyCentItems: CartItem[] = [
      {
        sku: "SKU-050",
        name: "Producto $0.50",
        unitPrice: 5000,
        quantity: 10000,
        unitOfMeasure: "59",
        isWeighted: false,
        taxType: "TAXABLE",
      },
    ];

    // 5000 + 13% IVA = 5650 raw, must normalize to 5700 ($0.57) cents.
    render(
      <CheckoutDialog
        open
        items={fiftyCentItems}
        total={5650}
        onClose={vi.fn()}
        onCompleted={onCompleted}
      />,
    );

    expect(screen.getByTestId("pay-total")).toHaveTextContent("$0.57");
    expect(screen.getByTestId("pay-change")).toHaveTextContent("$0.00");

    const confirm = screen.getByRole("button", { name: /Confirmar y Emitir/ });
    expect(confirm).not.toBeDisabled();

    fireEvent.click(confirm);
    await waitFor(() => expect(submitCheckout).toHaveBeenCalledTimes(1));
    expect(onCompleted).toHaveBeenCalledTimes(1);
  });
});

describe("CheckoutDialog — SPEC-WRTL30 deferred DTE", () => {
  const order: Order = {
    id: "ord-wa-9",
    display_id: "#ORD-109",
    customer_name: "Carlos Ruiz",
    total_amount: 452000,
    order_type: "TAKEAWAY",
    source_channel: "WHATSAPP",
    payment_status: "UNPAID",
    status: "CONFIRMED",
    business_id: "b1",
  };

  const orderItems: OrderItem[] = [
    {
      sku: "SKU-1",
      name: "Camiseta",
      quantity: 10000,
      unit_price: 300000,
      line_total: 300000,
    },
    {
      sku: "SKU-2",
      name: "Servicio de impresión",
      quantity: 10000,
      unit_price: 152000,
      line_total: 152000,
    },
  ];

  it("submits a POS sale with document_type NONE and prints an internal ticket without DTE fields", async () => {
    vi.mocked(fetchTenantFiscalProfile).mockResolvedValue({
      countryCode: "SV",
      tradeName: "Mobi Retail",
      allowDeferredDte: true,
    });
    vi.mocked(submitCheckout).mockResolvedValue({
      order_id: "ord-none-1",
      folio_number: 301,
      total_paid: 30000,
      status: "COMPLETED",
    } as never);

    const onCompleted = vi.fn();
    render(
      <CheckoutDialog
        open
        items={items}
        total={total}
        onClose={vi.fn()}
        onCompleted={onCompleted}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: /Sin DTE · Ticket/ }));
    expect(screen.getByRole("button", { name: /Confirmar Cobro/ })).not.toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /Confirmar Cobro/ }));

    await waitFor(() => expect(submitCheckout).toHaveBeenCalledTimes(1));
    expect(vi.mocked(submitCheckout).mock.calls[0][0]).toMatchObject({
      emission_point: "M001",
      payment_method: "01",
      document_type: "NONE",
      currency: "USD",
    });

    await screen.findByText("Venta procesada");
    expect(screen.getByTestId("receipt-status")).toHaveTextContent("Pendiente de DTE");
    expect(screen.getByText("Ticket interno · Sin DTE")).toBeInTheDocument();
    expect(screen.queryByText("Número de Control")).not.toBeInTheDocument();
    expect(onCompleted).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Imprimir Ticket/i }));
    expect(
      await screen.findByText(/Ticket Interno · Sin DTE \(No Fiscal\)/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Documento interno · Pendiente de DTE/),
    ).toBeInTheDocument();
  });

  it("submits an order checkout with document_type NONE and shows the pending DTE badge", async () => {
    vi.mocked(fetchTenantFiscalProfile).mockResolvedValue({
      countryCode: "SV",
      tradeName: "Mobi Retail",
      allowDeferredDte: true,
    });
    vi.mocked(submitOrderCheckout).mockResolvedValue({
      order_id: "ord-wa-9",
      display_id: "#ORD-109",
      status: "COMPLETED",
      total_amount: "45.2000",
      total_paid: "45.2000",
      change_amount: "0.0000",
      folio_number: 109,
    } as never);

    const onCompleted = vi.fn();
    render(
      <CheckoutDialog
        open
        items={[]}
        total={0}
        activeOrder={order}
        orderItems={orderItems}
        onClose={vi.fn()}
        onCompleted={onCompleted}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: /Sin DTE · Ticket/ }));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar Cobro/ }));

    await waitFor(() => expect(submitOrderCheckout).toHaveBeenCalledTimes(1));
    const [orderId, payload, idempotencyKey] = vi.mocked(submitOrderCheckout).mock.calls[0];
    expect(orderId).toBe("ord-wa-9");
    expect(idempotencyKey).toBe("idem-test");
    expect(payload).toMatchObject({
      document_type: "NONE",
      emission_point: "M001",
    });

    await screen.findByText("Orden liquidada");
    expect(screen.getByTestId("receipt-status")).toHaveTextContent("Pendiente de DTE");
    expect(screen.getByText("Ticket interno · Sin DTE")).toBeInTheDocument();
    expect(onCompleted).toHaveBeenCalledTimes(1);
  });

  it("hides Sin DTE when allowDeferredDte is false", async () => {
    let resolveProfile!: (profile: TenantFiscalProfile | null) => void;
    vi.mocked(fetchTenantFiscalProfile).mockImplementation(
      () =>
        new Promise<TenantFiscalProfile | null>((resolve) => {
          resolveProfile = resolve;
        }),
    );

    render(
      <CheckoutDialog
        open
        items={items}
        total={total}
        onClose={vi.fn()}
        onCompleted={vi.fn()}
      />,
    );

    await act(async () => {
      resolveProfile({ countryCode: "SV", allowDeferredDte: false });
    });

    expect(
      screen.queryByRole("button", { name: /Sin DTE · Ticket/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /01 · Consumidor Final/ }),
    ).toBeInTheDocument();
  });
});
