import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import DeviceSettingsDialog from "./DeviceSettingsDialog";
import { getEmissionPoint, setEmissionPoint } from "../../lib/emissionPoint";

const apiMock = vi.hoisted(() => ({
  resolveTenantId: vi.fn(() => "tenant_test"),
  fetchTenantEmissionPoints: vi.fn(),
  getShiftSettings: vi.fn(),
  upsertShiftSettings: vi.fn(),
}));

const authState = vi.hoisted(() => ({ roles: ["MANAGER"] as string[] }));

vi.mock("../../lib/api", () => ({
  resolveTenantId: apiMock.resolveTenantId,
  fetchTenantEmissionPoints: apiMock.fetchTenantEmissionPoints,
  getShiftSettings: apiMock.getShiftSettings,
  upsertShiftSettings: apiMock.upsertShiftSettings,
}));

vi.mock("../../store/auth", () => ({
  useAuthStore: (sel: (s: any) => unknown) => sel({ roles: authState.roles }),
}));

describe("DeviceSettingsDialog (SPEC-WRTL15)", () => {
  beforeEach(() => {
    localStorage.clear();
    authState.roles = ["MANAGER"];
    apiMock.fetchTenantEmissionPoints.mockReset();
    apiMock.getShiftSettings.mockReset();
    apiMock.upsertShiftSettings.mockReset();
    apiMock.getShiftSettings.mockResolvedValue({
      tenant_id: "tenant_test",
      emission_point: "P001",
      mode: "PARALLEL",
    });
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

  it("loads the shift mode and lets MANAGER apply SEQUENTIAL for the point (SPEC-WRTL26)", async () => {
    apiMock.fetchTenantEmissionPoints.mockResolvedValue([]);
    apiMock.upsertShiftSettings.mockResolvedValue({
      tenant_id: "tenant_test",
      emission_point: "P001",
      mode: "SEQUENTIAL",
    });
    render(<DeviceSettingsDialog open onClose={vi.fn()} currentShift={null} onSaved={vi.fn()} />);

    const modeSelect = await screen.findByLabelText(/Modalidad de caja/i);
    await waitFor(() => expect(modeSelect).not.toBeDisabled());
    expect(apiMock.getShiftSettings).toHaveBeenCalledWith("P001");
    expect(modeSelect).toHaveValue("PARALLEL");

    fireEvent.change(modeSelect, { target: { value: "SEQUENTIAL" } });
    fireEvent.click(screen.getByRole("button", { name: /Aplicar modalidad/i }));

    await waitFor(() => expect(apiMock.upsertShiftSettings).toHaveBeenCalled());
    expect(apiMock.upsertShiftSettings).toHaveBeenCalledWith({
      emission_point: "P001",
      mode: "SEQUENTIAL",
    });
    expect(await screen.findByRole("status")).toHaveTextContent(/Modalidad Secuencial aplicada para P001/i);
  });

  it("shows shift mode read-only to CASHIER (SPEC-WRTL26)", async () => {
    authState.roles = ["CASHIER"];
    apiMock.fetchTenantEmissionPoints.mockResolvedValue([]);
    render(<DeviceSettingsDialog open onClose={vi.fn()} currentShift={null} onSaved={vi.fn()} />);

    const modeSelect = await screen.findByLabelText(/Modalidad de caja/i);
    expect(modeSelect).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Aplicar modalidad/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Solo un gerente o administrador puede cambiar la modalidad de caja/i)).toBeInTheDocument();
  });

  it("maps the sequential settings conflict to an actionable message (SPEC-WRTL26)", async () => {
    apiMock.fetchTenantEmissionPoints.mockResolvedValue([]);
    apiMock.upsertShiftSettings.mockRejectedValue(
      Object.assign(new Error("Conflict"), {
        status: 409,
        type: "https://wearemobi.com/errors/sequential-shift-settings-conflict",
      }),
    );
    render(<DeviceSettingsDialog open onClose={vi.fn()} currentShift={null} onSaved={vi.fn()} />);

    const modeSelect = await screen.findByLabelText(/Modalidad de caja/i);
    await waitFor(() => expect(modeSelect).not.toBeDisabled());
    fireEvent.change(modeSelect, { target: { value: "SEQUENTIAL" } });
    fireEvent.click(screen.getByRole("button", { name: /Aplicar modalidad/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/más de un turno abierto en este punto/i);
    expect(screen.queryByText(/^Conflict$/)).not.toBeInTheDocument();
  });
});
