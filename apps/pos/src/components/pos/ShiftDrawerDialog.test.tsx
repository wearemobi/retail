import { useMemo } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import {
  ShiftDrawerDialog as SdkShiftDrawerDialog,
  type ShiftApiAdapter,
  type ShiftOperator,
} from "@wearemobi/pay/shift";
import { ThermalReceiptPrint } from "@wearemobi/pay/print";

const shiftApi = vi.hoisted(() => ({
  fetchCurrentShift: vi.fn(),
  fetchShiftReport: vi.fn(),
  fetchTenantFiscalProfile: vi.fn(),
  openShift: vi.fn(),
  recordShiftMovement: vi.fn(),
  closeShift: vi.fn(),
  getShiftSettings: vi.fn(),
  getCurrentShiftByPoint: vi.fn(),
  handoffShift: vi.fn(),
  fetchCashiers: vi.fn(),
}));

const authState = vi.hoisted(() => ({
  roles: ["MANAGER"] as string[],
  logout: vi.fn(),
}));

const operator: ShiftOperator = { id: "op1", name: "Alice", businessId: "b1" };

function ShiftDrawerDialog({
  open,
  onClose,
  onShiftChange,
  onShiftOpened,
}: {
  open: boolean;
  onClose: () => void;
  onShiftChange?: Parameters<typeof SdkShiftDrawerDialog>[0]["onShiftChange"];
  onShiftOpened?: (info: { emissionPoint: string; openingCash: number }) => void;
}) {
  const api = useMemo<ShiftApiAdapter>(
    () => ({
      ...(shiftApi as unknown as ShiftApiAdapter),
      openShift: async (input) => {
        const created = await shiftApi.openShift(input);
        onShiftOpened?.({
          emissionPoint: input.emission_point ?? "M001",
          openingCash: input.opening_cash,
        });
        onClose();
        return created;
      },
      recordShiftMovement: async (shiftId, input) => {
        try {
          return await shiftApi.recordShiftMovement(shiftId, input);
        } catch (error) {
          const { type } = (error ?? {}) as { type?: string };
          if (type?.endsWith("/reference-required")) {
            throw new Error(
              "Agrega el comprobante o referencia para registrar una salida de caja.",
            );
          }
          throw error;
        }
      },
    }),
    [onShiftOpened, onClose],
  );

  return (
    <SdkShiftDrawerDialog
      open={open}
      onClose={onClose}
      api={api}
      operator={operator}
      roles={authState.roles}
      emissionPoint="M001"
      onShiftChange={onShiftChange}
      onLogout={authState.logout}
    />
  );
}

const openShift = {
  id: "shift-1",
  status: "OPEN" as const,
  opening_cash: 100000,
  cash_sales: 50000,
  cash_in: 20000,
  cash_out: 10000,
  expected_cash: 160000,
};

