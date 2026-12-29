import { createMobiApiClient, parseApiError, type paths } from "@wearemobi/api";
import type { Cashier, PinLoginResponse } from "@wearemobi/satellite";
import {
  getEmissionPoint as getStoredEmissionPoint,
  setEmissionPoint as setStoredEmissionPoint,
  syncUrlEmissionPoint,
} from "@wearemobi/satellite";
import type {
  AmendShiftCountInput,
  CashShift,
  CashShiftMovement,
  CashShiftReport,
  CashShiftSettings,
  CloseShiftInput,
  CloseZInput,
  FinishShiftInput,
  FinishShiftResult,
  HandoffShiftInput,
  HandoffShiftResult,
  OpenShiftInput,
  RecordShiftMovementInput,
  ShiftApiAdapter,
  ShiftMode,
  TenantEmissionPointOption,
  ZClosureReport,
  ZPendingReport,
} from "@wearemobi/pay/shift";

export type {
  AmendShiftCountInput,
  CashShift,
  CashShiftMovement,
  CashShiftReport,
  CashShiftSettings,
  CloseZInput,
  FinishShiftInput,
  FinishShiftResult,
  HandoffShiftInput,
  HandoffShiftResult,
  ShiftMode,
  ShiftMovementSummary,
  ShiftMovementType,
  ShiftPolicy,
  ShiftPolicyPreset,
  ShiftSettings,
  ShiftStatus,
  TenantEmissionPointOption,
  ZClosure,
  ZClosureReport,
  ZClosureTotals,
  ZOpenShiftSummary,
  ZOperatorReport,
  ZPendingReport,
} from "@wearemobi/pay/shift";

import { storedBusinessId, useAuthStore } from "../store/auth";
import {
  cacheCatalog,
  cacheCustomers,
  getCachedCatalog,
  getCachedCustomers,
  isNetworkError,
  listOfflineSales,
  markOfflineSaleError,
  removeOfflineSale,
  type OfflineSaleRecord,
} from "./offlineStore";
import { fromScaled, toScaled } from "./quantity";
import { resolveTenantId } from "./tenant";

export { TENANT_STORAGE_KEY, resolveTenantId } from "./tenant";
export const WAREHOUSE_ID = "WH-MAIN";

export function getCurrentEmissionPoint(): string {
  return getStoredEmissionPoint(resolveTenantId());
}

export const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ??
  (import.meta.env.MODE === "development" ? "" : "https://api.mobiware.app");

const LOGIN_PIN_PATH = "/v1/auth/login-pin";

/** True when the request targets the PIN login endpoint itself. */
function isPinLoginRequest(url: string): boolean {
  try {
    return new URL(url).pathname === LOGIN_PIN_PATH;
  } catch {
    return url.split("?")[0].endsWith(LOGIN_PIN_PATH);
  }
}

export function createApiClient(options: {
  resolveTenantId: () => string;
  getToken: () => string | null;
  onUnauthorized?: () => void;
  baseUrl?: string;
}) {
  const envBaseUrl = (
    import.meta as unknown as { env?: { VITE_API_BASE_URL?: string } }
  ).env?.VITE_API_BASE_URL;

  const baseUrl = options.baseUrl ?? envBaseUrl ?? "https://api.mobiware.app";

  const client = createMobiApiClient({
    baseUrl,
    getToken: options.getToken,
    getTenantId: options.resolveTenantId,
  });

  let lastRejectedToken: string | null = null;

  client.use({
    onResponse({ request, response }) {
      if (response.status !== 401) {
        return response;
      }
      // A rejected PIN must surface as "PIN incorrecto", not as a session
      // expiry: the login screen intentionally holds no token.
      if (isPinLoginRequest(request.url)) {
        return response;
      }
      const token = options.getToken();
      if (!token || token === lastRejectedToken) {
        return response;
      }
      // Several requests may be in flight when the session dies; notify once
      // per token so polling cannot trigger repeated logout cascades.
      lastRejectedToken = token;
      options.onUnauthorized?.();
      return response;
    },
  });

  return client;
}

export type ApiClient = ReturnType<typeof createApiClient>;

export const VAULT_BASE_URL = (
  (import.meta.env.VITE_VAULT_BASE_URL as string | undefined) ??
  "https://ware.mobiware.app"
).replace(/\/+$/, "");

export function resolveVaultUrl(
  downloadUrl: string,
  baseUrl: string = VAULT_BASE_URL,
): string {
  const trimmed = downloadUrl.trim();
  if (!trimmed) return "";
  if (
    /^https?:\/\//i.test(trimmed) ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("blob:")
  ) {
    return trimmed;
  }
  const cleanBase = baseUrl.replace(/\/+$/, "");
  if (!cleanBase) return trimmed;
  return trimmed.startsWith("/") ? `${cleanBase}${trimmed}` : `${cleanBase}/${trimmed}`;
}

export const api = createApiClient({
  resolveTenantId,
  getToken: () => useAuthStore.getState().token,
  onUnauthorized: () => useAuthStore.getState().logout(),
  baseUrl: API_BASE_URL,
});

export type { Cashier, PinLoginResponse };

export type InventoryResponse =
  paths["/v1/inventory/products"]["get"]["responses"]["200"]["content"]["application/json"];

export type TaxType = "TAXABLE" | "EXEMPT" | "NON_SUBJECT";
export type RetailStorageType = "AMBIENT" | "REFRIGERATED" | "FROZEN";

