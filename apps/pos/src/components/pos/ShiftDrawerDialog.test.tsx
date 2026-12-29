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
  finishShift: vi.fn(),
  amendShiftCount: vi.fn(),
  fetchPendingFinishedShift: vi.fn(),
  getPendingZ: vi.fn(),
  closeZ: vi.fn(),
  getZClosure: vi.fn(),
  getShiftSettings: vi.fn(),
  upsertShiftSettings: vi.fn(),
  getCurrentShiftByPoint: vi.fn(),
  handoffShift: vi.fn(),
  fetchCashiers: vi.fn(),
}));

const emptyPendingZ = {
  emission_point: "M001",
  can_close: false,
  open_shift_count: 0,
  finished_shift_count: 0,
  open_shifts: [],
  operators: [],
  totals: {
    opening_cash: 0,
    cash_sales: 0,
    card_sales: 0,
    transfer_sales: 0,
    total_sales: 0,
    cash_in: 0,
    cash_out: 0,
    expected_cash: 0,
    counted_cash: 0,
    difference_cash: 0,
  },
};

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
    shiftApi.finishShift.mockReset();
    shiftApi.amendShiftCount.mockReset();
    shiftApi.fetchPendingFinishedShift.mockReset();
    shiftApi.fetchPendingFinishedShift.mockResolvedValue(null);
    shiftApi.getPendingZ.mockReset();
    shiftApi.getPendingZ.mockResolvedValue(emptyPendingZ);
    shiftApi.closeZ.mockReset();
    shiftApi.getZClosure.mockReset();
    shiftApi.getShiftSettings.mockReset();
    shiftApi.upsertShiftSettings.mockReset();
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

  it("finishes shift (Corte X) and shows FINISHED panel with difference", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);
    shiftApi.finishShift.mockResolvedValue({
      shift: {
        ...openShift,
        status: "FINISHED",
        counted_cash: 155000,
        difference_cash: -5000,
        difference_reason: "faltante de cambio",
        expected_cash: 160000,
        finished_at: "2026-12-29T18:00:00Z",
      },
      report: {
        shift: {
          ...openShift,
          status: "FINISHED",
          counted_cash: 155000,
          difference_cash: -5000,
          difference_reason: "faltante de cambio",
          expected_cash: 160000,
        },
        movements: [],
      },
    });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    const finishSection = await screen.findByTestId("finish-shift-section");

    fireEvent.change(within(finishSection).getByLabelText(/Efectivo contado/i), {
      target: { value: "15.50" },
    });
    fireEvent.change(within(finishSection).getByLabelText(/Motivo de diferencia/i), {
      target: { value: "faltante de cambio" },
    });
    fireEvent.click(within(finishSection).getByRole("button", { name: /Finalizar turno \(Corte X\)/i }));

    await waitFor(() => expect(shiftApi.finishShift).toHaveBeenCalled());
    expect(shiftApi.finishShift).toHaveBeenCalledWith("shift-1", {
      counted_cash: 155000,
      difference_reason: "faltante de cambio",
      notes: undefined,
    });
    const finishedPanel = await screen.findByTestId("shift-finished-panel");
    expect(within(finishedPanel).getByText("Faltante")).toBeInTheDocument();
    expect(within(finishedPanel).getByText(/COMPROBANTE DE CONTEO/i)).toBeInTheDocument();
  });

  it("hides consolidated Z closure from CASHIER and shows it to MANAGER (SPEC-WRTL23 / WRTL29)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);

    authState.roles = ["CASHIER"];
    const { unmount } = render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    expect(screen.getByRole("button", { name: /Caja chica y Movimientos/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Cierre Z \(supervisor\)/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    expect(await screen.findByRole("button", { name: /Finalizar turno \(Corte X\)/i })).toBeInTheDocument();
    unmount();

    authState.roles = ["MANAGER"];
    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    expect(await screen.findByRole("button", { name: /Cierre Z \(supervisor\)/i })).toBeInTheDocument();
  });

  it("requires a difference reason of at least 4 characters before finishing (SPEC-WRTL23)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    const finishSection = await screen.findByTestId("finish-shift-section");

    fireEvent.change(within(finishSection).getByLabelText(/Efectivo contado/i), {
      target: { value: "15.50" },
    });
    const reason = await within(finishSection).findByLabelText(/Motivo de diferencia/i);
    const finishButton = within(finishSection).getByRole("button", {
      name: /Finalizar turno \(Corte X\)/i,
    });
    expect(reason).toHaveAttribute("aria-invalid", "true");
    expect(finishButton).toBeDisabled();

    fireEvent.change(reason, { target: { value: "abc" } });
    expect(finishButton).toBeDisabled();

    fireEvent.change(reason, { target: { value: "faltante" } });
    expect(reason).toHaveAttribute("aria-invalid", "false");
    expect(finishButton).toBeEnabled();
  });

  it("finishes a balanced shift without asking for a reason (SPEC-WRTL23)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);
    shiftApi.finishShift.mockResolvedValue({
      shift: { ...openShift, status: "FINISHED", counted_cash: 160000, difference_cash: 0 },
      report: { shift: { ...openShift, status: "FINISHED", counted_cash: 160000, difference_cash: 0 }, movements: [] },
    });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    const finishSection = await screen.findByTestId("finish-shift-section");

    fireEvent.change(within(finishSection).getByLabelText(/Efectivo contado/i), {
      target: { value: "16.00" },
    });
    expect(within(finishSection).queryByLabelText(/Motivo de diferencia/i)).not.toBeInTheDocument();
    fireEvent.click(within(finishSection).getByRole("button", { name: /Finalizar turno \(Corte X\)/i }));

    await waitFor(() => expect(shiftApi.finishShift).toHaveBeenCalled());
    expect(shiftApi.finishShift).toHaveBeenCalledWith("shift-1", {
      counted_cash: 160000,
      difference_reason: undefined,
      notes: undefined,
    });
  });

  it("shows an actionable message when the backend rejects finishShift with 403 (SPEC-WRTL23)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue(openShift);
    shiftApi.finishShift.mockRejectedValue(Object.assign(new Error("Forbidden"), { status: 403 }));

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    const finishSection = await screen.findByTestId("finish-shift-section");

    fireEvent.change(within(finishSection).getByLabelText(/Efectivo contado/i), {
      target: { value: "16.00" },
    });
    fireEvent.click(within(finishSection).getByRole("button", { name: /Finalizar turno \(Corte X\)/i }));

    expect(
      await screen.findByText(/Solo el operador titular puede finalizar su turno/i),
    ).toBeInTheDocument();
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
  it("finishes a sub-cent difference without a reason and shows $0.00 (SPEC-WRTL24)", async () => {
    const expectedShift = { ...openShift, expected_cash: 156565 };
    shiftApi.fetchCurrentShift.mockResolvedValue(expectedShift);
    shiftApi.fetchShiftReport.mockResolvedValue({
      shift: expectedShift,
      movements: [],
      movement_count: 0,
    });
    shiftApi.finishShift.mockResolvedValue({
      shift: {
        ...openShift,
        status: "FINISHED",
        counted_cash: 156600,
        difference_cash: 35,
        expected_cash: 156565,
      },
      report: {
        shift: {
          ...openShift,
          status: "FINISHED",
          counted_cash: 156600,
          difference_cash: 35,
          expected_cash: 156565,
        },
        movements: [],
      },
    });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    const finishSection = await screen.findByTestId("finish-shift-section");

    fireEvent.change(within(finishSection).getByLabelText(/Efectivo contado/i), {
      target: { value: "15.00" },
    });
    expect(within(finishSection).queryByText(/Residuo sub-centavo/i)).not.toBeInTheDocument();
    expect(within(finishSection).getByLabelText(/Motivo de diferencia/i)).toBeInTheDocument();

    fireEvent.change(within(finishSection).getByLabelText(/Efectivo contado/i), {
      target: { value: "15.66" },
    });

    expect(within(finishSection).queryByLabelText(/Motivo de diferencia/i)).not.toBeInTheDocument();
    expect(within(finishSection).getByText(/Diferencia:/).closest("p")).toHaveTextContent("$0.00");
    expect(within(finishSection).getByText(/Residuo sub-centavo/i)).toBeInTheDocument();
    const finishButton = within(finishSection).getByRole("button", {
      name: /Finalizar turno \(Corte X\)/i,
    });
    expect(finishButton).toBeEnabled();

    fireEvent.click(finishButton);
    await waitFor(() => expect(shiftApi.finishShift).toHaveBeenCalled());
    expect(shiftApi.finishShift).toHaveBeenCalledWith("shift-1", {
      counted_cash: 156600,
      difference_reason: undefined,
      notes: undefined,
    });
    expect(await screen.findByText("Cuadrado")).toBeInTheDocument();
  });

  // Regression: wearemobi/retail#57 (TC-FIN-016)
  it("shows Cuadrado and $0.00 in post-finish summary for negative sub-cent residue (SPEC-WRTL24)", async () => {
    const expectedShift = { ...openShift, expected_cash: 156604 };
    shiftApi.fetchCurrentShift.mockResolvedValue(expectedShift);
    shiftApi.fetchShiftReport.mockResolvedValue({
      shift: expectedShift,
      movements: [],
      movement_count: 0,
    });
    shiftApi.finishShift.mockResolvedValue({
      shift: {
        ...openShift,
        status: "FINISHED",
        counted_cash: 156600,
        difference_cash: -4,
        expected_cash: 156604,
      },
      report: {
        shift: {
          ...openShift,
          status: "FINISHED",
          counted_cash: 156600,
          difference_cash: -4,
          expected_cash: 156604,
        },
        movements: [],
      },
    });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    const finishSection = await screen.findByTestId("finish-shift-section");

    fireEvent.change(within(finishSection).getByLabelText(/Efectivo contado/i), {
      target: { value: "15.66" },
    });
    fireEvent.click(within(finishSection).getByRole("button", { name: /Finalizar turno \(Corte X\)/i }));

    const finishedPanel = await screen.findByTestId("shift-finished-panel");
    expect(within(finishedPanel).getByText("Cuadrado")).toBeInTheDocument();
    expect(within(finishedPanel).queryByText("Faltante")).not.toBeInTheDocument();
    expect(finishedPanel.textContent).not.toContain("-$0.00");
    expect(within(finishedPanel).getAllByText("$0.00").length).toBeGreaterThan(0);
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
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    const finishSection = await screen.findByTestId("finish-shift-section");

    fireEvent.change(within(finishSection).getByLabelText(/Efectivo contado/i), {
      target: { value: "16.01" },
    });

    expect(within(finishSection).getByText(/Diferencia:/).closest("p")).toHaveTextContent("$0.01");
    const reason = await within(finishSection).findByLabelText(/Motivo de diferencia/i);
    const finishButton = within(finishSection).getByRole("button", {
      name: /Finalizar turno \(Corte X\)/i,
    });
    expect(finishButton).toBeDisabled();

    fireEvent.change(reason, { target: { value: "redondeo" } });
    expect(finishButton).toBeEnabled();
  });

  it("maps a backend difference-reason-required rejection to an actionable message (SPEC-WRTL24)", async () => {
    shiftApi.fetchCurrentShift.mockResolvedValue({ ...openShift, expected_cash: 156565 });
    shiftApi.fetchShiftReport.mockResolvedValue({
      shift: { ...openShift, expected_cash: 156565 },
      movements: [],
      movement_count: 0,
    });
    shiftApi.finishShift.mockRejectedValueOnce(
      Object.assign(new Error("Unprocessable Entity"), {
        status: 422,
        type: "https://wearemobi.com/errors/difference-reason-required",
      }),
    );

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByText(/Desglose por tipo/i);
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    const finishSection = await screen.findByTestId("finish-shift-section");

    fireEvent.change(within(finishSection).getByLabelText(/Efectivo contado/i), {
      target: { value: "15.66" },
    });
    fireEvent.click(within(finishSection).getByRole("button", { name: /Finalizar turno \(Corte X\)/i }));

    expect(await screen.findByText(/Indica el motivo de la diferencia/i)).toBeInTheDocument();
    expect(
      within(finishSection).getByRole("button", { name: /Finalizar turno \(Corte X\)/i }),
    ).toBeInTheDocument();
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
    shiftApi.finishShift.mockReset();
    shiftApi.amendShiftCount.mockReset();
    shiftApi.fetchPendingFinishedShift.mockReset();
    shiftApi.fetchPendingFinishedShift.mockResolvedValue(null);
    shiftApi.getPendingZ.mockReset();
    shiftApi.getPendingZ.mockResolvedValue(emptyPendingZ);
    shiftApi.closeZ.mockReset();
    shiftApi.getZClosure.mockReset();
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
    expect(shiftApi.finishShift).not.toHaveBeenCalled();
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
    expect(screen.queryByRole("button", { name: /Cierre Z \(supervisor\)/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Conteo de caja/i }));
    expect(await screen.findByText(/Ruta con supervisor/i)).toBeInTheDocument();
    expect(screen.getByText(/Corte X de entrega/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Ejecutar Cierre Z/i })).not.toBeInTheDocument();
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

  it("prints the consolidated Z ticket with folio, breakdown and width selector (SPEC-WRTL25 / WRTL29)", async () => {
    const finishedShift = {
      ...enrichedShift,
      status: "FINISHED" as const,
      counted_cash: 384000,
      difference_cash: -5000,
      difference_reason: "faltante de cambio",
      finished_at: "2026-12-18T15:05:00Z",
    };
    const pendingZReport = {
      emission_point: "M001",
      can_close: true,
      open_shift_count: 0,
      finished_shift_count: 1,
      open_shifts: [],
      operators: [
        {
          operator_id: "op1",
          operator_name: "Alice",
          shift_id: "shift-1",
          report: { ...enrichedReport, shift: finishedShift },
        },
      ],
      totals: {
        opening_cash: 100000,
        cash_sales: 324000,
        card_sales: 189000,
        transfer_sales: 41000,
        total_sales: 554000,
        cash_in: 20000,
        cash_out: 5000,
        expected_cash: 389000,
        counted_cash: 384000,
        difference_cash: -5000,
      },
    };
    shiftApi.fetchCurrentShift.mockResolvedValue(null);
    shiftApi.fetchPendingFinishedShift.mockResolvedValue(finishedShift);
    shiftApi.fetchShiftReport.mockResolvedValue({ ...enrichedReport, shift: finishedShift });
    shiftApi.getPendingZ.mockResolvedValue(pendingZReport);
    shiftApi.closeZ.mockResolvedValue({
      closure: {
        id: "z-21",
        emission_point: "M001",
        z_folio: 21,
        closed_by_user_id: "mgr-1",
        closed_at: "2026-12-18T15:10:00Z",
        shift_count: 1,
        totals: pendingZReport.totals,
      },
      operators: pendingZReport.operators,
    });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByTestId("shift-finished-panel");
    fireEvent.click(screen.getByRole("button", { name: /Cierre Z \(supervisor\)/i }));
    await screen.findByTestId("z-pending-view");
    fireEvent.click(screen.getByRole("button", { name: /Ejecutar Cierre Z/i }));
    await waitFor(() => expect(shiftApi.closeZ).toHaveBeenCalled());

    const closureView = await screen.findByTestId("z-closure-view");
    expect(within(closureView).getAllByText("CIERRE Z CONSOLIDADO").length).toBeGreaterThan(0);
    expect(within(closureView).getAllByText(/Folio Z: Z-000021/i).length).toBeGreaterThan(0);
    expect(within(closureView).getAllByText("Venta efectivo x2").length).toBeGreaterThan(0);

    const width58 = within(closureView).getByRole("button", { name: "58mm" });
    fireEvent.click(width58);
    expect(width58).toHaveAttribute("aria-pressed", "true");

    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    fireEvent.click(within(closureView).getByRole("button", { name: /Imprimir Cierre Z/i }));
    expect(printSpy).toHaveBeenCalledTimes(1);
    printSpy.mockRestore();
  });

  it("rounds negative sub-cent Z difference to $0.00 in printed consolidated Z ticket (never -$0.00)", async () => {
    const subCentShift = {
      ...enrichedShift,
      status: "FINISHED" as const,
      expected_cash: 156604,
      counted_cash: 156600,
      difference_cash: -4,
    };
    const pendingZReport = {
      emission_point: "M001",
      can_close: true,
      open_shift_count: 0,
      finished_shift_count: 1,
      open_shifts: [],
      operators: [
        {
          operator_id: "op1",
          operator_name: "Alice",
          shift_id: "shift-1",
          report: { ...enrichedReport, shift: subCentShift },
        },
      ],
      totals: {
        opening_cash: 100000,
        cash_sales: 56604,
        card_sales: 0,
        transfer_sales: 0,
        total_sales: 56604,
        cash_in: 0,
        cash_out: 0,
        expected_cash: 156604,
        counted_cash: 156600,
        difference_cash: -4,
      },
    };
    shiftApi.fetchCurrentShift.mockResolvedValue(null);
    shiftApi.fetchPendingFinishedShift.mockResolvedValue(subCentShift);
    shiftApi.fetchShiftReport.mockResolvedValue({ ...enrichedReport, shift: subCentShift });
    shiftApi.getPendingZ.mockResolvedValue(pendingZReport);
    shiftApi.closeZ.mockResolvedValue({
      closure: {
        id: "z-22",
        emission_point: "M001",
        z_folio: 22,
        closed_by_user_id: "mgr-1",
        closed_at: "2026-12-18T15:15:00Z",
        shift_count: 1,
        totals: pendingZReport.totals,
      },
      operators: pendingZReport.operators,
    });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByTestId("shift-finished-panel");
    fireEvent.click(screen.getByRole("button", { name: /Cierre Z \(supervisor\)/i }));
    await screen.findByTestId("z-pending-view");
    fireEvent.click(screen.getByRole("button", { name: /Ejecutar Cierre Z/i }));
    await waitFor(() => expect(shiftApi.closeZ).toHaveBeenCalled());

    const closureView = await screen.findByTestId("z-closure-view");
    const ticket = closureView.querySelector("article");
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
    shiftApi.finishShift.mockReset();
    shiftApi.amendShiftCount.mockReset();
    shiftApi.fetchPendingFinishedShift.mockReset();
    shiftApi.fetchPendingFinishedShift.mockResolvedValue(null);
    shiftApi.getPendingZ.mockReset();
    shiftApi.getPendingZ.mockResolvedValue(emptyPendingZ);
    shiftApi.closeZ.mockReset();
    shiftApi.getZClosure.mockReset();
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

    fireEvent.click(screen.getByRole("button", { name: /Cierre Z \(supervisor\)/i }));
    expect(await screen.findByTestId("z-pending-view")).toBeInTheDocument();

    rerender(<ShiftDrawerDialog open={false} onClose={vi.fn()} />);
    rerender(<ShiftDrawerDialog open onClose={vi.fn()} />);
    expect(await screen.findByText("Desglose por tipo")).toBeInTheDocument();
  });
});

