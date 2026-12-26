import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  PinModal,
  PIN_MAX_LENGTH,
  PIN_MIN_LENGTH,
  isValidPinLength,
} from "@wearemobi/satellite";
import type { Cashier, PinLoginResponse } from "@wearemobi/satellite";

const cashier = {
  id: "op-1",
  username: "cajero01",
  display_name: "Cajero Uno",
} as Cashier;

function renderPinModal() {
  const loginWithPin = vi.fn().mockResolvedValue({} as PinLoginResponse);
  render(
    <PinModal
      cashier={cashier}
      tenantId="tenant_demo_sv"
      onClose={vi.fn()}
      onLoginSuccess={vi.fn()}
      loginWithPin={loginWithPin}
    />,
  );
  return { loginWithPin };
}

function typePin(digits: string) {
  for (const digit of digits) {
    fireEvent.click(screen.getByRole("button", { name: digit }));
  }
}

function submitButton() {
  return screen.getByRole("button", { name: "Entrar" });
}

afterEach(() => {
  cleanup();
});

// Regression: retail#53
describe("PinModal PIN length 4-6 (SPEC-W249)", () => {
  it("exposes the shared 4-6 contract", () => {
    expect(PIN_MIN_LENGTH).toBe(4);
    expect(PIN_MAX_LENGTH).toBe(6);
    expect(isValidPinLength("123")).toBe(false);
    expect(isValidPinLength("1234")).toBe(true);
    expect(isValidPinLength("12345")).toBe(true);
    expect(isValidPinLength("123456")).toBe(true);
    expect(isValidPinLength("1234567")).toBe(false);
  });

  it("shows the 4 to 6 digit help text", () => {
    renderPinModal();
    expect(screen.getByText("Digita tu PIN de 4 a 6 dígitos")).toBeInTheDocument();
  });

  it("renders at most PIN_MAX_LENGTH indicator dots", () => {
    renderPinModal();
    expect(screen.getByTestId("pin-dot-5")).toBeInTheDocument();
    expect(screen.queryByTestId("pin-dot-6")).not.toBeInTheDocument();
  });

  it("keeps submit disabled with 3 digits", () => {
    renderPinModal();
    typePin("123");
    expect(submitButton()).toBeDisabled();
  });

  it("enables and submits a 4 digit PIN", async () => {
    const { loginWithPin } = renderPinModal();
    typePin("1234");
    expect(submitButton()).toBeEnabled();
    fireEvent.click(submitButton());
    await waitFor(() => expect(loginWithPin).toHaveBeenCalledWith("cajero01", "1234"));
  });

  it("enables and submits a 5 digit PIN", async () => {
    const { loginWithPin } = renderPinModal();
    typePin("12345");
    expect(submitButton()).toBeEnabled();
    fireEvent.click(submitButton());
    await waitFor(() => expect(loginWithPin).toHaveBeenCalledWith("cajero01", "12345"));
  });

  it("keeps a 6 digit PIN working", async () => {
    const { loginWithPin } = renderPinModal();
    typePin("123456");
    expect(submitButton()).toBeEnabled();
    fireEvent.click(submitButton());
    await waitFor(() => expect(loginWithPin).toHaveBeenCalledWith("cajero01", "123456"));
  });

  it("truncates a 7 digit PIN to 6", async () => {
    const { loginWithPin } = renderPinModal();
    typePin("1234567");
    fireEvent.click(submitButton());
    await waitFor(() => expect(loginWithPin).toHaveBeenCalledWith("cajero01", "123456"));
  });
});