export interface Product {
  id?: string;
  sku?: string;
  name?: string;
  description?: string;
  category_id?: string | null;
  category_name?: string | null;
  image_file_id?: string | null;
  storage_type?: RetailStorageType;
  is_perishable?: boolean;
  shelf_life_days?: number | null;
  is_favorite?: boolean;
  base_price?: number;
  effective_price?: number | null;
  effective_price_usd?: number | null;
  stock_quantity?: number | null;
  stock?: number | null;
  is_active?: boolean;
  is_weighable?: boolean;
  unit_of_measure?: string;
  tax_type?: TaxType | string;
  primary_barcode?: string | null;
  status?: "ACTIVE" | "INACTIVE";
  track_inventory?: boolean;
  product_type?: string;
  sort_order?: number;
}

export type Customer = NonNullable<
  paths["/v1/customers"]["get"]["responses"]["200"]["content"]["application/json"]["items"]
>[number];

export type CustomersResponse =
  paths["/v1/customers"]["get"]["responses"]["200"]["content"]["application/json"];

export interface CheckoutRequest {
  business_id?: string;
  warehouse_id?: string;
  emission_point: string;
  payment_method: string;
  document_type: string;
  currency?: string;
  customer_id?: string;
  items: Array<{
    sku: string;
    description?: string;
    quantity: number;
    unit_price: number;
    discount_amount?: number;
  }>;
  occurred_at?: string;
}

export type CheckoutResponse =
  paths["/v1/pos/checkout"]["post"]["responses"]["200"]["content"]["application/json"];

type OrdersListPayload =
  paths["/v1/orders"]["get"]["responses"]["200"]["content"]["application/json"];

export type Order = NonNullable<OrdersListPayload["items"]>[number];

type OrderDetailPayload =
  paths["/v1/orders/{id}"]["get"]["responses"]["200"]["content"]["application/json"];

export type OrderDetailResponse = OrderDetailPayload;

export type OrderItem = NonNullable<OrderDetailPayload["items"]>[number];

export interface OrderCheckoutRequest {
  document_type: "01" | "03" | "NONE";
  emission_point?: string;
  payments?: Array<{
    payment_method: "CASH" | "CREDIT_CARD" | "DEBIT_CARD" | "TRANSFER";
    amount: string | number;
    reference?: string;
  }>;
  customer?: {
    customer_id?: string;
    name?: string;
    tax_id?: string;
    document_type?: string;
    [key: string]: unknown;
  };
  tip_amount?: string | number;
  notes?: string;
  occurred_at?: string;
}

export type OrderCheckoutResponse =
  paths["/v1/orders/{id}/checkout"]["post"]["responses"]["200"]["content"]["application/json"];

export interface Business {
  id?: string;
  tenant_id?: string;
  name?: string;
  display_prefix?: string;
  status?: "ACTIVE" | "INACTIVE";
  created_at?: string;
  updated_at?: string;
}

// --- SPEC-W135 / WRTL4: Cash Shifts ---
export interface CalculateCartItemInput {
  sku: string;
  description?: string;
  quantity: number;
  unit_price: number;
  discount_amount?: number;
}

export interface CartQuote {
  subtotal: number;
  taxTotal: number;
  discountTotal: number;
  totalAmount: number;
}

function toScaledInt(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return Math.trunc(parsed);
  }
  return 0;
}

function normalizeCartQuote(payload: unknown): CartQuote {
  const record = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const cart = record.cart && typeof record.cart === "object"
    ? (record.cart as Record<string, unknown>)
    : record;
  return {
    subtotal: toScaledInt(cart.subtotal),
    taxTotal: toScaledInt(cart.tax_total ?? cart.taxTotal),
    discountTotal: toScaledInt(cart.discount_total ?? cart.discountTotal),
    totalAmount: toScaledInt(cart.total_amount ?? cart.totalAmount),
  };
}

/**
 * Calculates cart totals authoritatively via wared (`POST /v1/pos/calculate`).
 * Pass an AbortSignal to cancel stale requests when the cart changes.
 */
