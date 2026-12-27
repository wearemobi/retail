import { CloudOff, RotateCcw, Search, ShoppingBag, Store, Wallet, Wifi } from "lucide-react";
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
      terminalLabel={emissionPoint}
      onTerminalClick={onOpenSettings}
      terminalAriaLabel="Configurar caja"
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
      actions={
        <>
          {(!isOnline || offlineQueueCount > 0) && (
            <Button
              variant={isOnline ? "outline" : "destructive"}
              size="xs"
              onClick={onOpenOfflineQueue}
              className="h-7 gap-1.5"
              aria-label={
                isOnline
                  ? `Cola offline: ${offlineQueueCount} pendientes`
                  : `Offline, ${offlineQueueCount} en cola`
              }
              title={isOnline ? "Cola de ventas offline" : "Modo contingencia offline"}
            >
              {isOnline ? (
                <Wifi className="size-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <CloudOff className="size-3.5" aria-hidden="true" />
              )}
              <span>{isOnline ? "Cola" : "Offline"}</span>
              {offlineQueueCount > 0 && (
                <Badge
                  variant={isOnline ? "accent" : "secondary"}
                  className="text-[10px]"
                >
                  {offlineQueueCount}
                </Badge>
              )}
            </Button>
          )}

          <Button
            variant={shiftOpen ? "outline" : "accent"}
            size="xs"
            onClick={onOpenShift}
            className="h-7 gap-1.5"
            aria-label={shiftOpen ? "Turno abierto" : "Abrir caja"}
            title="Turno de caja"
          >
            <Wallet className="size-3.5" aria-hidden="true" />
            <span>{shiftOpen ? "Turno Abierto" : "Abrir Caja"}</span>
          </Button>

          <Button
            variant="outline"
            size="xs"
            onClick={onOpenOrders}
            className="h-7 gap-1.5"
            aria-label={`Órdenes pendientes (${pendingOrdersCount})`}
            title="Órdenes pendientes de Tienda"
          >
            <ShoppingBag className="size-3.5" aria-hidden="true" />
            <span>Órdenes</span>
            <Badge
              variant={pendingOrdersCount > 0 ? "accent" : "outline"}
              className="text-[10px]"
            >
              {pendingOrdersCount}
            </Badge>
          </Button>

          <Button
            variant="outline"
            size="xs"
            onClick={onOpenReturn}
            className="h-7 gap-1.5"
            aria-label="Registrar devolución"
            title="Devolución"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span>Devolución</span>
          </Button>
        </>
      }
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
        <div className="relative flex items-center">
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
              "pl-9 focus-visible:ring-accent-brand",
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
      }
    />
  );
}