describe("ShiftDrawerDialog (SPEC-WRTL4)", () => {
  beforeEach(() => {
    authState.roles = ["MANAGER"];
    shiftApi.fetchCurrentShift.mockReset();
    shiftApi.fetchShiftReport.mockReset();
    shiftApi.fetchTenantFiscalProfile.mockReset();
    shiftApi.fetchTenantFiscalProfile.mockResolvedValue(null);
    shiftApi.openShift.mockReset();
    shiftApi.recordShiftMovement.mockReset();
    shiftApi.closeShift.mockReset();
    shiftApi.getShiftSettings.mockReset();
    shiftApi.getShiftSettings.mockResolvedValue({
      tenant_id: "t1",
      emission_point: "M001",
      mode: "PARALLEL",
    });
    shiftApi.getCurrentShiftByPoint.mockReset();
    shiftApi.getCurrentShiftByPoint.mockResolvedValue(null);
    shiftApi.handoffShift.mockReset();
    shiftApi.fetchCashiers.mockReset();
    shiftApi.fetchCashiers.mockResolvedValue([]);
    authState.logout.mockReset();
    shiftApi.fetchCurrentShift.mockResolvedValue(null);
    shiftApi.fetchShiftReport.mockResolvedValue({ shift: openShift, movements: [], movement_count: 0 });
  });
  afterEach(() => cleanup());

  it("opens a shift with 10^-4 scaled opening cash, closes automatically and notifies (SPEC-WRTL17)", async () => {
    shiftApi.openShift.mockResolvedValue({ ...openShift, opening_cash: 150000 });
    shiftApi.fetchCurrentShift.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...openShift, opening_cash: 150000 });
    const onClose = vi.fn();
    const onShiftOpened = vi.fn();

    render(<ShiftDrawerDialog open onClose={onClose} onShiftOpened={onShiftOpened} />);

    expect(screen.queryByText(/Tenant t1/i)).not.toBeInTheDocument();
    const input = await screen.findByLabelText(/Fondo inicial/i);
    // Rejects non-numeric letters
    fireEvent.change(input, { target: { value: "abc15.00xyz" } });
    expect((input as HTMLInputElement).value).toBe("15.00");
    fireEvent.click(screen.getByRole("button", { name: /Abrir caja/i }));

    await waitFor(() => expect(shiftApi.openShift).toHaveBeenCalled());
    expect(shiftApi.openShift.mock.calls[0][0]).toMatchObject({
      operator_id: "op1",
      opening_cash: 150000,
      emission_point: "M001",
    });
    expect(onShiftOpened).toHaveBeenCalledWith({ emissionPoint: "M001", openingCash: 150000 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("registers CASH_IN movement in 10^-4 scale with Spanish labels", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);
    shiftApi.recordShiftMovement.mockResolvedValue({ shift: openShift, movement: { id: "m1" } });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Caja chica y Movimientos/i }));
    await screen.findByText(/Movimiento de caja chica/i);
    expect(screen.getByText("Abierto")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Entrada" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salida" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Monto \(USD\)/i), { target: { value: "2.50" } });
    fireEvent.change(screen.getByLabelText(/Razón/i), { target: { value: "Cambio" } });
    fireEvent.click(screen.getByRole("button", { name: /Registrar movimiento/i }));

    await waitFor(() => expect(shiftApi.recordShiftMovement).toHaveBeenCalled());
    expect(shiftApi.recordShiftMovement).toHaveBeenCalledWith(
      "shift-1",
      expect.objectContaining({ movement_type: "CASH_IN", amount: 25000, reason: "Cambio" }),
    );
  });

  it("closes shift Z and shows difference", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);
    shiftApi.closeShift.mockResolvedValue({
      shift: { ...openShift, status: "CLOSED", counted_cash: 155000, difference_cash: -5000, expected_cash: 160000, z_folio: 21 },
      report: { shift: { ...openShift, status: "CLOSED", counted_cash: 155000, difference_cash: -5000, expected_cash: 160000 }, movements: [] },
    });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Cierre Definitivo Z/i }));
    await screen.findByRole("button", { name: /Cerrar turno \(Z\)/i });

    fireEvent.change(screen.getByLabelText(/Efectivo contado/i), { target: { value: "15.50" } });
    fireEvent.change(screen.getByLabelText(/Motivo de diferencia/i), { target: { value: "faltante de cambio" } });
    fireEvent.click(screen.getByRole("button", { name: /Cerrar turno \(Z\)/i }));

    await waitFor(() => expect(shiftApi.closeShift).toHaveBeenCalled());
    expect(shiftApi.closeShift).toHaveBeenCalledWith("shift-1", {
      counted_cash: 155000,
      difference_reason: "faltante de cambio",
    });
    expect(await screen.findByText(/Faltante/i)).toBeInTheDocument();
    expect(screen.getByText("Z-000021")).toBeInTheDocument();
  });

  it("hides the Z close action from CASHIER and shows it to MANAGER (SPEC-WRTL23)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);

    authState.roles = ["CASHIER"];
    const { unmount } = render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    expect(screen.getByRole("button", { name: /Caja chica y Movimientos/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Cierre Definitivo Z/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Cerrar turno \(Z\)/i })).not.toBeInTheDocument();
    unmount();

    authState.roles = ["MANAGER"];
    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    expect(await screen.findByRole("button", { name: /Cierre Definitivo Z/i })).toBeInTheDocument();
  });

  it("requires a difference reason of at least 4 characters before closing (SPEC-WRTL23)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);
    shiftApi.closeShift.mockResolvedValue({
      shift: { ...openShift, status: "CLOSED", counted_cash: 155000, difference_cash: -5000 },
      report: { shift: { ...openShift, status: "CLOSED" }, movements: [] },
    });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Cierre Definitivo Z/i }));
    await screen.findByRole("button", { name: /Cerrar turno \(Z\)/i });

    fireEvent.change(screen.getByLabelText(/Efectivo contado/i), { target: { value: "15.50" } });
    const reason = await screen.findByLabelText(/Motivo de diferencia/i);
    const closeButton = screen.getByRole("button", { name: /Cerrar turno \(Z\)/i });
    expect(reason).toHaveAttribute("aria-invalid", "true");
    expect(closeButton).toBeDisabled();

    fireEvent.change(reason, { target: { value: "abc" } });
    expect(closeButton).toBeDisabled();

    fireEvent.change(reason, { target: { value: "faltante" } });
    expect(reason).toHaveAttribute("aria-invalid", "false");
    expect(closeButton).toBeEnabled();
  });

  it("closes a balanced shift without asking for a reason (SPEC-WRTL23)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);
    shiftApi.closeShift.mockResolvedValue({
      shift: { ...openShift, status: "CLOSED", counted_cash: 160000, difference_cash: 0 },
      report: { shift: { ...openShift, status: "CLOSED" }, movements: [] },
    });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Cierre Definitivo Z/i }));
    await screen.findByRole("button", { name: /Cerrar turno \(Z\)/i });

    fireEvent.change(screen.getByLabelText(/Efectivo contado/i), { target: { value: "16.00" } });
    expect(screen.queryByLabelText(/Motivo de diferencia/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Cerrar turno \(Z\)/i }));

    await waitFor(() => expect(shiftApi.closeShift).toHaveBeenCalled());
    expect(shiftApi.closeShift).toHaveBeenCalledWith("shift-1", {
      counted_cash: 160000,
      difference_reason: undefined,
    });
  });

  it("shows an actionable message when the backend rejects the close with 403 (SPEC-WRTL23)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);
    shiftApi.closeShift.mockRejectedValue(Object.assign(new Error("Forbidden"), { status: 403 }));

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Cierre Definitivo Z/i }));
    await screen.findByRole("button", { name: /Cerrar turno \(Z\)/i });

    fireEvent.change(screen.getByLabelText(/Efectivo contado/i), { target: { value: "16.00" } });
    fireEvent.click(screen.getByRole("button", { name: /Cerrar turno \(Z\)/i }));

    expect(await screen.findByText(/Solo un gerente o administrador puede cerrar el turno/i)).toBeInTheDocument();
    expect(screen.queryByText(/^Forbidden$/)).not.toBeInTheDocument();
  });

  it("requires a reference for CASH_OUT movements (SPEC-WRTL23)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);
    shiftApi.recordShiftMovement.mockResolvedValue({ shift: openShift, movement: { id: "m1" } });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Caja chica y Movimientos/i }));
    await screen.findByText(/Movimiento de caja chica/i);

    fireEvent.click(screen.getByRole("button", { name: "Salida" }));
    fireEvent.change(screen.getByLabelText(/Monto \(USD\)/i), { target: { value: "2.50" } });
    fireEvent.change(screen.getByLabelText(/Razón/i), { target: { value: "Pago proveedor" } });

    const submit = screen.getByRole("button", { name: /Registrar movimiento/i });
    const reference = screen.getByLabelText(/Comprobante \/ referencia/i);
    expect(reference).toHaveAttribute("aria-invalid", "true");
    expect(submit).toBeDisabled();

    fireEvent.change(reference, { target: { value: "REC-001" } });
    expect(reference).toHaveAttribute("aria-invalid", "false");
    expect(submit).toBeEnabled();
    fireEvent.click(submit);

    await waitFor(() => expect(shiftApi.recordShiftMovement).toHaveBeenCalled());
    expect(shiftApi.recordShiftMovement).toHaveBeenCalledWith(
      "shift-1",
      expect.objectContaining({ movement_type: "CASH_OUT", amount: 25000, reference: "REC-001" }),
    );
  });

  it("maps the backend reference-required problem to an actionable message (SPEC-WRTL23)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);
    shiftApi.recordShiftMovement.mockRejectedValue(
      Object.assign(new Error("Unprocessable Entity"), {
        status: 422,
        type: "https://wearemobi.com/errors/reference-required",
      }),
    );

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Caja chica y Movimientos/i }));
    await screen.findByText(/Movimiento de caja chica/i);

    fireEvent.click(screen.getByRole("button", { name: "Salida" }));
    fireEvent.change(screen.getByLabelText(/Monto \(USD\)/i), { target: { value: "2.50" } });
    fireEvent.change(screen.getByLabelText(/Razón/i), { target: { value: "Pago proveedor" } });
    fireEvent.change(screen.getByLabelText(/Comprobante \/ referencia/i), { target: { value: "REC-001" } });
    fireEvent.click(screen.getByRole("button", { name: /Registrar movimiento/i }));

    expect(await screen.findByText(/Agrega el comprobante o referencia/i)).toBeInTheDocument();
  });

  // Regression: wearemobi/retail#57 (TC-FIN-016)
  it("closes a sub-cent difference without a reason and shows $0.00 (SPEC-WRTL24)", async () => {
    const expectedShift = { ...openShift, expected_cash: 156565 };
    shiftApi.fetchCurrentShift.mockResolvedValue(expectedShift);
    shiftApi.fetchShiftReport.mockResolvedValue({
      shift: expectedShift,
      movements: [],
      movement_count: 0,
    });
    shiftApi.closeShift.mockResolvedValue({
      shift: { ...openShift, status: "CLOSED", counted_cash: 156600, difference_cash: 35, expected_cash: 156565 },
      report: { shift: { ...openShift, status: "CLOSED" }, movements: [] },
    });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Cierre Definitivo Z/i }));
    await screen.findByRole("button", { name: /Cerrar turno \(Z\)/i });

    fireEvent.change(screen.getByLabelText(/Efectivo contado/i), { target: { value: "15.00" } });
    expect(screen.queryByText(/Residuo sub-centavo/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Motivo de diferencia/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Efectivo contado/i), { target: { value: "15.66" } });

    expect(screen.queryByLabelText(/Motivo de diferencia/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Diferencia:/).closest("p")).toHaveTextContent("$0.00");
    expect(screen.getByText(/Residuo sub-centavo/i)).toBeInTheDocument();
    const closeButton = screen.getByRole("button", { name: /Cerrar turno \(Z\)/i });
    expect(closeButton).toBeEnabled();

    fireEvent.click(closeButton);
    await waitFor(() => expect(shiftApi.closeShift).toHaveBeenCalled());
    expect(shiftApi.closeShift).toHaveBeenCalledWith("shift-1", { counted_cash: 156600, difference_reason: undefined });
    expect(await screen.findByText("Cuadrado")).toBeInTheDocument();
  });

  // Regression: wearemobi/retail#57 (TC-FIN-016)
  it("shows Cuadrado and $0.00 in post-close summary for negative sub-cent residue (SPEC-WRTL24)", async () => {
    const expectedShift = { ...openShift, expected_cash: 156604 };
    shiftApi.fetchCurrentShift.mockResolvedValue(expectedShift);
    shiftApi.fetchShiftReport.mockResolvedValue({
      shift: expectedShift,
      movements: [],
      movement_count: 0,
    });
    shiftApi.closeShift.mockResolvedValue({
      shift: { ...openShift, status: "CLOSED", counted_cash: 156600, difference_cash: -4, expected_cash: 156604 },
      report: { shift: { ...openShift, status: "CLOSED" }, movements: [] },
    });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Cierre Definitivo Z/i }));
    await screen.findByRole("button", { name: /Cerrar turno \(Z\)/i });

    fireEvent.change(screen.getByLabelText(/Efectivo contado/i), { target: { value: "15.66" } });
    fireEvent.click(screen.getByRole("button", { name: /Cerrar turno \(Z\)/i }));

    expect(await screen.findByText("Cuadrado")).toBeInTheDocument();
    expect(screen.queryByText("Faltante")).not.toBeInTheDocument();
    expect(screen.queryByText("-$0.00")).not.toBeInTheDocument();
    expect(screen.getByText("$0.00")).toBeInTheDocument();
  });

  it("requires a reason for a one-cent difference (SPEC-WRTL24)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);
    shiftApi.fetchShiftReport.mockResolvedValue({
      shift: openShift,
      movements: [],
      movement_count: 0,
    });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Cierre Definitivo Z/i }));
    await screen.findByRole("button", { name: /Cerrar turno \(Z\)/i });

    fireEvent.change(screen.getByLabelText(/Efectivo contado/i), { target: { value: "16.01" } });

    expect(screen.getByText(/Diferencia:/).closest("p")).toHaveTextContent("$0.01");
    const reason = await screen.findByLabelText(/Motivo de diferencia/i);
    const closeButton = screen.getByRole("button", { name: /Cerrar turno \(Z\)/i });
    expect(closeButton).toBeDisabled();

    fireEvent.change(reason, { target: { value: "redondeo" } });
    expect(closeButton).toBeEnabled();
  });

  it("maps a backend difference-reason-required rejection to an actionable message (SPEC-WRTL24)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue({ ...openShift, expected_cash: 156565 });
    shiftApi.fetchShiftReport.mockResolvedValue({
      shift: { ...openShift, expected_cash: 156565 },
      movements: [],
      movement_count: 0,
    });
    shiftApi.closeShift.mockRejectedValueOnce(
      Object.assign(new Error("Unprocessable Entity"), {
        status: 422,
        type: "https://wearemobi.com/errors/difference-reason-required",
      }),
    );

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Cierre Definitivo Z/i }));
    await screen.findByRole("button", { name: /Cerrar turno \(Z\)/i });

    fireEvent.change(screen.getByLabelText(/Efectivo contado/i), { target: { value: "15.66" } });
    fireEvent.click(screen.getByRole("button", { name: /Cerrar turno \(Z\)/i }));

    expect(await screen.findByText(/Indica el motivo de la diferencia/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Cerrar turno \(Z\)/i })).toBeInTheDocument();
  });
});