export async function calculateCart(
  items: CalculateCartItemInput[],
  customerId?: string,
  signal?: AbortSignal,
): Promise<CartQuote> {
  const tenantId = resolveTenantId();
  const token = useAuthStore.getState().token;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Tenant-Id": tenantId,
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${API_BASE_URL}/v1/pos/calculate`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      customer_id: customerId || undefined,
      items,
    }),
    signal,
  });

  if (!response.ok) {
    throw new Error(await parseApiError(response, "No se pudo calcular el carrito."));
  }

  const payload: unknown = await response.json();
  return normalizeCartQuote(payload);
}

export interface TenantFiscalProfile {
  countryCode: string;
  legalName?: string;
  tradeName?: string;
  nit?: string;
  nrc?: string;
  address?: string;
  ambiente?: "00" | "01";
  allowDeferredDte: boolean;
}

let cachedFiscalProfile: TenantFiscalProfile | null = null;
let cachedFiscalProfileTenant = "";

function extractFiscalString(record: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim() !== "") {
      return value.trim();
    }
  }
  return undefined;
}

/**
 * Resolves the tenant fiscal identity from `/v1/organization` (SPEC-WRTL19 / WRTL20).
 * Cached per tenant to avoid redundant requests on cart/receipt renders.
 */
export async function fetchTenantFiscalProfile(): Promise<TenantFiscalProfile | null> {
  const tenantId = resolveTenantId();
  if (cachedFiscalProfile !== null && cachedFiscalProfileTenant === tenantId) {
    return cachedFiscalProfile;
  }

  const { data, error } = await looseGetApi.GET("/v1/organization", {
    params: {
      header: { "X-Tenant-Id": tenantId },
      query: {},
    },
  });

  if (error || !data || typeof data !== "object") {
    return null;
  }

  const record = data as Record<string, unknown>;
  const meta =
    record.fiscal_metadata && typeof record.fiscal_metadata === "object"
      ? (record.fiscal_metadata as Record<string, unknown>)
      : {};
  const rawAmbiente = extractFiscalString(record, "ambiente", "environment") ??
    extractFiscalString(meta, "ambiente", "environment");
  const ambiente: "00" | "01" | undefined =
    rawAmbiente === "00" || rawAmbiente === "sandbox"
      ? "00"
      : rawAmbiente === "01" || rawAmbiente === "production"
        ? "01"
        : undefined;

  const profile: TenantFiscalProfile = {
    countryCode: extractFiscalString(record, "country_code") ?? "",
    legalName: extractFiscalString(record, "legal_name", "name"),
    tradeName: extractFiscalString(record, "commercial_name", "trade_name") ??
      extractFiscalString(meta, "nombreComercial", "trade_name"),
    nit: extractFiscalString(record, "tax_id", "nit"),
    nrc: extractFiscalString(record, "nrc") ?? extractFiscalString(meta, "nrc"),
    address:
      extractFiscalString(record, "address_complement", "address") ??
      extractFiscalString(meta, "complemento", "direccion", "address"),
    ambiente,
    allowDeferredDte: meta.allow_deferred_dte === true,
  };
  cachedFiscalProfile = profile;
  cachedFiscalProfileTenant = tenantId;
  return profile;
}

/**
 * Resolves the tenant country code from the organization profile.
 * Cached per tenant to avoid blocking cart interactions.
 */
export async function fetchTenantCountryCode(): Promise<string> {
  const profile = await fetchTenantFiscalProfile();
  return profile?.countryCode ?? "";
}

/** @internal test-only reset for country-code / fiscal profile cache. */
export function _resetTenantCountryCodeCache(): void {
  cachedFiscalProfile = null;
  cachedFiscalProfileTenant = "";
}

export const RETAIL_APP_ID = "ware-retail";

export async function fetchCashiers(): Promise<Array<Cashier & { id: string }>> {
  const { data, error } = await api.GET("/v1/auth/cashiers", {
    params: { header: { "X-Tenant-Id": resolveTenantId() } },
  });
  if (error || !data) {
    throw new Error("No fue posible cargar los operadores de este tenant.");
  }
  return (data.cashiers ?? []).map((cashier) => ({
    ...cashier,
    id: cashier.id ?? "",
  }));
}

export async function loginWithPin(username: string, pin: string): Promise<PinLoginResponse> {
  const { data, error, response } = await api.POST("/v1/auth/login-pin", {
    params: { header: { "X-Tenant-Id": resolveTenantId() } },
    body: { username, pin },
  });
  if (error || !data) {
    const detail =
      response.status === 401
        ? "PIN incorrecto para este operador."
        : "No fue posible iniciar sesión.";
    throw new Error(detail);
  }
  return data;
}

type LooseGetClient = {
  GET: (
    url: string,
    options: {
      params: {
        header: { "X-Tenant-Id": string };
        query: Record<string, string | number | boolean | undefined>;
      };
    },
  ) => Promise<{ data?: unknown; error?: unknown }>;
};


export interface FetchProductsOptions {
  categoryId?: string;
  onlyFavorites?: boolean;
  businessId?: string;
}

export interface BarcodeLookup {
  product: Product;
  barcode: {
    id?: string;
    code: string;
    barcode_type?: string;
    label?: string;
    pack_quantity?: number;
    pack_quantity_units?: number;
    is_primary?: boolean;
  };
}

const looseGetApi = api as unknown as LooseGetClient;
const vaultImageCache = new Map<string, string>();

function normalizeProducts(data: unknown): Product[] {
  if (Array.isArray(data)) return data as Product[];
  if (data && typeof data === "object") {
    const record = data as { items?: unknown; products?: unknown };
    if (Array.isArray(record.items)) return record.items as Product[];
    if (Array.isArray(record.products)) return record.products as Product[];
  }
  return [];
}

function productCacheKey(product: Product): string {
  return product.sku || product.id || product.name || "";
}

function warmCatalogCache(tenantId: string, products: Product[]): void {
  if (products.length === 0) return;
  const map = new Map(getCachedCatalog(tenantId).map((product) => [productCacheKey(product), product]));
  for (const product of products) {
    const key = productCacheKey(product);
    if (key) map.set(key, product);
  }
  cacheCatalog(tenantId, Array.from(map.values()));
}

export function normalizeTaxType(value: unknown): TaxType {
  return value === "EXEMPT" || value === "NON_SUBJECT" ? value : "TAXABLE";
}

export function productUnitPrice(product: Product): number {
  return product.effective_price ?? product.base_price ?? 0;
}

function isNotFound(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === "object") {
    const status = (error as { status?: unknown; statusCode?: unknown }).status ??
      (error as { statusCode?: unknown }).statusCode;
    if (status === 404 || status === "404") return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /\b404\b/.test(message);
}

export async function fetchVaultDownloadUrl(fileId: string): Promise<string> {
  const cached = vaultImageCache.get(fileId);
  if (cached) return cached;
  const { data, error } = await looseGetApi.GET(`/v1/vault/files/${encodeURIComponent(fileId)}`, {
    params: { header: { "X-Tenant-Id": resolveTenantId() }, query: {} },
  });
  const downloadUrl =
    data && typeof data === "object" ? (data as { download_url?: unknown }).download_url : undefined;
  if (error || typeof downloadUrl !== "string" || !downloadUrl) {
    throw new Error(parseApiError(error, "No fue posible cargar la foto del producto."));
  }
  const resolvedUrl = resolveVaultUrl(downloadUrl);
  vaultImageCache.set(fileId, resolvedUrl);
  return resolvedUrl;
}

export async function fetchProducts(
  search = "",
  options: FetchProductsOptions = {},
): Promise<Product[]> {
  const term = search.trim();
  const tenantId = resolveTenantId();
  const cacheFilters = { categoryId: options.categoryId, onlyFavorites: options.onlyFavorites };
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return getCachedCatalog(tenantId, term, cacheFilters);
  }
  try {
    const businessId =
      options.businessId || useAuthStore.getState().businessId || storedBusinessId(tenantId);
    const { data, error } = await looseGetApi.GET("/v1/retail/products", {
      params: {
        header: { "X-Tenant-Id": tenantId },
        query: {
          warehouse_id: WAREHOUSE_ID,
          business_id: businessId || undefined,
          category_id: options.categoryId || undefined,
          is_favorite: options.onlyFavorites ? true : undefined,
          size: 200,
          sort: "name,asc",
          ...(term ? { search: term } : {}),
        },
      },
    });
    if (error || !data) {
      throw new Error(parseApiError(error, "No fue posible cargar el catálogo de productos."));
    }
    const items = normalizeProducts(data).filter(
      (product) => product.is_active !== false && product.status !== "INACTIVE",
    );
    if (!term && !options.categoryId && !options.onlyFavorites) cacheCatalog(tenantId, items);
    else warmCatalogCache(tenantId, items);
    return items;
  } catch (err) {
    if (isNetworkError(err)) {
      return getCachedCatalog(tenantId, term, cacheFilters);
    }
    throw err;
  }
}

export async function fetchProductBySku(sku: string): Promise<Product | null> {
  const { data, error } = await api.GET("/v1/inventory/products/{sku}", {
    params: {
      header: { "X-Tenant-Id": resolveTenantId() },
      path: { sku },
      query: { warehouse_id: WAREHOUSE_ID },
    },
  });
  if (error || !data) return null;
  return data as Product;
}

export async function resolveProductByBarcode(code: string): Promise<BarcodeLookup | null> {
  const value = code.trim();
  if (!value) return null;
  let response: { data?: unknown; error?: unknown };
  try {
    response = await looseGetApi.GET(
      `/v1/inventory/products/by-barcode/${encodeURIComponent(value)}`,
      {
        params: {
          header: { "X-Tenant-Id": resolveTenantId() },
          query: { warehouse_id: WAREHOUSE_ID },
        },
      },
    );
  } catch (err) {
    if (isNotFound(err)) return null;
    throw new Error(parseApiError(err, "No fue posible resolver el código de barras."));
  }
  if (response.error) {
    if (isNotFound(response.error)) return null;
    throw new Error(
      parseApiError(response.error, "No fue posible resolver el código de barras."),
    );
  }
  const payload = response.data as { product?: unknown; barcode?: unknown } | undefined;
  if (!payload || !payload.product || typeof payload.product !== "object") return null;
  const rawBarcode =
    payload.barcode && typeof payload.barcode === "object"
      ? (payload.barcode as Record<string, unknown>)
      : {};
  return {
    product: payload.product as Product,
    barcode: {
      id: typeof rawBarcode.id === "string" ? rawBarcode.id : undefined,
      code: typeof rawBarcode.code === "string" ? rawBarcode.code : value,
      barcode_type:
        typeof rawBarcode.barcode_type === "string" ? rawBarcode.barcode_type : undefined,
      label: typeof rawBarcode.label === "string" ? rawBarcode.label : undefined,
      pack_quantity: typeof rawBarcode.pack_quantity === "number" ? rawBarcode.pack_quantity : undefined,
      pack_quantity_units:
        typeof rawBarcode.pack_quantity_units === "number" ? rawBarcode.pack_quantity_units : undefined,
      is_primary: typeof rawBarcode.is_primary === "boolean" ? rawBarcode.is_primary : undefined,
    },
  };
}

export async function fetchCustomers(search: string): Promise<Customer[]> {
  const term = search.trim();
  if (term.length < 2) return [];
  const tenantId = resolveTenantId();
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return getCachedCustomers(tenantId, term);
  }
  try {
    const { data, error } = await api.GET("/v1/customers", {
      params: {
        header: { "X-Tenant-Id": tenantId },
        query: { search: term, size: 8, sort: "legal_name,asc" },
      },
    });
    if (error || !data) {
      throw new Error(parseApiError(error, "No fue posible buscar clientes."));
    }
    const items = data.items ?? data.customers ?? [];
    cacheCustomers(tenantId, term, items);
    return items;
  } catch (err) {
    if (isNetworkError(err)) {
      return getCachedCustomers(tenantId, term);
    }
    throw err;
  }
}

export function newOrderIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `pos-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export type CreatePresaleOrderRequest = {
  business_id: string;
  request_id: string;
  organization_id?: string;
  order_type: "DINE_IN" | "TAKEAWAY" | "DELIVERY" | "ECOMMERCE" | "CALL_CENTER";
  source_channel?: "POS" | "WEB" | "KIOSK" | "PHONE" | "API" | "WHATSAPP" | "INSTAGRAM";
  app_id?: string;
  currency_code?: string;
  customer_id?: string;
  customer_name?: string;
  customer_tax_id?: string;
  emission_point?: string;
  warehouse_id?: string;
  notes?: string;
  items: Array<{
    sku: string;
    name?: string;
    quantity: number;
    unit_price: number;
    notes?: string;
  }>;
  payment_status?: string;
};

export async function createPresaleOrder(
  payload: CreatePresaleOrderRequest,
): Promise<Order> {
  const { data, error } = await api.POST("/v1/orders", {
    params: {
      header: { "X-Tenant-Id": resolveTenantId() },
    },
    body: payload as any,
  });
  if (error || !data) {
    throw new Error(parseApiError(error, "No se pudo crear la orden de preventa."));
  }
  return data;
}

export async function submitCheckout(
  payload: CheckoutRequest,
  idempotencyKey = newOrderIdempotencyKey(),
): Promise<CheckoutResponse> {
  const { data, error } = await api.POST("/v1/pos/checkout", {
    params: {
      header: {
        "X-Tenant-Id": resolveTenantId(),
        "Idempotency-Key": idempotencyKey,
      },
    },
    body: payload as any,
  });
  if (error || !data) {
    throw new Error(parseApiError(error, "No fue posible procesar la venta."));
  }
  return data;
}

/**
 * Pending Tienda orders from the Order Master (SPEC-WRTL2): only the
 * ware-retail app orders that still await payment are listed.
 */
export async function fetchPendingRetailOrders(
  search?: string,
  businessId?: string | null,
): Promise<Order[]> {
  const term = (search ?? "").trim();
  const business = (businessId ?? "").trim();
  const { data, error } = await api.GET("/v1/orders", {
    params: {
      header: { "X-Tenant-Id": resolveTenantId() },
      query: {
        app_id: RETAIL_APP_ID,
        payment_status: "UNPAID",
        page: 1,
        size: 50,
        ...(business ? { business } : {}),
        ...(term ? { search: term } : {}),
      },
    },
  });
  if (error || !data) {
    throw new Error(
      parseApiError(error, "No se pudieron cargar las órdenes pendientes."),
    );
  }
  return data.items ?? [];
}

export async function fetchOrderDetail(orderId: string): Promise<OrderDetailResponse> {
  const { data, error } = await api.GET("/v1/orders/{id}", {
    params: {
      header: { "X-Tenant-Id": resolveTenantId() },
      path: { id: orderId },
    },
  });
  if (error || !data) {
    throw new Error(
      parseApiError(error, "No se pudo cargar el detalle de la orden."),
    );
  }
  return data;
}

export async function submitOrderCheckout(
  orderId: string,
  payload: OrderCheckoutRequest,
  idempotencyKey: string,
): Promise<OrderCheckoutResponse> {
  const { data, error } = await api.POST("/v1/orders/{id}/checkout", {
    params: {
      header: {
        "X-Tenant-Id": resolveTenantId(),
        "Idempotency-Key": idempotencyKey,
      },
      path: { id: orderId },
    },
    body: payload as any,
  });
  if (error || !data) {
    throw new Error(parseApiError(error, "No se pudo liquidar la orden."));
  }
  return data;
}

// --- SPEC-WRTL4: shift API helpers (SPEC-W135 backend) ---
async function shiftFetch<T>(path: string, init: RequestInit = {}, fallback: string): Promise<T> {
  const token = useAuthStore.getState().token;
  const headers = new Headers(init.headers);
  headers.set("X-Tenant-Id", resolveTenantId());
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
  if (response.status === 401) {
    useAuthStore.getState().logout();
  }
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!response.ok) {
    const err = new Error(parseApiError(data, fallback)) as Error & { status?: number; type?: string };
    err.status = response.status;
    const problemType = (data as { type?: unknown } | null)?.type;
    if (typeof problemType === "string" && problemType.trim() !== "") {
      err.type = problemType.trim();
    }
    throw err;
  }
  return data as T;
}

