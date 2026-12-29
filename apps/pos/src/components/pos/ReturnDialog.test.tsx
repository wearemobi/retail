import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ReturnDialog from "./ReturnDialog";
import { lookupSaleForReturn, submitPosReturn } from "../../lib/api";

vi.mock("../../lib/api", () => ({
  getCurrentEmissionPoint: () => "M001",
  resolveTenantId: () => "tenant_demo",
  newOrderIdempotencyKey: () => "idem-return-1",
  lookupSaleForReturn: vi.fn(),
  submitPosReturn: vi.fn(),
}));

vi.mock("../../store/auth", () => {
  const state = {
    token: "tok",
    tenantId: "tenant_demo",
    operatorId: "op-1",
    operatorName: "Cajero Demo",
    roles: [],
    expiresAtUnix: 0,
    businessId: "biz-1",
    login: vi.fn(),
    logout: vi.fn(),
    setBusinessId: vi.fn(),
  };
  const useAuthStore = (selector: (s: typeof state) => unknown) => selector(state);
  useAuthStore.getState = () => state;
  return { useAuthStore, storedBusinessId: () => "biz-1" };
});

const sale03 = {
  order_id: "order-1",
  display_id: "POS-001",
  folio: "105",
  document_type: "03",
  customer_name: "ACME",
  customer_tax_id: "0614-121024-101-9",
  payment_method: "CASH",
  total_amount: 11300,
  created_at: "2026-12-07T10:00:00Z",
  fiscal_document: { control_number: "DTE-03-M001P001-000000000000105" },
  items: [
    {
      sku: "SKU-1",
      description: "Producto A",
      quantity_sold: 20000,
      quantity_returned: 0,
      quantity_returnable: 20000,
      unit_price: 5000,
      line_total: 10000,
    },
  ],
};

const sale01 = {
  ...sale03,
  order_id: "order-2",
  document_type: "01",
  customer_name: "Consumidor Final",
  fiscal_document: { control_number: "DTE-01-M001P001-000000000000106" },
};

beforeEach(() => {
  vi.mocked(lookupSaleForReturn).mockReset();
  vi.mocked(submitPosReturn).mockReset();
});

afterEach(() => {
  cleanup();
});