describe("ShiftDrawerDialog (SPEC-WRTL29)", () => {
  const finishedShift = {
    ...openShift,
    id: "shift-fin-1",
    status: "FINISHED" as const,
    operator_id: "op1",
    operator_name: "Alice",
    emission_point: "M001",
    counted_cash: 155000,
    difference_cash: -5000,
    difference_reason: "faltante de cambio",
    finished_at: "2026-12-29T16:00:00Z",
  };

  beforeEach(() => {
    authState.roles = ["MANAGER"];
    authState.logout.mockReset();
    shiftApi.fetchCurrentShift.mockReset();
    shiftApi.fetchCurrentShift.mockResolvedValue(null);
    shiftApi.fetchShiftReport.mockReset();
    shiftApi.fetchShiftReport.mockResolvedValue({ shift: finishedShift, movements: [], movement_count: 0 });
    shiftApi.fetchTenantFiscalProfile.mockReset();
    shiftApi.fetchTenantFiscalProfile.mockResolvedValue(null);
    shiftApi.openShift.mockReset();
    shiftApi.recordShiftMovement.mockReset();
    shiftApi.closeShift.mockReset();
    shiftApi.finishShift.mockReset();
    shiftApi.amendShiftCount.mockReset();
    shiftApi.fetchPendingFinishedShift.mockReset();
    shiftApi.fetchPendingFinishedShift.mockResolvedValue(null);
    shiftApi.getPendingZ.mockReset();
    shiftApi.getPendingZ.mockResolvedValue(emptyPendingZ);
    shiftApi.closeZ.mockReset();
    shiftApi.getZClosure.mockReset();
    shiftApi.getShiftSettings.mockReset();
    shiftApi.getShiftSettings.mockResolvedValue({
      tenant_id: "t1",
      emission_point: "M001",
      mode: "PARALLEL",
      strategy: "PARALLEL_FLEX",
      block_next_operator_while_finished: false,
      allow_same_operator_reopen_before_z: false,
      allow_supervisor_finish_open: true,
      allow_admin_amend_count: true,
    });
    shiftApi.upsertShiftSettings.mockReset();
    shiftApi.getCurrentShiftByPoint.mockReset();
    shiftApi.getCurrentShiftByPoint.mockResolvedValue(null);
    shiftApi.handoffShift.mockReset();
    shiftApi.fetchCashiers.mockReset();
    shiftApi.fetchCashiers.mockResolvedValue([]);
  });
  afterEach(() => cleanup());

  it("loads FINISHED panel via fetchPendingFinishedShift and honors allow_same_operator_reopen_before_z policy", async () => {
    shiftApi.fetchPendingFinishedShift.mockResolvedValue(finishedShift);

    const { unmount } = render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    const panel = await screen.findByTestId("shift-finished-panel");
    expect(within(panel).getByText("Turno finalizado")).toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: /Abrir nuevo turno/i })).not.toBeInTheDocument();
    unmount();

    shiftApi.getShiftSettings.mockResolvedValue({
      tenant_id: "t1",
      emission_point: "M001",
      mode: "PARALLEL",
      strategy: "PARALLEL_FLEX",
      block_next_operator_while_finished: false,
      allow_same_operator_reopen_before_z: true,
      allow_supervisor_finish_open: true,
      allow_admin_amend_count: true,
    });
    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    const reopenPanel = await screen.findByTestId("shift-finished-panel");
    expect(within(reopenPanel).getByRole("button", { name: /Abrir nuevo turno/i })).toBeInTheDocument();
  });

  it("allows supervisor to amend a FINISHED shift count pre-Z with audit trail and hides button when policy forbids it", async () => {
    const initialPending = {
      emission_point: "M001",
      can_close: true,
      open_shift_count: 0,
      finished_shift_count: 1,
      open_shifts: [],
      operators: [
        {
          operator_id: "op1",
          operator_name: "Alice",
          shift_id: "shift-fin-1",
          report: { shift: finishedShift, movements: [], movement_count: 0 },
        },
      ],
      totals: {
        opening_cash: 100000,
        cash_sales: 50000,
        card_sales: 0,
        transfer_sales: 0,
        total_sales: 50000,
        cash_in: 20000,
        cash_out: 10000,
        expected_cash: 160000,
        counted_cash: 155000,
        difference_cash: -5000,
      },
    };
    const amendedShift = {
      ...finishedShift,
      original_counted_cash: 155000,
      counted_cash: 160000,
      difference_cash: 0,
      count_amended_by: "mgr-1",
      count_amend_reason: "billete en bandeja",
      count_amend_evidence_ref: "ACTA-2026-09",
    };
    const amendedPending = {
      ...initialPending,
      operators: [
        {
          operator_id: "op1",
          operator_name: "Alice",
          shift_id: "shift-fin-1",
          report: { shift: amendedShift, movements: [], movement_count: 0 },
        },
      ],
      totals: { ...initialPending.totals, counted_cash: 160000, difference_cash: 0 },
    };

    shiftApi.getPendingZ.mockResolvedValueOnce(initialPending).mockResolvedValueOnce(initialPending).mockResolvedValue(amendedPending);
    shiftApi.amendShiftCount.mockResolvedValue({
      shift: amendedShift,
      report: { shift: amendedShift, movements: [], movement_count: 0 },
    });

    const { unmount } = render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByTestId("z-closure-access");
    fireEvent.click(screen.getByRole("button", { name: /Cierre Z \(supervisor\)/i }));
    await screen.findByTestId("z-pending-view");

    fireEvent.click(screen.getByRole("button", { name: /Corregir conteo/i }));
    const amendForm = await screen.findByTestId("amend-count-form");
    fireEvent.change(within(amendForm).getByLabelText(/Efectivo verificado \(USD\)/i), {
      target: { value: "16.00" },
    });
    fireEvent.change(within(amendForm).getByLabelText(/Motivo del ajuste/i), {
      target: { value: "billete en bandeja" },
    });
    fireEvent.change(within(amendForm).getByLabelText(/Ref\. comprobante \/ acta/i), {
      target: { value: "ACTA-2026-09" },
    });
    fireEvent.click(within(amendForm).getByRole("button", { name: /Guardar ajuste/i }));

    await waitFor(() => expect(shiftApi.amendShiftCount).toHaveBeenCalled());
    expect(shiftApi.amendShiftCount).toHaveBeenCalledWith("shift-fin-1", {
      counted_cash: 160000,
      reason: "billete en bandeja",
      evidence_ref: "ACTA-2026-09",
    });
    expect(await screen.findByTestId("z-count-receipt-banner")).toHaveTextContent(
      /Conteo verificado — Alice/i,
    );
    expect(await screen.findByText("Arqueo ajustado")).toBeInTheDocument();
    unmount();

    // Policy disables amendment
    shiftApi.getShiftSettings.mockResolvedValue({
      tenant_id: "t1",
      emission_point: "M001",
      mode: "PARALLEL",
      strategy: "CUSTOM",
      block_next_operator_while_finished: false,
      allow_same_operator_reopen_before_z: false,
      allow_supervisor_finish_open: true,
      allow_admin_amend_count: false,
    });
    shiftApi.getPendingZ.mockResolvedValue(initialPending);
    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByTestId("z-closure-access");
    fireEvent.click(screen.getByRole("button", { name: /Cierre Z \(supervisor\)/i }));
    await screen.findByTestId("z-pending-view");
    expect(screen.queryByRole("button", { name: /Corregir conteo/i })).not.toBeInTheDocument();
  });

  it("blocks consolidated Z while open shifts remain, allows supervisor finish, and executes closeZ", async () => {
    const blockedPending = {
      emission_point: "M001",
      can_close: false,
      open_shift_count: 1,
      finished_shift_count: 0,
      open_shifts: [
        {
          shift_id: "shift-open-2",
          operator_id: "op2",
          operator_name: "Bob",
          opened_at: "2026-12-29T08:00:00Z",
        },
      ],
      operators: [],
      totals: emptyPendingZ.totals,
    };
    const bobFinished = {
      ...openShift,
      id: "shift-open-2",
      operator_id: "op2",
      operator_name: "Bob",
      status: "FINISHED" as const,
      counted_cash: 160000,
      difference_cash: 0,
    };
    const readyPending = {
      emission_point: "M001",
      can_close: true,
      open_shift_count: 0,
      finished_shift_count: 1,
      open_shifts: [],
      operators: [
        {
          operator_id: "op2",
          operator_name: "Bob",
          shift_id: "shift-open-2",
          report: { shift: bobFinished, movements: [], movement_count: 0 },
        },
      ],
      totals: {
        opening_cash: 100000,
        cash_sales: 50000,
        card_sales: 0,
        transfer_sales: 0,
        total_sales: 50000,
        cash_in: 20000,
        cash_out: 10000,
        expected_cash: 160000,
        counted_cash: 160000,
        difference_cash: 0,
      },
    };
    shiftApi.getPendingZ
      .mockResolvedValueOnce(blockedPending)
      .mockResolvedValueOnce(blockedPending)
      .mockResolvedValue(readyPending);
    shiftApi.fetchShiftReport.mockResolvedValue({ shift: openShift, movements: [], movement_count: 0 });
    shiftApi.finishShift.mockResolvedValue({
      shift: bobFinished,
      report: { shift: bobFinished, movements: [], movement_count: 0 },
    });
    shiftApi.closeZ.mockResolvedValue({
      closure: {
        id: "z-99",
        emission_point: "M001",
        z_folio: 99,
        closed_by_user_id: "mgr-1",
        closed_at: "2026-12-29T21:00:00Z",
        shift_count: 1,
        notes: "Cierre final",
        totals: readyPending.totals,
      },
      operators: readyPending.operators,
    });

    render(<ShiftDrawerDialog open onClose={vi.fn()} />);
    await screen.findByTestId("z-closure-access");
    fireEvent.click(screen.getByRole("button", { name: /Cierre Z \(supervisor\)/i }));
    await screen.findByTestId("z-pending-view");

    expect(await screen.findByTestId("z-open-shifts-alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Ejecutar Cierre Z/i })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /Finalizar turno \(X\)/i }));
    const supForm = await screen.findByTestId("supervisor-finish-form");
    fireEvent.change(within(supForm).getByLabelText(/Efectivo contado \(USD\)/i), {
      target: { value: "16.00" },
    });
    fireEvent.click(within(supForm).getByRole("button", { name: /Confirmar finalización \(X\)/i }));

    await waitFor(() => expect(shiftApi.finishShift).toHaveBeenCalledWith("shift-open-2", {
      counted_cash: 160000,
      difference_reason: undefined,
      notes: undefined,
    }));

    const closeZButton = await screen.findByRole("button", { name: /Ejecutar Cierre Z/i });
    await waitFor(() => expect(closeZButton).toBeEnabled());
    fireEvent.change(screen.getByLabelText(/Notas del cierre/i), {
      target: { value: "Cierre final" },
    });
    fireEvent.click(closeZButton);

    await waitFor(() =>
      expect(shiftApi.closeZ).toHaveBeenCalledWith({
        emission_point: "M001",
        business_id: "b1",
        notes: "Cierre final",
      }),
    );
    const closureView = await screen.findByTestId("z-closure-view");
    expect(within(closureView).getByText("Z-000099")).toBeInTheDocument();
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