function normalizeShiftMode(value: unknown): ShiftMode {
  return value === "SEQUENTIAL" ? "SEQUENTIAL" : "PARALLEL";
}

export async function getCurrentShiftByPoint(
  emissionPoint = getCurrentEmissionPoint(),
): Promise<CashShift | null> {
  const qs = new URLSearchParams({ emission_point: emissionPoint });
  try {
    return await shiftFetch<CashShift>(
      `/v1/shifts/current?${qs.toString()}`,
      {},
      "No se pudo consultar el turno del punto de emisión.",
    );
  } catch (err) {
    if ((err as { status?: number })?.status === 404) return null;
    throw err;
  }
}

export async function getShiftSettings(
  emissionPoint = getCurrentEmissionPoint(),
): Promise<CashShiftSettings> {
  const qs = new URLSearchParams({ emission_point: emissionPoint });
  const data = await shiftFetch<CashShiftSettings>(
    `/v1/shifts/settings?${qs.toString()}`,
    {},
    "No se pudo consultar la modalidad de caja.",
  );
  return { ...(data ?? {}), mode: normalizeShiftMode(data?.mode) };
}

export async function upsertShiftSettings(input: {
  emission_point: string;
  mode: ShiftMode;
}): Promise<CashShiftSettings> {
  const data = await shiftFetch<CashShiftSettings>(
    "/v1/shifts/settings",
    { method: "PUT", body: JSON.stringify(input) },
    "No se pudo guardar la modalidad de caja.",
  );
  return { ...(data ?? {}), mode: normalizeShiftMode(data?.mode) };
}