describe("ShiftDrawerDialog (SPEC-WRTL25)", () => {
  const enrichedShift = {
    ...openShift,
    operator_name: "Alice",
    emission_point: "M001",
    opened_at: "2026-12-18T14:30:00Z",
    cash_sales: 324000,
    card_sales: 189000,
    transfer_sales: 41000,
    total_sales: 554000,
    cash_in: 20000,
    cash_out: 5000,
    expected_cash: 389000,
  };

  const enrichedReport = {
    shift: enrichedShift,
    movements: [],
    movement_count: 6,
    generated_at: "2026-12-18T15:04:05Z",
    breakdown: [
      { movement_type: "SALE_CASH", count: 2, amount: 324000 },
      { movement_type: "SALE_CARD", count: 1, amount: 189000 },
      { movement_type: "SALE_TRANSFER", count: 1, amount: 41000 },
      { movement_type: "CASH_IN", count: 1, amount: 20000 },
      { movement_type: "CASH_OUT", count: 1, amount: 5000 },
    ],
    sale_count: 4,
  };

  beforeEach(() => {
    authState.roles = ["MANAGER"];
    shiftApi.fetchCurrentShift.mockReset();
    shiftApi.fetchShiftReport.mockReset();
    shiftApi.fetchTenantFiscalProfile.mockReset();
    shiftApi.fetchTenantFiscalProfile.mockResolvedValue(null);
    shiftApi.closeShift.mockReset();
    shiftApi.getShiftSettings.mockReset();
    shiftApi.getShiftSettings.mockResolvedValue({
      tenant_id: "t1",
      emission_point: "M001",
      mode: "PARALLEL",
    });
    shiftApi.getCurrentShiftByPoint.mockReset();
    shiftApi.getCurrentShiftByPoint.mockResolvedValue(null);
    shiftApi.handoffShift.mockReset();
    shiftApi.fetchCashiers.mockReset();
    shiftApi.fetchCashiers.mockResolvedValue([]);
    authState.logout.mockReset();
  });
  afterEach(() => cleanup());

  it("shows enriched X totals, metadata and server breakdown (SPEC-WRTL25)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(enrichedShift);
    shiftApi.fetchShiftReport.mockResolvedValue(enrichedReport);

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);

    expect(await screen.findByText(/Desglose por tipo/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Detalles del turno/i })).toBeInTheDocument();
    for (const label of [
      "Fondo inicial",
      "Ventas efectivo",
      "Ventas tarjeta",
      "Ventas transferencia",
      "Total ventas",
      "Entradas",
      "Salidas",
      "Efectivo esperado",
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText(/Ventas: 4/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Desglose por tipo/i }));
    const table = screen.getByRole("table");
    expect(within(table).getByText("Venta efectivo").closest("tr")).toHaveTextContent("2");
    expect(within(table).getByText("Venta efectivo").closest("tr")).toHaveTextContent("$32.40");
    expect(within(table).getByText("Venta tarjeta").closest("tr")).toHaveTextContent("$18.90");
    expect(within(table).getByText("Venta transferencia").closest("tr")).toHaveTextContent("$4.10");
    expect(within(table).getByText("Entrada").closest("tr")).toHaveTextContent("$2.00");
    expect(within(table).getByText("Salida").closest("tr")).toHaveTextContent("$0.50");
  });

  it("computes breakdown and sale_count from movements when backend omits them (SPEC-WRTL25 fallback)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);
    shiftApi.fetchShiftReport.mockResolvedValue({
      shift: openShift,
      movement_count: 4,
      movements: [
        { id: "m1", movement_type: "SALE_CASH", amount: 10000, reason: "venta" },
        { id: "m2", movement_type: "SALE_CASH", amount: 10000, reason: "venta" },
        { id: "m3", movement_type: "SALE_CARD", amount: 5000, reason: "venta" },
        { id: "m4", movement_type: "CASH_IN", amount: 2000, reason: "cambio" },
      ],
    });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);

    expect(await screen.findByText(/Ventas: 3/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Desglose por tipo/i }));
    const table = screen.getByRole("table");
    expect(within(table).getByText("Venta efectivo").closest("tr")).toHaveTextContent("2");
    expect(within(table).getByText("Venta efectivo").closest("tr")).toHaveTextContent("$2.00");
    expect(within(table).getByText("Venta tarjeta").closest("tr")).toHaveTextContent("1");
    expect(within(table).getByText("Venta tarjeta").closest("tr")).toHaveTextContent("$0.50");
    expect(within(table).getByText("Entrada").closest("tr")).toHaveTextContent("$0.20");
  });

  it("shows local control difference without closing or persisting (SPEC-WRTL25)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);
    shiftApi.fetchShiftReport.mockResolvedValue({ shift: openShift, movements: [], movement_count: 0 });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    await screen.findByText(/Conteo de control X/i);

    expect(screen.getByText(/Control local: no cierra el turno ni se guarda/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Conteo de control \(USD\)/i), { target: { value: "15.00" } });
    expect(screen.getByText(/Diferencia local:/i)).toBeInTheDocument();
    expect(screen.getByText("-$1.00")).toBeInTheDocument();
    expect(shiftApi.closeShift).not.toHaveBeenCalled();
    expect(screen.getByText("Abierto")).toBeInTheDocument();
  });

  it("distinguishes supervisor Z route from signed X handover route (SPEC-WRTL25)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);
    shiftApi.fetchShiftReport.mockResolvedValue({ shift: openShift, movements: [], movement_count: 0 });

    const { unmount } = render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    expect(await screen.findByText(/Ruta con supervisor/i)).toBeInTheDocument();
    expect(screen.getByText(/Ruta sin supervisor/i)).toBeInTheDocument();
    expect(screen.getByText(/Corte X de entrega/i)).toBeInTheDocument();
    expect(screen.getByText(/un supervisor debe cerrar el Z/i)).toBeInTheDocument();
    unmount();

    authState.roles = ["CASHIER"];
    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    expect(screen.queryByRole("button", { name: /Cierre Definitivo Z/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    expect(await screen.findByText(/Ruta con supervisor/i)).toBeInTheDocument();
    expect(screen.getByText(/Corte X de entrega/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Cerrar turno \(Z\)/i })).not.toBeInTheDocument();
  });

  it("prints the X ticket with control legend, signatures and width selector (SPEC-WRTL25)", async () => {
    shiftApi.fetchTenantFiscalProfile.mockResolvedValue({
      countryCode: "SV",
      tradeName: "Café Mobi",
      legalName: "Mobi S.A. de C.V.",
    });
    shiftApi.fetchCurrentShift.mockResolvedValue(enrichedShift);
    shiftApi.fetchShiftReport.mockResolvedValue(enrichedReport);

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Reporte X/i }));

    expect(await screen.findByText("CORTE X (CONTROL)")).toBeInTheDocument();
    expect(await screen.findByText("M.O.B.I. Payments")).toBeInTheDocument();
    expect(screen.getByText("DOCUMENTO DE CONTROL — NO CIERRA TURNO")).toBeInTheDocument();
    expect(screen.getByText(/^Entregó:/i)).toBeInTheDocument();
    expect(screen.getByText(/^Recibió:/i)).toBeInTheDocument();
    expect(screen.getByText(/^Supervisor:/i)).toBeInTheDocument();
    expect(screen.getByText("Venta efectivo x2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Imprimir Corte X/i })).toBeInTheDocument();

    const width80 = screen.getByRole("button", { name: "80mm" });
    const width58 = screen.getByRole("button", { name: "58mm" });
    expect(width80).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(width58);
    expect(width58).toHaveAttribute("aria-pressed", "true");
    expect(width80).toHaveAttribute("aria-pressed", "false");
  });

  it("prints the Z ticket with definitive legend, folio and width selector (SPEC-WRTL25)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(enrichedShift);
    shiftApi.fetchShiftReport.mockResolvedValue(enrichedReport);
    shiftApi.closeShift.mockResolvedValue({
      shift: {
        ...enrichedShift,
        status: "CLOSED",
        counted_cash: 384000,
        difference_cash: -5000,
        difference_reason: "faltante de cambio",
        z_folio: 21,
        closed_at: "2026-12-18T15:10:00Z",
      },
      report: {
        ...enrichedReport,
        shift: { ...enrichedShift, status: "CLOSED", z_folio: 21 },
        generated_at: "2026-12-18T15:10:00Z",
      },
    });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Cierre Definitivo Z/i }));
    await screen.findByRole("button", { name: /Cerrar turno \(Z\)/i });
    fireEvent.change(screen.getByLabelText(/Efectivo contado/i), { target: { value: "38.40" } });
    fireEvent.change(screen.getByLabelText(/Motivo de diferencia/i), { target: { value: "faltante de cambio" } });
    fireEvent.click(screen.getByRole("button", { name: /Cerrar turno \(Z\)/i }));
    await waitFor(() => expect(shiftApi.closeShift).toHaveBeenCalled());

    fireEvent.click(await screen.findByRole("button", { name: /Ver ticket Z/i }));
    expect(await screen.findByText("CIERRE Z (DEFINITIVO)")).toBeInTheDocument();
    expect(screen.getByText("CIERRE DEFINITIVO")).toBeInTheDocument();
    expect(screen.getAllByText(/Folio Z: Z-000021/i).length).toBeGreaterThan(0);
    expect(screen.getByText("Venta efectivo x2")).toBeInTheDocument();

    const width58 = screen.getByRole("button", { name: "58mm" });
    fireEvent.click(width58);
    expect(width58).toHaveAttribute("aria-pressed", "true");

    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    fireEvent.click(screen.getByRole("button", { name: /Imprimir Corte Z/i }));
    expect(printSpy).toHaveBeenCalledTimes(1);
    printSpy.mockRestore();
  });

  it("rounds negative sub-cent Z difference to $0.00 in printed Z ticket (never -$0.00)", async () => {
    const subCentShift = { ...enrichedShift, expected_cash: 156604 };
    shiftApi.fetchCurrentShift.mockResolvedValue(subCentShift);
    shiftApi.fetchShiftReport.mockResolvedValue({ ...enrichedReport, shift: subCentShift });
    shiftApi.closeShift.mockResolvedValue({
      shift: {
        ...subCentShift,
        status: "CLOSED",
        counted_cash: 156600,
        difference_cash: -4,
        z_folio: 22,
        closed_at: "2026-12-18T15:15:00Z",
      },
      report: {
        ...enrichedReport,
        shift: { ...subCentShift, status: "CLOSED", counted_cash: 156600, difference_cash: -4, z_folio: 22 },
        generated_at: "2026-12-18T15:15:00Z",
      },
    });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Cierre Definitivo Z/i }));
    await screen.findByRole("button", { name: /Cerrar turno \(Z\)/i });
    fireEvent.change(screen.getByLabelText(/Efectivo contado/i), { target: { value: "15.66" } });
    fireEvent.click(screen.getByRole("button", { name: /Cerrar turno \(Z\)/i }));
    await waitFor(() => expect(shiftApi.closeShift).toHaveBeenCalled());

    fireEvent.click(await screen.findByRole("button", { name: /Ver ticket Z/i }));
    const article = await screen.findByText("CIERRE Z (DEFINITIVO)");
    const ticket = article.closest("article");
    expect(ticket?.textContent).toContain("Diferencia");
    expect(ticket?.textContent).toContain("$0.00");
    expect(ticket?.textContent).not.toContain("-$0.00");
  });

  it("excludes LATE_SALE from fallback sale count and propagates local X count to X ticket", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(enrichedShift);
    shiftApi.fetchShiftReport.mockResolvedValue({
      shift: enrichedShift,
      movement_count: 3,
      movements: [
        { id: "m1", movement_type: "SALE_CASH", amount: 100000, reason: "venta", created_at: "2026-12-18T09:00:00Z" },
        { id: "m2", movement_type: "LATE_SALE", amount: 50000, reason: "tardia", created_at: "2026-12-18T09:05:00Z" },
        { id: "m3", movement_type: "CASH_IN", amount: 10000, reason: "fondo", created_at: "2026-12-18T09:10:00Z" },
      ],
    });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    expect(await screen.findByText(/Ventas: 1/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    fireEvent.change(screen.getByLabelText(/Conteo de control \(USD\)/i), {
      target: { value: "40.00" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Volver/i }));
    fireEvent.click(screen.getByRole("button", { name: /Reporte X/i }));
    const heading = await screen.findByText("CORTE X (CONTROL)");
    const ticket = heading.closest("article");
    expect(ticket?.textContent).toContain("Efectivo contado");
    expect(ticket?.textContent).toContain("$40.00");
    expect(ticket?.textContent).toContain("Diferencia");
    expect(ticket?.textContent).toContain("$1.10");
  });
});

