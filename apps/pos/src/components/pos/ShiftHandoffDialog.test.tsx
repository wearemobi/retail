import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ShiftHandoffDialog, type ShiftApiAdapter } from "@wearemobi/pay/shift";
import type { CashShift, HandoffShiftResult } from "../../lib/api";

const apiMock = vi.hoisted(() => ({
  getShiftSettings: vi.fn(),
  upsertShiftSettings: vi.fn(),
  fetchCurrentShift: vi.fn(),
  getCurrentShiftByPoint: vi.fn(),
  fetchShiftReport: vi.fn(),
  openShift: vi.fn(),
  recordShiftMovement: vi.fn(),
  closeShift: vi.fn(),
  finishShift: vi.fn(),
  amendShiftCount: vi.fn(),
  fetchPendingFinishedShift: vi.fn(),
  getPendingZ: vi.fn(),
  closeZ: vi.fn(),
  getZClosure: vi.fn(),
  fetchCashiers: vi.fn(),
  handoffShift: vi.fn(),
}));

const api: ShiftApiAdapter = {
  getShiftSettings: apiMock.getShiftSettings,
  upsertShiftSettings: apiMock.upsertShiftSettings,
  fetchCurrentShift: apiMock.fetchCurrentShift,
  getCurrentShiftByPoint: apiMock.getCurrentShiftByPoint,
  fetchShiftReport: apiMock.fetchShiftReport,
  openShift: apiMock.openShift,
  recordShiftMovement: apiMock.recordShiftMovement,
  closeShift: apiMock.closeShift,
  finishShift: apiMock.finishShift,
  amendShiftCount: apiMock.amendShiftCount,
  fetchPendingFinishedShift: apiMock.fetchPendingFinishedShift,
  getPendingZ: apiMock.getPendingZ,
  closeZ: apiMock.closeZ,
  getZClosure: apiMock.getZClosure,
  fetchCashiers: apiMock.fetchCashiers,
  handoffShift: apiMock.handoffShift,
};

const activeShift: CashShift = {
  id: "shift-1",
  status: "OPEN",
  operator_id: "op1",
  operator_name: "Alice",
  emission_point: "M001",
  opening_cash: 100000,
  cash_sales: 50000,
  cash_in: 20000,
  cash_out: 10000,
  expected_cash: 160000,
};

const cashiers = [
  { id: "op1", username: "alice", display_name: "Alice" },
  { id: "op2", username: "bob", display_name: "Bob" },
  { id: "op3", username: "carol", display_name: "Carol" },
];

const handoffResult: HandoffShiftResult = {
  outgoing_shift: {
    ...activeShift,
    status: "CLOSED",
    counted_cash: 150000,
    difference_cash: -10000,
    difference_reason: "faltante de cambio",
    z_folio: 33,
  },
  incoming_shift: {
    id: "shift-2",
    status: "OPEN",
    operator_id: "op2",
    operator_name: "Bob",
    emission_point: "M001",
    opening_cash: 150000,
    expected_cash: 150000,
    handover_from_shift_id: "shift-1",
  },
  report: { shift: activeShift, movements: [] },
};