export async function handoffShift(
  shiftId: string,
  input: HandoffShiftInput,
): Promise<HandoffShiftResult> {
  return shiftFetch<HandoffShiftResult>(
    `/v1/shifts/${encodeURIComponent(shiftId)}/handoff`,
    { method: "POST", body: JSON.stringify(input) },
    "No se pudo completar el cambio de turno.",
  );
}

export async function fetchCurrentShift(
  operatorId: string,
  emissionPoint = getCurrentEmissionPoint(),
): Promise<CashShift | null> {
  const qs = new URLSearchParams({ operator_id: operatorId, emission_point: emissionPoint });
  try {
    return await shiftFetch<CashShift>(`/v1/shifts/current?${qs.toString()}`, {}, "No se pudo consultar el turno actual.");
  } catch (err) {
    if ((err as { status?: number })?.status === 404) return null;
    throw err;
  }
}

export async function openShift(input: OpenShiftInput): Promise<CashShift> {
  return shiftFetch<CashShift>("/v1/shifts/open", { method: "POST", body: JSON.stringify(input) }, "No se pudo abrir el turno.");
}

export async function recordShiftMovement(
  shiftId: string,
  input: RecordShiftMovementInput,
): Promise<{ shift: CashShift; movement: CashShiftMovement }> {
  return shiftFetch<{ shift: CashShift; movement: CashShiftMovement }>(
    `/v1/shifts/${shiftId}/movements`,
    { method: "POST", body: JSON.stringify(input) },
    "No se pudo registrar el movimiento.",
  );
}