describe("ReturnDialog (SPEC-WRTL21)", () => {
  it("busca venta por QR/folio y envía devolución idempotente", async () => {
    vi.mocked(lookupSaleForReturn).mockResolvedValue(sale03 as never);
    vi.mocked(submitPosReturn).mockResolvedValue({
      id: "ret-1",
      fiscal_action: "CREDIT_NOTE_05",
      refund_method: "CASH",
      total_refund: 5000,
      subtotal: 5000,
      tax_amount: 0,
      created_at: "2026-12-07T10:05:00Z",
      items: [{ sku: "SKU-1", description: "Producto A", quantity_returned: 10000, unit_price: 5000, line_total: 5000 }],
    } as never);

    const onCompleted = vi.fn();
    render(
      <ReturnDialog
        open
        onClose={vi.fn()}
        onCompleted={onCompleted}
        currentShiftOpen
        isOnline
      />,
    );

    fireEvent.change(
      screen.getByLabelText(/Folio, número de control, código de generación o URL QR/i),
      { target: { value: "https://admin.factura.gob.sv/consultaPublica?ambiente=00&codGen=ABC&fechaEmi=2026-12-07" } },
    );
    fireEvent.click(screen.getByRole("button", { name: /Buscar/i }));

    await waitFor(() => expect(lookupSaleForReturn).toHaveBeenCalledWith("ABC"));
    expect(await screen.findByText(/Producto A/)).toBeInTheDocument();

    // set quantity to 1.0000 (max is 2.0000)
    const qtyInput = screen.getByLabelText(/Cantidad a devolver de Producto A/i);
    fireEvent.change(qtyInput, { target: { value: "1" } });

    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "Producto dañado" } });
    fireEvent.click(screen.getByRole("button", { name: /Confirmar devolución/i }));

    await waitFor(() => expect(submitPosReturn).toHaveBeenCalledTimes(1));
    expect(submitPosReturn).toHaveBeenCalledWith(
      expect.objectContaining({
        original_order_id: "order-1",
        return_type: "PARTIAL",
        fiscal_action: "CREDIT_NOTE_05",
        refund_method: "CASH",
        reason: "Producto dañado",
        items: [
          expect.objectContaining({
            sku: "SKU-1",
            quantity_returned: 10000,
            disposition: "DAMAGED",
          }),
        ],
      }),
      "idem-return-1",
    );

    expect(await screen.findByText(/Devolución registrada/)).toBeInTheDocument();
    expect(screen.getByText(/Nota de Crédito 05/)).toBeInTheDocument();
    expect(onCompleted).toHaveBeenCalledTimes(1);
  });

  it("acota cantidades a quantity_returnable", async () => {
    vi.mocked(lookupSaleForReturn).mockResolvedValue({
      ...sale03,
      items: [{ ...sale03.items[0], quantity_returnable: 10000 }],
    } as never);

    render(<ReturnDialog open onClose={vi.fn()} onCompleted={vi.fn()} currentShiftOpen isOnline />);

    fireEvent.change(screen.getByLabelText(/Folio/i), { target: { value: "105" } });
    fireEvent.click(screen.getByRole("button", { name: /Buscar/i }));
    await screen.findByText(/Producto A/);

    const qtyInput = screen.getByLabelText(/Cantidad a devolver de Producto A/i) as HTMLInputElement;
    fireEvent.change(qtyInput, { target: { value: "9" } });
    // stepper clamps on change; value should not exceed max 1.0000
    expect(Number(qtyInput.value)).toBeLessThanOrEqual(1);
  });

  it("muestra aviso y preselecciona total para DTE 01 (invalidación total)", async () => {
    vi.mocked(lookupSaleForReturn).mockResolvedValue(sale01 as never);

    render(<ReturnDialog open onClose={vi.fn()} onCompleted={vi.fn()} currentShiftOpen isOnline />);

    fireEvent.change(screen.getByLabelText(/Folio/i), { target: { value: "106" } });
    fireEvent.click(screen.getByRole("button", { name: /Buscar/i }));

    expect(await screen.findByText(/Invalidación total requerida \(DTE 01\)/i)).toBeInTheDocument();
    const qtyInput = screen.getByLabelText(/Cantidad a devolver de Producto A/i) as HTMLInputElement;
    expect(qtyInput).toBeDisabled();
    expect(Number(qtyInput.value)).toBe(2);
  });

  it("bloquea confirmación CASH sin turno abierto y permite abrir caja", async () => {
    vi.mocked(lookupSaleForReturn).mockResolvedValue(sale03 as never);
    const onOpenShift = vi.fn();

    render(
      <ReturnDialog
        open
        onClose={vi.fn()}
        onCompleted={vi.fn()}
        currentShiftOpen={false}
        isOnline
        onOpenShift={onOpenShift}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Folio/i), { target: { value: "105" } });
    fireEvent.click(screen.getByRole("button", { name: /Buscar/i }));
    await screen.findByText(/Producto A/);

    const qtyInput = screen.getByLabelText(/Cantidad a devolver de Producto A/i);
    fireEvent.change(qtyInput, { target: { value: "1" } });

    expect(screen.getByText(/Se requiere turno abierto para reembolso en efectivo/i)).toBeInTheDocument();
    const cashAlert = screen
      .getByText(/Se requiere turno abierto para reembolso en efectivo/i)
      .closest('[role="alert"]');
    expect(cashAlert?.className).toContain("destructive");
    const confirm = screen.getByRole("button", { name: /Confirmar devolución/i });
    expect(confirm).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /Abrir caja/i }));
    expect(onOpenShift).toHaveBeenCalled();
  });

  it("sincroniza Motivo ↔ disposición por línea y permite override manual", async () => {
    vi.mocked(lookupSaleForReturn).mockResolvedValue(sale03 as never);

    render(<ReturnDialog open onClose={vi.fn()} onCompleted={vi.fn()} currentShiftOpen isOnline />);

    fireEvent.change(screen.getByLabelText(/Folio/i), { target: { value: "105" } });
    fireEvent.click(screen.getByRole("button", { name: /Buscar/i }));
    await screen.findByText(/Producto A/);

    const restockBtn = screen.getByRole("button", { name: "Reingresar a stock" });
    const damagedBtn = screen.getByRole("button", { name: "Dañado / Merma" });

    // Default reason is "Producto dañado" -> DAMAGED
    expect(damagedBtn).toHaveAttribute("aria-pressed", "true");
    expect(restockBtn).toHaveAttribute("aria-pressed", "false");

    // Switching reason to "Cliente desistió" -> RESTOCK
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "Cliente desistió" } });
    expect(restockBtn).toHaveAttribute("aria-pressed", "true");
    expect(damagedBtn).toHaveAttribute("aria-pressed", "false");

    // Manual override per line
    fireEvent.click(damagedBtn);
    expect(damagedBtn).toHaveAttribute("aria-pressed", "true");
  });

  it("oculta UUID crudo en encabezado de venta y prioriza control_number", async () => {
    const rawUuid = "1686faee-1234-4567-89ab-cdef01234567";
    vi.mocked(lookupSaleForReturn).mockResolvedValue({
      ...sale03,
      order_id: rawUuid,
      folio: rawUuid,
      display_id: rawUuid,
    } as never);

    render(<ReturnDialog open onClose={vi.fn()} onCompleted={vi.fn()} currentShiftOpen isOnline />);

    fireEvent.change(screen.getByLabelText(/Folio/i), { target: { value: "105" } });
    fireEvent.click(screen.getByRole("button", { name: /Buscar/i }));
    await screen.findByText(/Producto A/);

    expect(screen.queryByText(rawUuid)).not.toBeInTheDocument();
    expect(screen.getByText("DTE-03-M001P001-000000000000105")).toBeInTheDocument();
  });

  it("normaliza strings money.Money de wared a enteros 10^-4 y serializa de vuelta en unidades humanas", async () => {
    const actualApi = await vi.importActual<typeof import("../../lib/api")>("../../lib/api");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          order_id: "ord-1",
          subtotal: "60.0000",
          tax_total: "0.0000",
          total_amount: "60.0000",
          items: [
            {
              sku: "SKU-12",
              description: "Caja",
              quantity_sold: "12.0000",
              quantity_returned: "0.0000",
              quantity_returnable: "12.0000",
              unit_price: "5.0000",
              line_total: "60.0000",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const sale = await actualApi.lookupSaleForReturn("105");
    expect(sale.total_amount).toBe(600000);
    expect(sale.items?.[0]?.quantity_sold).toBe(120000);
    expect(sale.items?.[0]?.unit_price).toBe(50000);

    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: "ret-1",
          subtotal: "10.0000",
          tax_amount: "0.0000",
          total_refund: "10.0000",
          items: [{ sku: "SKU-12", quantity_returned: "2.0000", unit_price: "5.0000", line_total: "10.0000" }],
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );

    const rec = await actualApi.submitPosReturn(
      {
        original_order_id: "ord-1",
        return_type: "PARTIAL",
        fiscal_action: "CREDIT_NOTE_05",
        refund_method: "CASH",
        reason: "Producto dañado",
        items: [{ sku: "SKU-12", quantity_returned: 20000, unit_price: 50000, disposition: "DAMAGED" }],
      },
      "idem-1",
    );

    const [, init] = fetchSpy.mock.calls[1] ?? [];
    const sentBody = JSON.parse(String(init?.body));
    expect(sentBody.items[0].quantity_returned).toBe("2.0000");
    expect(sentBody.items[0].unit_price).toBe("5.0000");
    expect(rec.total_refund).toBe(100000);
    expect(rec.items?.[0]?.quantity_returned).toBe(20000);

    fetchSpy.mockRestore();
  });

  it("bloquea devoluciones de ventas con dte_status PENDING", async () => {
    vi.mocked(lookupSaleForReturn).mockResolvedValue({
      ...sale03,
      dte_status: "PENDING",
    } as never);

    render(<ReturnDialog open onClose={vi.fn()} onCompleted={vi.fn()} currentShiftOpen isOnline />);

    fireEvent.change(screen.getByLabelText(/Folio/i), { target: { value: "105" } });
    fireEvent.click(screen.getByRole("button", { name: /Buscar/i }));

    expect(await screen.findByText("Pendiente DTE")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Esta venta está pendiente de DTE. Emite o consolida el DTE desde Facturación antes de procesar una devolución.",
      ),
    ).toBeInTheDocument();
    const confirm = screen.getByRole("button", { name: /Confirmar devolución/i });
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(submitPosReturn).not.toHaveBeenCalled();
  });

  it("bloquea devoluciones de ventas con document_type NONE", async () => {
    vi.mocked(lookupSaleForReturn).mockResolvedValue({
      ...sale03,
      document_type: "NONE",
      fiscal_document: undefined,
    } as never);

    render(<ReturnDialog open onClose={vi.fn()} onCompleted={vi.fn()} currentShiftOpen isOnline />);

    fireEvent.change(screen.getByLabelText(/Folio/i), { target: { value: "107" } });
    fireEvent.click(screen.getByRole("button", { name: /Buscar/i }));

    expect(await screen.findByText("Pendiente DTE")).toBeInTheDocument();
    expect(screen.getByText("Sin DTE")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Esta venta está pendiente de DTE. Emite o consolida el DTE desde Facturación antes de procesar una devolución.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Confirmar devolución/i })).toBeDisabled();
  });
});
