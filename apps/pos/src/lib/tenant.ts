export const TENANT_STORAGE_KEY = "ware-pos.tenant";
export const DEFAULT_TENANT_ID = "tenant_demo_sv";

export function resolveTenantId(storageKey = TENANT_STORAGE_KEY): string {
  if (typeof window === "undefined") {
    return DEFAULT_TENANT_ID;
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get("t") ?? params.get("tenant");
    if (fromQuery && fromQuery.trim() !== "") {
      const clean = fromQuery.trim();
      window.localStorage.setItem(storageKey, clean);
      return clean;
    }
    const fromStorage = window.localStorage.getItem(storageKey);
    if (fromStorage && fromStorage.trim() !== "") {
      return fromStorage.trim();
    }
  } catch {
    // restricted storage: fall back to the default tenant
  }
  return DEFAULT_TENANT_ID;
}