export async function fetchShiftReport(shiftId: string): Promise<CashShiftReport> {
  return shiftFetch<CashShiftReport>(`/v1/shifts/${shiftId}/report`, {}, "No se pudo obtener el corte de caja.");
}

export async function closeShift(
  shiftId: string,
  input: CloseShiftInput,
): Promise<{ shift: CashShift; report: CashShiftReport }> {
  return shiftFetch<{ shift: CashShift; report: CashShiftReport }>(
    `/v1/shifts/${shiftId}/close`,
    { method: "POST", body: JSON.stringify(input) },
    "No se pudo cerrar el turno.",
  );
}

// --- SPEC-WRTL29: operator X finish, audited pre-Z count amend, consolidated Z (SPEC-W290 v1.1.0) ---
export async function finishShift(
  shiftId: string,
  input: FinishShiftInput,
): Promise<FinishShiftResult> {
  return shiftFetch<FinishShiftResult>(
    `/v1/shifts/${encodeURIComponent(shiftId)}/finish`,
    { method: "POST", body: JSON.stringify(input) },
    "No se pudo finalizar el turno.",
  );
}

export async function amendShiftCount(
  shiftId: string,
  input: AmendShiftCountInput,
): Promise<FinishShiftResult> {
  return shiftFetch<FinishShiftResult>(
    `/v1/shifts/${encodeURIComponent(shiftId)}/amend-count`,
    { method: "POST", body: JSON.stringify(input) },
    "No se pudo corregir el conteo del turno.",
  );
}

export async function fetchPendingFinishedShift(
  operatorId: string,
  emissionPoint = getCurrentEmissionPoint(),
): Promise<CashShift | null> {
  const qs = new URLSearchParams({
    status: "FINISHED",
    operator_id: operatorId,
    emission_point: emissionPoint,
    limit: "10",
  });
  const data = await shiftFetch<{ items?: CashShift[] } | CashShift[]>(
    `/v1/shifts?${qs.toString()}`,
    {},
    "No se pudo consultar los turnos finalizados pendientes.",
  );
  const items = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
  return items.find((item) => item?.status === "FINISHED") ?? null;
}

export async function getPendingZ(
  emissionPoint = getCurrentEmissionPoint(),
  businessId?: string,
): Promise<ZPendingReport> {
  const qs = new URLSearchParams({ emission_point: emissionPoint });
  const trimmedBusinessId = (businessId ?? "").trim();
  if (trimmedBusinessId) {
    qs.set("business_id", trimmedBusinessId);
  }
  return shiftFetch<ZPendingReport>(
    `/v1/shifts/z-pending?${qs.toString()}`,
    {},
    "No se pudo consultar el estado del Cierre Z.",
  );
}

export async function closeZ(input: CloseZInput): Promise<ZClosureReport> {
  return shiftFetch<ZClosureReport>(
    "/v1/shifts/z-close",
    { method: "POST", body: JSON.stringify(input) },
    "No se pudo ejecutar el Cierre Z.",
  );
}

export async function getZClosure(id: string): Promise<ZClosureReport> {
  return shiftFetch<ZClosureReport>(
    `/v1/shifts/z-closures/${encodeURIComponent(id)}`,
    {},
    "No se pudo consultar el Cierre Z.",
  );
}



/** GET /v1/orders/businesses (the OpenAPI document only types POST today). */
export async function fetchBusinesses(): Promise<Business[]> {
  const { data, error } = await (api as any).GET("/v1/orders/businesses", {
    params: { header: { "X-Tenant-Id": resolveTenantId() } },
  });
  if (error) {
    throw new Error(parseApiError(error, "No se pudieron cargar los negocios."));
  }
  if (Array.isArray(data)) return data as Business[];
  if (Array.isArray(data?.items)) return data.items as Business[];
  return [];
}

