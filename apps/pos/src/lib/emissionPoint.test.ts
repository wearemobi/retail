import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_EMISSION_POINT,
  getEmissionPoint,
  isValidEmissionPoint,
  readUrlEmissionPoint,
  setEmissionPoint,
  syncUrlEmissionPoint,
} from "@wearemobi/satellite";

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState({}, "", "/");
});

afterEach(() => {
  localStorage.clear();
  window.history.replaceState({}, "", "/");
});

describe("emissionPoint (SPEC-WRTL10)", () => {
  it("defaults to P001", () => {
    expect(DEFAULT_EMISSION_POINT).toBe("P001");
    expect(getEmissionPoint("tenant_test")).toBe("P001");
  });

  it("validates emission points", () => {
    expect(isValidEmissionPoint("P002")).toBe(true);
    expect(isValidEmissionPoint("p002")).toBe(true);
    expect(isValidEmissionPoint("M-1")).toBe(false);
    expect(isValidEmissionPoint("")).toBe(false);
  });

  it("reads a valid ?ep= from the URL", () => {
    window.history.replaceState({}, "", "/?ep=P002");
    expect(readUrlEmissionPoint()).toBe("P002");
  });

  it("normalizes ?ep= to upper case", () => {
    window.history.replaceState({}, "", "/?ep=p003");
    expect(readUrlEmissionPoint()).toBe("P003");
  });

  it("returns empty for an invalid ?ep=", () => {
    window.history.replaceState({}, "", "/?ep=bad");
    expect(readUrlEmissionPoint()).toBe("");
  });

  it("syncs a valid URL emission point to storage", () => {
    window.history.replaceState({}, "", "/?ep=P002");
    expect(syncUrlEmissionPoint("tenant_test")).toBe("P002");
    expect(getEmissionPoint("tenant_test")).toBe("P002");
  });

  it("does not corrupt storage when ?ep= is invalid", () => {
    setEmissionPoint("tenant_test", "P003");
    window.history.replaceState({}, "", "/?ep=BAD!");
    const before = getEmissionPoint("tenant_test");
    expect(syncUrlEmissionPoint("tenant_test")).toBe(before);
    expect(getEmissionPoint("tenant_test")).toBe(before);
  });

  it("falls back to P001 when nothing is stored", () => {
    window.history.replaceState({}, "", "/");
    expect(syncUrlEmissionPoint("tenant_test")).toBe("P001");
  });
});