describe("ShiftDrawerDialog (SPEC-WRTL26)", () => {
  beforeEach(() => {
    authState.roles = ["MANAGER"];
    authState.logout.mockReset();
    shiftApi.fetchCurrentShift.mockReset();
    shiftApi.fetchShiftReport.mockReset();
    shiftApi.fetchTenantFiscalProfile.mockReset();
    shiftApi.fetchTenantFiscalProfile.mockResolvedValue(null);
    shiftApi.getShiftSettings.mockReset();
    shiftApi.getShiftSettings.mockResolvedValue({
      tenant_id: "t1",
      emission_point: "M001",
      mode: "PARALLEL",
    });
    shiftApi.getCurrentShiftByPoint.mockReset();
    shiftApi.getCurrentShiftByPoint.mockResolvedValue(null);
    shiftApi.handoffShift.mockReset();
    shiftApi.fetchCashiers.mockReset();
    shiftApi.fetchCashiers.mockResolvedValue([]);
    shiftApi.fetchShiftReport.mockResolvedValue({ shift: openShift, movements: [], movement_count: 0 });
  });
  afterEach(() => cleanup());

  it("shows PARALLEL badge and banner without handoff action", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: /Detalles del turno/i }));
    const badge = await screen.findByTestId("shift-mode-badge");
    await waitFor(() => expect(badge).toHaveAttribute("data-mode", "PARALLEL"));
    expect(badge).toHaveTextContent("Paralelo");
    expect(
      await screen.findByText(
        "Varios operadores pueden vender en paralelo; cada turno es independiente.",
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Volver/i }));
    expect(screen.queryByRole("button", { name: "Cambiar turno" })).not.toBeInTheDocument();
    expect(screen.queryByText(/^Cambio de turno$/)).not.toBeInTheDocument();
  });

  it("shows Secuencial badge and Cambiar turno only to MANAGER, loading the point shift", async () => {
    shiftApi.getShiftSettings.mockResolvedValue({
      tenant_id: "t1",
      emission_point: "M001",
      mode: "SEQUENTIAL",
    });
    shiftApi.getCurrentShiftByPoint.mockResolvedValue(openShift);
    shiftApi.fetchShiftReport.mockResolvedValue({ shift: openShift, movements: [], movement_count: 0 });

    const { unmount } = render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Detalles del turno/i }));
    const badge = await screen.findByTestId("shift-mode-badge");
    await waitFor(() => expect(badge).toHaveAttribute("data-mode", "SEQUENTIAL"));
    expect(badge).toHaveTextContent("Secuencial");
    fireEvent.click(screen.getByRole("button", { name: /Volver/i }));
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    expect(await screen.findByRole("button", { name: "Cambiar turno" })).toBeInTheDocument();
    await waitFor(() => expect(shiftApi.getCurrentShiftByPoint).toHaveBeenCalledWith("M001"));
    expect(shiftApi.fetchCurrentShift).not.toHaveBeenCalled();
    expect(
      screen.queryByText(
        "Varios operadores pueden vender en paralelo; cada turno es independiente.",
      ),
    ).not.toBeInTheDocument();
    unmount();

    authState.roles = ["CASHIER"];
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);
    shiftApi.getCurrentShiftByPoint.mockClear();
    shiftApi.fetchCurrentShift.mockClear();
    render(<ShiftDrawerDialog open onClose={vi.fn()} />);

    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Detalles del turno/i }));
    expect(screen.getByTestId("shift-mode-badge")).toHaveTextContent("Secuencial");
    fireEvent.click(screen.getByRole("button", { name: /Volver/i }));
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    expect(screen.queryByRole("button", { name: "Cambiar turno" })).not.toBeInTheDocument();
    expect(shiftApi.getCurrentShiftByPoint).not.toHaveBeenCalled();
    expect(shiftApi.fetchCurrentShift).toHaveBeenCalledWith("op1", "M001");
  });

  it("completes handoff showing Z summary and incoming opening cash, then logs out on finish", async () => {
    shiftApi.getShiftSettings.mockResolvedValue({
      tenant_id: "t1",
      emission_point: "M001",
      mode: "SEQUENTIAL",
    });
    shiftApi.getCurrentShiftByPoint.mockResolvedValue(openShift);
    shiftApi.fetchShiftReport.mockResolvedValue({ shift: openShift, movements: [], movement_count: 0 });
    shiftApi.fetchCashiers.mockResolvedValue([
      { id: "op1", username: "alice", display_name: "Alice" },
      { id: "op2", username: "bob", display_name: "Bob" },
    ]);
    const outgoing = {
      ...openShift,
      status: "CLOSED" as const,
      operator_name: "Alice",
      emission_point: "M001",
      counted_cash: 150000,
      difference_cash: -10000,
      difference_reason: "faltante de cambio",
      z_folio: 33,
      closed_at: "2026-12-18T15:10:00Z",
    };
    const incoming = {
      id: "shift-2",
      status: "OPEN" as const,
      operator_id: "op2",
      operator_name: "Bob",
      emission_point: "M001",
      opening_cash: 150000,
      expected_cash: 150000,
      handover_from_shift_id: "shift-1",
    };
    shiftApi.handoffShift.mockResolvedValue({
      outgoing_shift: outgoing,
      incoming_shift: incoming,
      report: { shift: outgoing, movements: [], movement_count: 0, breakdown: [] },
    });
    const onClose = vi.fn();

    render(<ShiftDrawerDialog open onClose={onClose} />);

    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Cambiar turno" }));
    const handoffDialog = await screen.findByRole("dialog", { name: "Cambiar turno" });
    await within(handoffDialog).findByRole("option", { name: "Bob (bob)" });
    fireEvent.change(within(handoffDialog).getByLabelText(/Efectivo contado \(USD\)/i), {
      target: { value: "15.00" },
    });
    fireEvent.change(within(handoffDialog).getByLabelText(/Motivo de diferencia/i), {
      target: { value: "faltante de cambio" },
    });
    fireEvent.change(within(handoffDialog).getByLabelText(/Operador entrante/i), {
      target: { value: "op2" },
    });
    fireEvent.click(
      within(handoffDialog).getByRole("button", { name: /Confirmar cambio de turno/i }),
    );

    await waitFor(() => expect(shiftApi.handoffShift).toHaveBeenCalled());
    expect(shiftApi.handoffShift).toHaveBeenCalledWith("shift-1", {
      counted_cash: 150000,
      difference_reason: "faltante de cambio",
      incoming_operator_id: "op2",
    });
    expect(await screen.findByText(/Cambio de turno completado/i)).toBeInTheDocument();
    expect(screen.getAllByText("Z-000033").length).toBeGreaterThan(0);
    expect(screen.getByTestId("handoff-incoming-opening-cash")).toHaveTextContent("$15.00");
    expect(screen.getByText("CIERRE Z (DEFINITIVO)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Imprimir Corte Z/i })).toBeInTheDocument();
    expect(authState.logout).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Finalizar y cerrar sesión" }));
    expect(onClose).toHaveBeenCalled();
    expect(authState.logout).toHaveBeenCalledTimes(1);
  });

  it("navigates drill-down subviews and resets to main when reopening (SPEC-WRTL27)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue({ ...openShift, expected_cash: 160000 });
    shiftApi.fetchShiftReport.mockResolvedValue({
      shift: openShift,
      movement_count: 1,
      movements: [{ id: "m1", movement_type: "CASH_IN", amount: 20000, reason: "fondo" }],
    });

    const { rerender } = render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);

    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    expect(await screen.findByText("Conteo de control X")).toBeInTheDocument();
    expect(screen.queryByText("Desglose por tipo")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Volver/i }));
    expect(await screen.findByText("Desglose por tipo")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Caja chica y Movimientos/i }));
    expect(await screen.findByText("Movimientos (1)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Volver/i }));

    fireEvent.click(screen.getByRole("button", { name: /Reporte X/i }));
    expect(await screen.findByText("CORTE X (CONTROL)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Volver/i }));

    fireEvent.click(screen.getByRole("button", { name: /Cierre Definitivo Z/i }));
    expect(await screen.findByRole("button", { name: /Cerrar turno \(Z\)/i })).toBeInTheDocument();

    rerender(<ShiftDrawerDialog open={false} onClose={vi.fn()} />);
    rerender(<ShiftDrawerDialog open onClose={vi.fn()} />);
    expect(await screen.findByText("Desglose por tipo")).toBeInTheDocument();
  });
});

