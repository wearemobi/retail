import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  amendShiftCount,
  closeZ,
  fetchPendingFinishedShift,
  finishShift,
  getPendingZ,
  getShiftSettings,
  getZClosure,
  shiftApi,
} from "../src/lib/api";

const authState = vi.hoisted(() => ({
  token: "tok-shift-test",
  businessId: "biz-1",
  logout: vi.fn(),
}));

vi.mock("../src/store/auth", () => ({
  storedBusinessId: () => "",
  useAuthStore: {
    getState: () => authState,
  },
}));

function jsonResponse(body: unknown, status = 200, contentType = "application/json") {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": contentType },
  });
}

function problemResponse(status: number, type: string, detail: string) {
  return jsonResponse(
    {
      type,
      title: "Error",
      status,
      detail,
    },
    status,
    "application/problem+json",
  );
}

describe("shift API helpers (SPEC-WRTL29)", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("ware-pos.tenant", "tenant_test");
    authState.token = "tok-shift-test";
    authState.logout.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("exposes all 6 new helpers alongside legacy methods on shiftApi", () => {
    expect(shiftApi.finishShift).toBe(finishShift);
    expect(shiftApi.amendShiftCount).toBe(amendShiftCount);
    expect(shiftApi.fetchPendingFinishedShift).toBe(fetchPendingFinishedShift);
    expect(shiftApi.getPendingZ).toBe(getPendingZ);
    expect(shiftApi.closeZ).toBe(closeZ);
    expect(shiftApi.getZClosure).toBe(getZClosure);
    expect(typeof shiftApi.closeShift).toBe("function");
    expect(typeof shiftApi.handoffShift).toBe("function");
    expect(typeof shiftApi.openShift).toBe("function");
    expect(typeof shiftApi.getShiftSettings).toBe("function");
    expect(typeof shiftApi.recordShiftMovement).toBe("function");
  });

  it("finishShift posts to /v1/shifts/{id}/finish preserving 10^-4 integers and headers", async () => {
    const payload = {
      shift: {
        id: "shift/1",
        status: "FINISHED",
        opening_cash: 100000,
        expected_cash: 160000,
        counted_cash: 155000,
        difference_cash: -5000,
        difference_reason: "faltante de cambio",
      },
      report: {
        shift: { id: "shift/1", status: "FINISHED", opening_cash: 100000 },
        movements: [],
      },
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(payload));
    vi.stubGlobal("fetch", fetchMock);

    const result = await finishShift("shift/1", {
      counted_cash: 155000,
      difference_reason: "faltante de cambio",
      notes: "Cierre de turno tarde",
    });

    expect(result).toEqual(payload);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/v1\/shifts\/shift%2F1\/finish$/);
    expect(init.method).toBe("POST");
    const headers = init.headers as Headers;
    expect(headers.get("X-Tenant-Id")).toBe("tenant_test");
    expect(headers.get("Authorization")).toBe("Bearer tok-shift-test");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({
      counted_cash: 155000,
      difference_reason: "faltante de cambio",
      notes: "Cierre de turno tarde",
    });
  });

  it("amendShiftCount posts to /v1/shifts/{id}/amend-count with audited payload", async () => {
    const payload = {
      shift: {
        id: "shift-9",
        status: "FINISHED",
        opening_cash: 100000,
        original_counted_cash: 155000,
        counted_cash: 160000,
        difference_cash: 0,
        count_amend_reason: "billete doblado",
        count_amend_evidence_ref: "ACTA-01",
      },
      report: {
        shift: { id: "shift-9", status: "FINISHED", opening_cash: 100000 },
        movements: [],
      },
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(payload));
    vi.stubGlobal("fetch", fetchMock);

    const result = await amendShiftCount("shift-9", {
      counted_cash: 160000,
      reason: "billete doblado",
      evidence_ref: "ACTA-01",
    });

    expect(result).toEqual(payload);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/v1\/shifts\/shift-9\/amend-count$/);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      counted_cash: 160000,
      reason: "billete doblado",
      evidence_ref: "ACTA-01",
    });
  });

  it("fetchPendingFinishedShift queries FINISHED shifts, filters status === FINISHED, and returns first or null", async () => {
    const finishedShift = { id: "shift-fin", status: "FINISHED", opening_cash: 50000 };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          items: [
            { id: "shift-open", status: "OPEN", opening_cash: 50000 },
            finishedShift,
            { id: "shift-fin-2", status: "FINISHED", opening_cash: 60000 },
          ],
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ items: [] }));
    vi.stubGlobal("fetch", fetchMock);

    const found = await fetchPendingFinishedShift("op1", "M001");
    expect(found).toEqual(finishedShift);

    const [url] = fetchMock.mock.calls[0] as [string];
    const parsed = new URL(url, "https://api.test");
    expect(parsed.pathname).toBe("/v1/shifts");
    expect(parsed.searchParams.get("status")).toBe("FINISHED");
    expect(parsed.searchParams.get("operator_id")).toBe("op1");
    expect(parsed.searchParams.get("emission_point")).toBe("M001");
    expect(parsed.searchParams.get("limit")).toBe("10");

    const none = await fetchPendingFinishedShift("op1", "M001");
    expect(none).toBeNull();
  });

  it("getPendingZ sends emission_point and includes business_id only when non-empty", async () => {
    const pending = {
      emission_point: "M001",
      can_close: true,
      open_shift_count: 0,
      finished_shift_count: 1,
      open_shifts: [],
      operators: [],
      totals: {
        opening_cash: 100000,
        cash_sales: 50000,
        card_sales: 0,
        transfer_sales: 0,
        total_sales: 50000,
        cash_in: 0,
        cash_out: 0,
        expected_cash: 150000,
        counted_cash: 150000,
        difference_cash: 0,
      },
    };
    const fetchMock = vi.fn().mockImplementation(async () => jsonResponse(pending));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getPendingZ("M001")).resolves.toEqual(pending);
    await getPendingZ("M001", "   ");
    await getPendingZ("M001", "  biz-42  ");

    const url1 = new URL(String(fetchMock.mock.calls[0][0]), "https://api.test");
    expect(url1.pathname).toBe("/v1/shifts/z-pending");
    expect(url1.searchParams.get("emission_point")).toBe("M001");
    expect(url1.searchParams.has("business_id")).toBe(false);

    const url2 = new URL(String(fetchMock.mock.calls[1][0]), "https://api.test");
    expect(url2.searchParams.has("business_id")).toBe(false);

    const url3 = new URL(String(fetchMock.mock.calls[2][0]), "https://api.test");
    expect(url3.searchParams.get("emission_point")).toBe("M001");
    expect(url3.searchParams.get("business_id")).toBe("biz-42");
  });

  it("closeZ posts to /v1/shifts/z-close and returns consolidated ZClosureReport", async () => {
    const closureReport = {
      closure: {
        id: "z-1",
        emission_point: "M001",
        z_folio: 42,
        closed_by_user_id: "mgr-1",
        closed_at: "2026-12-29T20:00:00Z",
        shift_count: 2,
        totals: {
          opening_cash: 200000,
          cash_sales: 300000,
          card_sales: 100000,
          transfer_sales: 0,
          total_sales: 400000,
          cash_in: 0,
          cash_out: 0,
          expected_cash: 500000,
          counted_cash: 500000,
          difference_cash: 0,
        },
      },
      operators: [],
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(closureReport));
    vi.stubGlobal("fetch", fetchMock);

    const result = await closeZ({
      emission_point: "M001",
      business_id: "biz-1",
      notes: "Cierre diario",
    });

    expect(result).toEqual(closureReport);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/v1\/shifts\/z-close$/);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      emission_point: "M001",
      business_id: "biz-1",
      notes: "Cierre diario",
    });
  });

  it("getZClosure fetches /v1/shifts/z-closures/{id} with URL encoding", async () => {
    const closureReport = {
      closure: {
        id: "z/42",
        emission_point: "M001",
        z_folio: 42,
        closed_by_user_id: "mgr-1",
        closed_at: "2026-12-29T20:00:00Z",
        shift_count: 1,
        totals: {
          opening_cash: 100000,
          cash_sales: 0,
          card_sales: 0,
          transfer_sales: 0,
          total_sales: 0,
          cash_in: 0,
          cash_out: 0,
          expected_cash: 100000,
          counted_cash: 100000,
          difference_cash: 0,
        },
      },
      operators: [],
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(closureReport));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getZClosure("z/42")).resolves.toEqual(closureReport);
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toMatch(/\/v1\/shifts\/z-closures\/z%2F42$/);
  });

  it("getShiftSettings passes through ShiftPolicy fields without stripping them", async () => {
    const settings = {
      tenant_id: "tenant_test",
      emission_point: "M001",
      mode: "SEQUENTIAL",
      strategy: "STRICT_SUPERVISOR",
      block_next_operator_while_finished: true,
      allow_same_operator_reopen_before_z: false,
      allow_supervisor_finish_open: true,
      allow_admin_amend_count: false,
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(settings));
    vi.stubGlobal("fetch", fetchMock);

    const result = await getShiftSettings("M001");
    expect(result).toEqual(settings);
  });

  it("propagates RFC 7807 status and type for 403, 409 and 422 errors", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        problemResponse(
          403,
          "https://wearemobi.com/errors/amend-count-forbidden",
          "Policy forbids count amendment",
        ),
      )
      .mockResolvedValueOnce(
        problemResponse(
          409,
          "https://wearemobi.com/errors/z-open-shifts-pending",
          "Open shifts still exist",
        ),
      )
      .mockResolvedValueOnce(
        problemResponse(
          422,
          "https://wearemobi.com/errors/difference-reason-required",
          "Reason is required",
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      amendShiftCount("s1", { counted_cash: 100000, reason: "ajuste" }),
    ).rejects.toMatchObject({
      status: 403,
      type: "https://wearemobi.com/errors/amend-count-forbidden",
    });

    await expect(closeZ({ emission_point: "M001" })).rejects.toMatchObject({
      status: 409,
      type: "https://wearemobi.com/errors/z-open-shifts-pending",
    });

    await expect(finishShift("s1", { counted_cash: 90000 })).rejects.toMatchObject({
      status: 422,
      type: "https://wearemobi.com/errors/difference-reason-required",
    });
  });
});