/** GET /v1/orders/businesses + /v1/orders/businesses/{id}/emission-points (SPEC-WRTL15). */
export async function fetchTenantEmissionPoints(): Promise<TenantEmissionPointOption[]> {
  const businesses = await fetchBusinesses();
  const tenantId = resolveTenantId();
  const lists = await Promise.all(
    businesses.map(async (business) => {
      const businessId = (business.id ?? "").trim();
      if (!businessId) return [] as TenantEmissionPointOption[];
      const { data, error } = await (api as any).GET(
        "/v1/orders/businesses/{id}/emission-points",
        {
          params: {
            header: { "X-Tenant-Id": tenantId },
            path: { id: businessId },
          },
        },
      );
      if (error) {
        throw new Error(parseApiError(error, "No se pudieron cargar los puntos de emisión."));
      }
      const items = Array.isArray(data)
        ? data
        : Array.isArray((data as any)?.items)
          ? (data as any).items
          : [];
      return (items as any[])
        .filter((point) => point?.is_active !== false)
        .map((point) => ({
          code: String(point?.code ?? "").trim().toUpperCase(),
          name: String(point?.name ?? "").trim(),
          business_name: String(business?.name ?? "").trim(),
          is_default: Boolean(point?.is_default),
        }))
        .filter((point) => point.code.length > 0);
    }),
  );
  return lists.flat();
}


export function isApiNetworkError(err: unknown): boolean {
  return isNetworkError(err);
}

export async function syncOfflineSalesQueue(
  tenantId = resolveTenantId(),
): Promise<{ synced: number; remaining: number; errors: string[] }> {
  const records = listOfflineSales(tenantId);
  let synced = 0;
  const errors: string[] = [];
  for (const record of records) {
    try {
      const occurredAt = record.createdAt ?? new Date().toISOString();
      if (record.kind === "POS_CHECKOUT") {
        await submitCheckout({ ...(record.payload as any), occurred_at: occurredAt } as CheckoutRequest, record.idempotencyKey);
      } else if (record.kind === "ORDER_CHECKOUT" && record.orderId) {
        await submitOrderCheckout(record.orderId, { ...(record.payload as any), occurred_at: occurredAt } as OrderCheckoutRequest, record.idempotencyKey);
      } else {
        throw new Error("Registro offline inválido.");
      }
      removeOfflineSale(tenantId, record.idempotencyKey);
      synced += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Error de sincronización";
      markOfflineSaleError(tenantId, record.idempotencyKey, message);
      errors.push(message);
      if (isNetworkError(err)) break;
    }
  }
  return { synced, remaining: listOfflineSales(tenantId).length, errors };
}

export type { OfflineSaleRecord };

// --- SPEC-WRTL21: POS returns (SPEC-W228 backend) ---
export interface SaleLookupFiscalDocument {
  id?: string;
  doc_type?: string;
  control_number?: string;
  generation_code?: string;
  status?: string;
  issued_at?: string;
}

export interface SaleLookupItem {
  sku?: string;
  description?: string;
  quantity_sold?: number;
  quantity_returned?: number;
  quantity_returnable?: number;
  unit_price?: number;
  line_total?: number;
}

export interface SaleLookupResponse {
  order_id?: string;
  display_id?: string;
  folio?: string;
  document_type?: string;
  dte_status?: string;
  emission_point?: string;
  customer_name?: string;
  customer_tax_id?: string;
  payment_method?: string;
  subtotal?: number;
  tax_total?: number;
  total_amount?: number;
  created_at?: string;
  fiscal_document?: SaleLookupFiscalDocument;
  items?: SaleLookupItem[];
  eligible_fiscal_actions?: string[];
}

export type ReturnDisposition = "RESTOCK" | "DAMAGED";
export type ReturnFiscalAction = "CREDIT_NOTE_05" | "INVALIDATION";
export type ReturnRefundMethod = "CASH" | "CARD" | "TRANSFER" | "RECEIVABLE_CREDIT";

export interface CreateReturnItemInput {
  sku: string;
  description?: string;
  quantity_returned: number;
  unit_price: number;
  disposition: ReturnDisposition;
}

export interface CreateReturnRequest {
  original_order_id: string;
  return_type: "FULL" | "PARTIAL";
  fiscal_action: ReturnFiscalAction;
  refund_method: ReturnRefundMethod;
  reason: string;
  emission_point?: string;
  shift_id?: string;
  items: CreateReturnItemInput[];
}

export interface ReturnItemRecord {
  id?: string;
  return_id?: string;
  sku?: string;
  description?: string;
  quantity_returned?: number;
  unit_price?: number;
  line_total?: number;
  disposition?: ReturnDisposition;
}

export interface ReturnRecord {
  id?: string;
  tenant_id?: string;
  original_order_id?: string;
  original_fiscal_document_id?: string | null;
  return_fiscal_document_id?: string | null;
  return_type?: "FULL" | "PARTIAL";
  fiscal_action?: ReturnFiscalAction;
  refund_method?: ReturnRefundMethod;
  subtotal?: number;
  tax_amount?: number;
  total_refund?: number;
  reason?: string;
  operator_id?: string;
  emission_point?: string;
  shift_id?: string | null;
  idempotency_key?: string;
  created_at?: string;
  items?: ReturnItemRecord[];
}

type WireMoney = string | number | undefined;

