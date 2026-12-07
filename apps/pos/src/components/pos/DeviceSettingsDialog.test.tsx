import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import DeviceSettingsDialog from "./DeviceSettingsDialog";
import { getEmissionPoint, setEmissionPoint } from "../../lib/emissionPoint";

const apiMock = vi.hoisted(() => ({
  resolveTenantId: vi.fn(() => "tenant_test"),
  fetchTenantEmissionPoints: vi.fn(),
}));

vi.mock("../../lib/api", () => ({
  resolveTenantId: apiMock.resolveTenantId,
  fetchTenantEmissionPoints: apiMock.fetchTenantEmissionPoints,
}));

describe("DeviceSettingsDialog (SPEC-WRTL15)", () => {
  beforeEach(() => {
    localStorage.clear();
    apiMock.fetchTenantEmissionPoints.mockReset();
  });
  afterEach(() => cleanup());

  it("falls back to manual input when there are no registered emission points", async () => {
    apiMock.fetchTenantEmissionPoints.mockResolvedValue([]);
    render(<DeviceSettingsDialog open onClose={vi.fn()} currentShift={null} onSaved={vi.fn()} />);

    const input = await screen.findByLabelText(/Punto de emisión/i);
    expect(input.tagName).toBe("INPUT");
    expect(input).toHaveValue("P001");
    expect(screen.getByText(/4 caracteres alfanuméricos/i)).toBeInTheDocument();
  });

  it("loads registered emission points and saves the selected one", async () => {
    apiMock.fetchTenantEmissionPoints.mockResolvedValue([
      { code: "P001", name: "Caja Principal", business_name: "Sucursal Centro", is_default: true },
      { code: "P002", name: "Caja Secundaria", business_name: "Sucursal Centro", is_default: false },
    ]);
    const onSaved = vi.fn();
    render(<DeviceSettingsDialog open onClose={vi.fn()} currentShift={null} onSaved={onSaved} />);

    const select = await screen.findByRole("combobox", { name: /Punto de emisión/i });
    expect(screen.getByRole("option", { name: "P001 · Caja Principal — Sucursal Centro" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "P002 · Caja Secundaria — Sucursal Centro" })).toBeInTheDocument();

    fireEvent.change(select, { target: { value: "P002" } });
    fireEvent.click(screen.getByRole("button", { name: /Guardar/i }));

    expect(getEmissionPoint("tenant_test")).toBe("P002");
    expect(onSaved).toHaveBeenCalledWith("P002");
  });

  it("falls back to manual input when loading emission points fails", async () => {
    apiMock.fetchTenantEmissionPoints.mockRejectedValue(new Error("Network error"));
    render(<DeviceSettingsDialog open onClose={vi.fn()} currentShift={null} onSaved={vi.fn()} />);

    const input = await screen.findByLabelText(/Punto de emisión/i);
    await waitFor(() => expect(input.tagName).toBe("INPUT"));
    expect(screen.getByText(/4 caracteres alfanuméricos/i)).toBeInTheDocument();
  });

  it("blocks changes when a shift is open", async () => {
    apiMock.fetchTenantEmissionPoints.mockResolvedValue([]);
    setEmissionPoint("tenant_test", "P001");
    const onSaved = vi.fn();
    render(
      <DeviceSettingsDialog
        open
        onClose={vi.fn()}
        currentShift={{ id: "s1", status: "OPEN", opening_cash: 0 } as any}
        onSaved={onSaved}
      />,
    );

    await screen.findByLabelText(/Punto de emisión/i);
    expect(screen.getByRole("button", { name: /Guardar/i })).toBeDisabled();
    expect(screen.getByText(/Cierra el turno antes de cambiar el punto de emisión/i)).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("rejects invalid manual format", async () => {
    apiMock.fetchTenantEmissionPoints.mockResolvedValue([]);
    const onSaved = vi.fn();
    render(<DeviceSettingsDialog open onClose={vi.fn()} currentShift={null} onSaved={onSaved} />);

    const input = await screen.findByLabelText(/Punto de emisión/i);
    fireEvent.change(input, { target: { value: "M-1" } });
    fireEvent.click(screen.getByRole("button", { name: /Guardar/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/4 caracteres alfanuméricos/i);
    expect(onSaved).not.toHaveBeenCalled();
  });
});