describe("ShiftHandoffDialog (SPEC-WRTL26)", () => {
  beforeEach(() => {
    apiMock.fetchCashiers.mockReset();
    apiMock.handoffShift.mockReset();
    apiMock.fetchCashiers.mockResolvedValue(cashiers);
  });
  afterEach(() => cleanup());

  it("lists active operators excluding the outgoing operator with no free-text fallback", async () => {
    render(
      <ShiftHandoffDialog open api={api} shift={activeShift} onClose={vi.fn()} onCompleted={vi.fn()} />,
    );

    const select = await screen.findByLabelText(/Operador entrante/i);
    expect(select.tagName).toBe("SELECT");
    expect(await screen.findByRole("option", { name: "Bob (bob)" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Carol (carol)" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Alice/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /Operador entrante/i })).not.toBeInTheDocument();
  });

  it("requires counted cash, computes the difference live and requires a reason for a cent difference", async () => {
    render(
      <ShiftHandoffDialog open api={api} shift={activeShift} onClose={vi.fn()} onCompleted={vi.fn()} />,
    );

    const submit = screen.getByRole("button", { name: /Confirmar cambio de turno/i });
    expect(submit).toBeDisabled();

    await screen.findByRole("option", { name: "Bob (bob)" });
    fireEvent.change(screen.getByLabelText(/Operador entrante/i), { target: { value: "op2" } });
    expect(submit).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/Efectivo contado \(USD\)/i), {
      target: { value: "15.00" },
    });
    expect(screen.getByTestId("handoff-difference")).toHaveTextContent("-$1.00");
    expect(screen.getByTestId("incoming-opening-cash")).toHaveTextContent("$15.00");
    expect(screen.getByText("Faltante")).toBeInTheDocument();

    const reason = screen.getByLabelText(/Motivo de diferencia/i);
    expect(reason).toHaveAttribute("aria-invalid", "true");
    expect(submit).toBeDisabled();

    fireEvent.change(reason, { target: { value: "abc" } });
    expect(reason).toHaveAttribute("aria-invalid", "true");
    expect(submit).toBeDisabled();

    fireEvent.change(reason, { target: { value: "faltante" } });
    expect(reason).toHaveAttribute("aria-invalid", "false");
    expect(submit).toBeEnabled();
  });

  it("treats sub-cent residues as balanced and does not ask for a reason", async () => {
    render(
      <ShiftHandoffDialog
        open
        api={api}
        shift={{ ...activeShift, expected_cash: 156604 }}
        onClose={vi.fn()}
        onCompleted={vi.fn()}
      />,
    );

    await screen.findByRole("option", { name: "Bob (bob)" });
    fireEvent.change(screen.getByLabelText(/Efectivo contado \(USD\)/i), {
      target: { value: "15.66" },
    });
    fireEvent.change(screen.getByLabelText(/Operador entrante/i), { target: { value: "op2" } });

    expect(screen.getByTestId("handoff-difference")).toHaveTextContent("$0.00");
    expect(screen.getByText("Cuadrado")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Motivo de diferencia/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Residuo sub-centavo/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Confirmar cambio de turno/i })).toBeEnabled();
  });

  it("submits 10^-4 scaled integers with the selected operator and optional notes", async () => {
    apiMock.handoffShift.mockResolvedValue(handoffResult);
    const onCompleted = vi.fn();
    render(
      <ShiftHandoffDialog open api={api} shift={activeShift} onClose={vi.fn()} onCompleted={onCompleted} />,
    );

    await screen.findByRole("option", { name: "Bob (bob)" });
    fireEvent.change(screen.getByLabelText(/Efectivo contado \(USD\)/i), {
      target: { value: "16.50" },
    });
    expect(screen.getByTestId("handoff-difference")).toHaveTextContent("$0.50");
    expect(screen.getByText("Sobrante")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Motivo de diferencia/i), {
      target: { value: "sobrante de caja" },
    });
    fireEvent.change(screen.getByLabelText(/Operador entrante/i), { target: { value: "op2" } });
    fireEvent.change(screen.getByLabelText(/Notas \(opcional\)/i), {
      target: { value: "Entrega turno mañana" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Confirmar cambio de turno/i }));

    await waitFor(() => expect(apiMock.handoffShift).toHaveBeenCalled());
    expect(apiMock.handoffShift).toHaveBeenCalledWith("shift-1", {
      counted_cash: 165000,
      difference_reason: "sobrante de caja",
      incoming_operator_id: "op2",
      notes: "Entrega turno mañana",
    });
    expect(onCompleted).toHaveBeenCalledWith(handoffResult);
  });

  it("maps 409 handoff-mode-required to an actionable Spanish message", async () => {
    apiMock.handoffShift.mockRejectedValue(
      Object.assign(new Error("Conflict"), {
        status: 409,
        type: "https://wearemobi.com/errors/handoff-mode-required",
      }),
    );
    render(
      <ShiftHandoffDialog open api={api} shift={activeShift} onClose={vi.fn()} onCompleted={vi.fn()} />,
    );

    await screen.findByRole("option", { name: "Bob (bob)" });
    fireEvent.change(screen.getByLabelText(/Efectivo contado \(USD\)/i), {
      target: { value: "16.00" },
    });
    fireEvent.change(screen.getByLabelText(/Operador entrante/i), { target: { value: "op2" } });
    fireEvent.click(screen.getByRole("button", { name: /Confirmar cambio de turno/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/modalidad paralela/i);
    expect(screen.queryByText(/^Conflict$/)).not.toBeInTheDocument();
  });

  it("maps 403 and 422 handoff errors to actionable messages", async () => {
    apiMock.handoffShift
      .mockRejectedValueOnce(
        Object.assign(new Error("Forbidden"), {
          status: 403,
          type: "https://wearemobi.com/errors/forbidden",
        }),
      )
      .mockRejectedValueOnce(
        Object.assign(new Error("Unprocessable Entity"), {
          status: 422,
          type: "https://wearemobi.com/errors/handoff-target-invalid",
        }),
      );
    render(
      <ShiftHandoffDialog open api={api} shift={activeShift} onClose={vi.fn()} onCompleted={vi.fn()} />,
    );

    await screen.findByRole("option", { name: "Bob (bob)" });
    fireEvent.change(screen.getByLabelText(/Efectivo contado \(USD\)/i), {
      target: { value: "16.00" },
    });
    fireEvent.change(screen.getByLabelText(/Operador entrante/i), { target: { value: "op2" } });

    fireEvent.click(screen.getByRole("button", { name: /Confirmar cambio de turno/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Solo un gerente o administrador puede realizar el cambio de turno/i,
    );
    expect(screen.queryByText(/^Forbidden$/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Confirmar cambio de turno/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /no existe o no está activo/i,
    );
  });

  it("disables submission when active operators cannot be loaded", async () => {
    apiMock.fetchCashiers.mockRejectedValue(new Error("Network error"));
    render(
      <ShiftHandoffDialog open api={api} shift={activeShift} onClose={vi.fn()} onCompleted={vi.fn()} />,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /No se pudieron cargar los operadores activos/i,
    );
    fireEvent.change(screen.getByLabelText(/Efectivo contado \(USD\)/i), {
      target: { value: "16.00" },
    });
    expect(screen.getByLabelText(/Operador entrante/i)).toBeDisabled();
    expect(screen.getByRole("button", { name: /Confirmar cambio de turno/i })).toBeDisabled();
  });
});