describe("ThermalReceiptPrint (SPEC-WRTL4)", () => {
  afterEach(() => cleanup());

  it("renders 80mm/58mm selector and MH metadata", () => {
    const onWidthChange = vi.fn();
    render(
      <ThermalReceiptPrint
        width="80mm"
        onWidthChange={onWidthChange}
        data={{
          businessName: "Demo",
          documentType: "01",
          controlNumber: "DTE-01-M001-000000000000001",
          generationCode: "ABC-123",
          items: [{ description: "Cafe", quantity: 10000, unitPrice: 25000, lineTotal: 25000 }],
          subtotal: 25000,
          total: 25000,
          totalPaid: 30000,
          changeDue: 5000,
          issuedAt: "2026-11-22T12:00:00Z",
        }}
      />,
    );

    expect(screen.getByRole("button", { name: "80mm" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "58mm" }));
    expect(onWidthChange).toHaveBeenCalledWith("58mm");
    expect(screen.getByText(/DTE-01-M001-000000000000001/)).toBeInTheDocument();
    expect(screen.getByText(/Escanea o abre el enlace para verificar en MH/i)).toBeInTheDocument();
    expect(screen.queryByText(/consultaPublica/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Tenant:/)).not.toBeInTheDocument();
  });

  it("renders local SVG QR, fiscal issuer header, Spanish MH status and stamp (SPEC-WRTL19)", () => {
    const { container } = render(
      <ThermalReceiptPrint
        width="58mm"
        onWidthChange={vi.fn()}
        data={{
          issuerTradeName: "Café Mobi",
          issuerName: "Mobi S.A. de C.V.",
          issuerNit: "0614-010126-101-1",
          issuerNrc: "123456-7",
          issuerAddress: "San Salvador",
          ambiente: "00",
          selloRecibido: "QAMOCKSELLO999",
          mhStatus: "PENDING",
          documentType: "03",
          controlNumber: "DTE-03-M001-000000000000002",
          generationCode: "UUID-GEN-001",
          items: [{ description: "Capuccino", quantity: 10000, unitPrice: 30000, lineTotal: 30000 }],
          subtotal: 30000,
          taxAmount: 3900,
          total: 33900,
          totalPaid: 40000,
          changeDue: 6100,
          issuedAt: "2026-12-07T18:09:38.250Z",
        }}
      />,
    );

    expect(screen.getByText("Café Mobi")).toBeInTheDocument();
    expect(screen.getByText(/NIT: 0614-010126-101-1/)).toBeInTheDocument();
    expect(screen.getByText(/NRC: 123456-7/)).toBeInTheDocument();
    expect(screen.getByText(/Sello de Recepción: QAMOCKSELLO999/)).toBeInTheDocument();
    expect(screen.getByText(/MH: Pendiente de transmisión/)).toBeInTheDocument();
    expect(container.querySelector("img[src*='qrserver']")).toBeNull();
    expect(container.querySelector("footer svg")).not.toBeNull();
    expect(screen.queryByText(/2026-12-07T18:09:38/)).not.toBeInTheDocument();
  });
});
