import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { Cashier, PinLoginResponse } from "../api/client";
import type { OperatorSession } from "./createAuthStore";
import { initials } from "../utils/initials";
import { Badge } from "../ui/Badge";
import { Card } from "../ui/Card";
import { PinModal } from "./PinModal";

export interface LoginScreenProps {
  title: string;
  subtitle: string;
  tenantId: string;
  operatorsAriaLabel?: string;
  accentColor?: "amber" | "emerald" | "retail";
  /** Optional role gate (e.g. ["CASHIER", "ADMIN"]) applied to the roster. */
  allowedRoles?: string[];
  fetchCashiers: () => Promise<Cashier[]>;
  loginWithPin: (username: string, pin: string) => Promise<PinLoginResponse>;
  onLoginSuccess: (session: OperatorSession) => void;
}

function matchesAllowedRoles(cashier: Cashier, allowedRoles?: string[]): boolean {
  if (!allowedRoles || allowedRoles.length === 0) return true;
  const roles = (cashier.roles ?? []).map((role) => role.trim().toUpperCase());
  // Older tenants may not expose roles for every operator; do not lock them out.
  if (roles.length === 0) return true;
  const allowed = new Set(allowedRoles.map((role) => role.trim().toUpperCase()));
  return roles.some((role) => allowed.has(role));
}

export function LoginScreen({
  title,
  subtitle,
  tenantId,
  operatorsAriaLabel = "Operadores",
  accentColor = "amber",
  allowedRoles,
  fetchCashiers,
  loginWithPin,
  onLoginSuccess,
}: LoginScreenProps) {
  const [cashiers, setCashiers] = useState<Cashier[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [selected, setSelected] = useState<Cashier | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchCashiers()
      .then((list) => {
        if (!cancelled) setCashiers(list);
      })
      .catch((err: Error) => {
        if (!cancelled) setLoadError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchCashiers]);

  const visibleCashiers =
    cashiers?.filter((cashier) => matchesAllowedRoles(cashier, allowedRoles)) ?? null;

  const buttonActiveBorder =
    accentColor === "emerald"
      ? "active:border-emerald-500"
      : accentColor === "retail"
        ? "active:border-sky-500"
        : "active:border-amber-500";
  const avatarBg =
    accentColor === "emerald"
      ? "bg-emerald-500/15 text-emerald-400"
      : accentColor === "retail"
        ? "bg-sky-500/15 text-sky-400"
        : "bg-amber-500/15 text-amber-400";

  return (
    <main className="flex h-full flex-col items-center justify-center gap-8 p-6">
      <header className="text-center">
        <h1 className="text-3xl font-bold tracking-tight text-foreground">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {subtitle} · <span data-testid="tenant-badge">{tenantId}</span>
        </p>
      </header>

      {loadError && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/20 bg-destructive/10 px-4 py-2 text-sm text-destructive"
        >
          {loadError}
        </p>
      )}

      {!loadError && cashiers === null && (
        <p className="animate-pulse text-sm text-muted-foreground">Cargando operadores…</p>
      )}

      {visibleCashiers !== null && visibleCashiers.length === 0 && (
        <p className="text-sm text-muted-foreground">No hay operadores activos para este tenant.</p>
      )}

      {visibleCashiers !== null && visibleCashiers.length > 0 && (
        <Card className="w-full max-w-md overflow-hidden p-0">
          <ul
            className="divide-y divide-border"
            aria-label={operatorsAriaLabel}
          >
            {visibleCashiers.map((cashier) => {
              const displayName = cashier.display_name ?? cashier.username ?? "";
              const roles = cashier.roles ?? [];
              return (
                <li key={cashier.id ?? cashier.username}>
                  <button
                    type="button"
                    onClick={() => setSelected(cashier)}
                    className={`flex w-full items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${buttonActiveBorder}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ${avatarBg}`}
                    >
                      {initials(displayName)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-foreground">
                        {displayName}
                      </div>
                      {roles.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {roles.map((role) => (
                            <Badge key={role} variant="outline" className="px-1.5 py-0 text-[10px]">
                              {role}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                    <ChevronRight
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted-foreground"
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {selected && (
        <PinModal
          cashier={selected}
          tenantId={tenantId}
          accentColor={accentColor}
          onClose={() => setSelected(null)}
          onLoginSuccess={onLoginSuccess}
          loginWithPin={loginWithPin}
        />
      )}
    </main>
  );
}

export default LoginScreen;
