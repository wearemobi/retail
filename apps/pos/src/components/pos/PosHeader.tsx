import type { ReactNode } from "react";
import {
  CloudOff,
  RotateCcw,
  Search,
  Settings,
  ShoppingBag,
  Store,
  Wallet,
  Wifi,
} from "lucide-react";
import { SatelliteHeader } from "@wearemobi/satellite";
import { Badge, Button, Input, cn, type ThemeMode } from "@wearemobi/ui";
import {
  getCurrentEmissionPoint,
  resolveTenantId,
  type Business,
  type CashShift,
} from "../../lib/api";
import { formatScaledMoney } from "../../lib/quantity";
import { useAuthStore } from "../../store/auth";

export type PosColumnCount = 2 | 3 | 4 | 6;
export type PosFontScale = "sm" | "base" | "lg";

export const POS_COLUMN_OPTIONS: PosColumnCount[] = [2, 3, 4, 6];
export const POS_SCALE_OPTIONS: PosFontScale[] = ["sm", "base", "lg"];

export function scaleMultiplier(scale: PosFontScale): number {
  if (scale === "sm") return 0.9;
  if (scale === "lg") return 1.12;
  return 1;
}

interface PosHeaderProps {
  search: string;
  onSearch: (value: string) => void;
  onSearchSubmit: (value: string) => void;
  cartCount: number;
  cartTotal: number;
  pendingOrdersCount?: number;
  onOpenOrders?: () => void;
  onOpenReturn?: () => void;
  businesses?: Business[];
  activeBusinessId?: string;
  onBusinessChange?: (businessId: string) => void;
  currentShift?: CashShift | null;
  onOpenShift?: () => void;
  onOpenSettings?: () => void;
  isOnline?: boolean;
  offlineQueueCount?: number;
  onOpenOfflineQueue?: () => void;
  columns: PosColumnCount;
  onColumnsChange: (columns: PosColumnCount) => void;
  fontScale: PosFontScale;
  onFontScaleChange: (scale: PosFontScale) => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}

function RibbonAction({
  icon,
  label,
  badge,
  active = false,
  destructive = false,
  ariaLabel,
  title,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  badge?: number;
  active?: boolean;
  destructive?: boolean;
  ariaLabel: string;
  title: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      title={title}
      className={cn(
        "relative flex min-h-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border px-2 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-app-tint/40 sm:h-10 sm:min-h-0 sm:flex-row sm:gap-1.5 sm:px-3 sm:py-0 sm:text-xs",
        destructive
          ? "border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/15"
          : active
            ? "border-transparent bg-app-tint text-app-tint-foreground hover:opacity-95"
            : "border-border/70 bg-background text-foreground/85 hover:bg-muted/70 hover:text-foreground",
      )}
    >
      <span className="relative flex items-center justify-center">
        {icon}
        {typeof badge === "number" && badge > 0 && (
          <Badge
            variant={active ? "secondary" : "accent"}
            className="absolute -top-2 -right-3 h-4 min-w-4 justify-center px-1 text-[10px] leading-none sm:static sm:ml-1"
          >
            {badge}
          </Badge>
        )}
      </span>
      <span className="leading-none whitespace-nowrap">{label}</span>
    </button>
  );
}