function parseMoneyToScaled(value: WireMoney): number {
  if (value === undefined || value === null || value === "") return 0;
  const num = typeof value === "number" ? value : Number(value.trim());
  return Number.isFinite(num) ? toScaled(num) : 0;
}

function formatScaledToWireMoney(scaled: number): string {
  return fromScaled(scaled).toFixed(4);
}

interface RawSaleLookupItem {
  sku?: string;
  description?: string;
  quantity_sold?: WireMoney;
  quantity_returned?: WireMoney;
  quantity_returnable?: WireMoney;
  unit_price?: WireMoney;
  line_total?: WireMoney;
}

interface RawSaleLookupResponse extends Omit<SaleLookupResponse, "subtotal" | "tax_total" | "total_amount" | "items"> {
  subtotal?: WireMoney;
  tax_total?: WireMoney;
  total_amount?: WireMoney;
  items?: RawSaleLookupItem[];
}

interface RawReturnItemRecord {
  id?: string;
  return_id?: string;
  sku?: string;
  description?: string;
  quantity_returned?: WireMoney;
  unit_price?: WireMoney;
  line_total?: WireMoney;
  disposition?: ReturnDisposition;
}

interface RawReturnRecord extends Omit<ReturnRecord, "subtotal" | "tax_amount" | "total_refund" | "items"> {
  subtotal?: WireMoney;
  tax_amount?: WireMoney;
  total_refund?: WireMoney;
  items?: RawReturnItemRecord[];
}

function normalizeSaleLookup(raw: RawSaleLookupResponse): SaleLookupResponse {
  return {
    ...raw,
    subtotal: parseMoneyToScaled(raw.subtotal),
    tax_total: parseMoneyToScaled(raw.tax_total),
    total_amount: parseMoneyToScaled(raw.total_amount),
    items: (raw.items ?? []).map((item) => ({
      ...item,
      quantity_sold: parseMoneyToScaled(item.quantity_sold),
      quantity_returned: parseMoneyToScaled(item.quantity_returned),
      quantity_returnable: parseMoneyToScaled(item.quantity_returnable),
      unit_price: parseMoneyToScaled(item.unit_price),
      line_total: parseMoneyToScaled(item.line_total),
    })),
  };
}

function normalizeReturnRecord(raw: RawReturnRecord): ReturnRecord {
  return {
    ...raw,
    subtotal: parseMoneyToScaled(raw.subtotal),
    tax_amount: parseMoneyToScaled(raw.tax_amount),
    total_refund: parseMoneyToScaled(raw.total_refund),
    items: raw.items?.map((item) => ({
      ...item,
      quantity_returned: parseMoneyToScaled(item.quantity_returned),
      unit_price: parseMoneyToScaled(item.unit_price),
      line_total: parseMoneyToScaled(item.line_total),
    })),
  };
}

export async function lookupSaleForReturn(query: string): Promise<SaleLookupResponse> {
  const q = query.trim();
  if (!q) {
    throw new Error("Ingresa un folio, número de control, código de generación o URL QR.");
  }
  const params = new URLSearchParams({ q });
  const raw = await shiftFetch<RawSaleLookupResponse>(
    `/v1/retail/sales/lookup?${params.toString()}`,
    { method: "GET" },
    "No se encontró la venta para devolución.",
  );
  return normalizeSaleLookup(raw);
}

export async function submitPosReturn(
  payload: CreateReturnRequest,
  idempotencyKey: string,
): Promise<ReturnRecord> {
  const wirePayload = {
    ...payload,
    items: payload.items.map((item) => ({
      ...item,
      quantity_returned: formatScaledToWireMoney(item.quantity_returned),
      unit_price: formatScaledToWireMoney(item.unit_price),
    })),
  };
  const raw = await shiftFetch<RawReturnRecord>(
    "/v1/retail/returns",
    {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(wirePayload),
    },
    "No fue posible registrar la devolución.",
  );
  return normalizeReturnRecord(raw);
}

/**
 * Thin transport adapter consumed by the pure shift/print components from
 * `@wearemobi/pay/shift`. The package performs zero HTTP; POS owns the calls.
 */
export const shiftApi: ShiftApiAdapter = {
  getShiftSettings,
  upsertShiftSettings,
  fetchCurrentShift,
  getCurrentShiftByPoint,
  fetchShiftReport,
  openShift,
  async recordShiftMovement(shiftId, input) {
    try {
      return await recordShiftMovement(shiftId, input);
    } catch (error) {
      const { type } = (error ?? {}) as { type?: string };
      if (type?.endsWith("/reference-required")) {
        throw new Error("Agrega el comprobante o referencia para registrar una salida de caja.");
      }
      throw error;
    }
  },
  closeShift,
  finishShift,
  amendShiftCount,
  fetchPendingFinishedShift,
  getPendingZ,
  closeZ,
  getZClosure,
  fetchCashiers,
  handoffShift,
  async fetchTenantFiscalProfile() {
    const profile = await fetchTenantFiscalProfile();
    return profile ? { tradeName: profile.tradeName, legalName: profile.legalName } : null;
  },
  fetchTenantEmissionPoints,
  getEmissionPoint: getCurrentEmissionPoint,
  setEmissionPoint: (emissionPoint) =>
    setStoredEmissionPoint(resolveTenantId(), emissionPoint),
};

// SPEC-WRTL10: capture ?ep= from the satellite QR before the first render.
try {
  syncUrlEmissionPoint(resolveTenantId());
} catch {
  // restricted environment: fall back to stored/default emission point
}