export default function PosHeader({
  search,
  onSearch,
  onSearchSubmit,
  cartCount,
  cartTotal,
  pendingOrdersCount = 0,
  onOpenOrders = () => {},
  onOpenReturn = () => {},
  businesses = [],
  activeBusinessId = "",
  onBusinessChange = () => {},
  currentShift = null,
  onOpenShift = () => {},
  onOpenSettings = () => {},
  isOnline = true,
  offlineQueueCount = 0,
  onOpenOfflineQueue = () => {},
  columns,
  onColumnsChange,
  fontScale,
  onFontScaleChange,
  theme,
  onToggleTheme,
}: PosHeaderProps) {
  const operatorName = useAuthStore((state) => state.operatorName) || "Cajero";
  const logout = useAuthStore((state) => state.logout);
  const shiftOpen = currentShift?.status === "OPEN";
  const emissionPoint = getCurrentEmissionPoint();

  return (
    <SatelliteHeader
      title="Punto de Venta"
      tenantId={resolveTenantId()}
      icon={<Store className="size-4" aria-hidden="true" />}
      businesses={businesses}
      activeBusinessId={activeBusinessId}
      onBusinessChange={onBusinessChange}
      metrics={[
        {
          label: "Carrito",
          value: cartCount,
          valueClassName: cartCount > 0 ? "text-accent-brand" : undefined,
          className: "hidden sm:inline-flex lg:hidden",
        },
        {
          label: "Total",
          value: formatScaledMoney(cartTotal),
          className: "hidden sm:inline-flex lg:hidden",
        },
      ]}
      operatorName={operatorName}
      online={isOnline}
      viewOptions={
        <>
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">
              Columnas del catálogo
            </span>
            <div
              role="group"
              aria-label="Columnas del catálogo"
              className="grid grid-cols-4 gap-1 rounded-lg border border-border bg-muted/60 p-0.5 text-xs"
            >
              {POS_COLUMN_OPTIONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => onColumnsChange(option)}
                  aria-pressed={columns === option}
                  className={cn(
                    "rounded-md py-1 font-semibold transition-colors",
                    columns === option
                      ? "bg-accent-brand text-accent-brand-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {option}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">
              Escala de texto
            </span>
            <div
              role="group"
              aria-label="Escala de la interfaz"
              className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-muted/60 p-0.5 text-xs"
            >
              {POS_SCALE_OPTIONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => onFontScaleChange(option)}
                  aria-pressed={fontScale === option}
                  className={cn(
                    "rounded-md py-1 font-semibold transition-colors",
                    fontScale === option
                      ? "bg-accent-brand text-accent-brand-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {option === "sm" ? "A-" : option === "lg" ? "A+" : "A"}
                </button>
              ))}
            </div>
          </div>
        </>
      }
      theme={theme}
      onToggleTheme={onToggleTheme}
      onLogout={logout}
      bottomSlot={
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex min-w-0 flex-1 items-center">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={search}
              onChange={(event) => onSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  onSearchSubmit(search);
                }
              }}
              placeholder="Buscar producto o escanear código…"
              aria-label="Buscar producto o escanear código"
              className={cn(
                "h-10 pl-9 focus-visible:ring-accent-brand",
                search.trim().length > 0 && "pr-24",
              )}
            />
            {search.trim().length > 0 && (
              <Button
                type="button"
                variant="accent"
                size="xs"
                onClick={() => onSearchSubmit(search)}
                className="absolute right-1.5 h-7 px-2.5"
              >
                Agregar
              </Button>
            )}
          </div>

          <div
            className={cn(
              "grid gap-1.5 sm:flex sm:shrink-0 sm:items-center",
              !isOnline || offlineQueueCount > 0 ? "grid-cols-5" : "grid-cols-4",
            )}
          >
            {(!isOnline || offlineQueueCount > 0) && (
              <RibbonAction
                icon={
                  isOnline ? (
                    <Wifi className="size-4 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <CloudOff className="size-4" aria-hidden="true" />
                  )
                }
                label={isOnline ? "Cola" : "Offline"}
                badge={offlineQueueCount}
                destructive={!isOnline}
                ariaLabel={
                  isOnline
                    ? `Cola offline: ${offlineQueueCount} pendientes`
                    : `Offline, ${offlineQueueCount} en cola`
                }
                title={isOnline ? "Cola de ventas offline" : "Modo contingencia offline"}
                onClick={onOpenOfflineQueue}
              />
            )}

            <RibbonAction
              icon={<Wallet className="size-4" aria-hidden="true" />}
              label={shiftOpen ? "Turno" : "Abrir caja"}
              active={!shiftOpen}
              ariaLabel={shiftOpen ? "Turno abierto" : "Abrir caja"}
              title="Turno de caja"
              onClick={onOpenShift}
            />

            <RibbonAction
              icon={<ShoppingBag className="size-4" aria-hidden="true" />}
              label="Órdenes"
              badge={pendingOrdersCount}
              ariaLabel={`Órdenes pendientes (${pendingOrdersCount})`}
              title="Órdenes pendientes de Tienda"
              onClick={onOpenOrders}
            />

            <RibbonAction
              icon={<RotateCcw className="size-4" aria-hidden="true" />}
              label="Devolver"
              ariaLabel="Registrar devolución"
              title="Devolución"
              onClick={onOpenReturn}
            />

            <RibbonAction
              icon={<Settings className="size-4" aria-hidden="true" />}
              label="Config"
              ariaLabel="Configurar caja"
              title={`Configurar caja (${emissionPoint})`}
              onClick={onOpenSettings}
            />
          </div>
        </div>
      }
    />
  );
}
