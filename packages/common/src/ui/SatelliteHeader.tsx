import { useEffect, useRef, useState, type ReactNode } from "react";
import { LogOut, Moon, Settings2, SlidersHorizontal, Sun, User } from "lucide-react";
import { cn } from "./cn";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { Separator } from "./Separator";
import type { SatelliteTheme } from "./theme";

export interface SatelliteMetric {
  label: string;
  value: string | number;
  valueClassName?: string;
  className?: string;
}

export interface SatelliteHeaderBusiness {
  id?: string;
  name?: string;
}

export interface SatelliteHeaderProps {
  title: string;
  tenantId?: string;
  subtitle?: string;
  icon?: ReactNode;
  /** Optional business list; renders selector when >1 or label when 1. */
  businesses?: SatelliteHeaderBusiness[];
  activeBusinessId?: string;
  onBusinessChange?: (businessId: string) => void;
  /** Optional clickable terminal / emission point label (e.g. "P001"). */
  terminalLabel?: string;
  onTerminalClick?: () => void;
  terminalAriaLabel?: string;
  metrics?: SatelliteMetric[];
  operatorName?: string;
  controls?: ReactNode;
  actions?: ReactNode;
  /** Optional display/view preferences rendered inside a compact popover. */
  viewOptions?: ReactNode;
  theme?: SatelliteTheme;
  onToggleTheme?: () => void;
  onLogout?: () => void;
  bottomSlot?: ReactNode;
  className?: string;
}

export function SatelliteHeader({
  title,
  tenantId,
  subtitle,
  icon,
  businesses = [],
  activeBusinessId = "",
  onBusinessChange,
  terminalLabel,
  onTerminalClick,
  terminalAriaLabel = "Configurar terminal",
  metrics = [],
  operatorName,
  controls,
  actions,
  viewOptions,
  theme,
  onToggleTheme,
  onLogout,
  bottomSlot,
  className,
}: SatelliteHeaderProps) {
  const [viewOpen, setViewOpen] = useState(false);
  const viewContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!viewOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setViewOpen(false);
    }
    function handlePointerDown(event: MouseEvent) {
      if (
        viewContainerRef.current &&
        !viewContainerRef.current.contains(event.target as Node)
      ) {
        setViewOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("mousedown", handlePointerDown);
    };
  }, [viewOpen]);

  const hasContextRow = businesses.length > 0 || Boolean(terminalLabel);
  const hasLeftOperational =
    metrics.length > 0 || Boolean(controls) || Boolean(actions);
  const hasRightUtilities =
    Boolean(viewOptions) ||
    Boolean(onToggleTheme && theme) ||
    Boolean(operatorName) ||
    Boolean(onLogout);

  return (
    <header
      className={cn(
        "sticky top-0 z-20 flex flex-col gap-2.5 border-b border-border bg-card/95 px-4 py-2.5 backdrop-blur",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Zone 1: Identity & Context */}
        <div className="flex min-w-0 items-center gap-2.5">
          {icon && (
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-brand-soft text-accent-brand">
              {icon}
            </div>
          )}
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-sm font-bold tracking-tight sm:text-base">
                {title}
              </h1>
              {tenantId && !hasContextRow && (
                <Badge variant="outline" className="font-mono text-[11px]">
                  {tenantId}
                </Badge>
              )}
            </div>

            {hasContextRow ? (
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                {businesses.length > 1 && onBusinessChange ? (
                  <select
                    aria-label="Negocio activo"
                    value={activeBusinessId}
                    onChange={(event) => onBusinessChange(event.target.value)}
                    className="h-5 rounded border border-border bg-background px-1.5 text-[11px] font-medium text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    {businesses.map((business) => (
                      <option key={business.id} value={business.id}>
                        {business.name}
                      </option>
                    ))}
                  </select>
                ) : businesses.length === 1 ? (
                  <span className="truncate font-medium text-foreground/80">
                    {businesses[0]?.name}
                  </span>
                ) : tenantId ? (
                  <span className="font-mono">{tenantId}</span>
                ) : null}

                {businesses.length > 0 && terminalLabel && (
                  <span aria-hidden="true" className="text-border">
                    ·
                  </span>
                )}

                {terminalLabel &&
                  (onTerminalClick ? (
                    <button
                      type="button"
                      onClick={onTerminalClick}
                      aria-label={terminalAriaLabel}
                      title={terminalAriaLabel}
                      className="inline-flex items-center gap-1 rounded px-1 py-0.5 font-mono text-[11px] font-medium text-foreground/80 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      <span>{terminalLabel}</span>
                      <Settings2 className="size-3 text-muted-foreground" aria-hidden="true" />
                    </button>
                  ) : (
                    <span className="font-mono text-[11px]">{terminalLabel}</span>
                  ))}
              </div>
            ) : subtitle ? (
              <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
            ) : null}
          </div>
        </div>

        {/* Zones 2 & 3: Operational Actions | Utilities & Operator */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {metrics.map((metric) => (
            <span
              key={metric.label}
              className={cn(
                "inline-flex items-center gap-1 rounded-lg border border-border bg-muted/60 px-2.5 py-1 text-muted-foreground",
                metric.className,
              )}
            >
              <span>{metric.label}:</span>
              <strong
                className={cn(
                  "font-semibold tabular-nums text-foreground",
                  metric.valueClassName,
                )}
              >
                {metric.value}
              </strong>
            </span>
          ))}

          {controls}
          {actions}

          {hasLeftOperational && hasRightUtilities && (
            <Separator orientation="vertical" className="hidden h-5 sm:block" />
          )}

          {viewOptions && (
            <div ref={viewContainerRef} className="relative">
              <Button
                variant={viewOpen ? "secondary" : "outline"}
                size="xs"
                onClick={() => setViewOpen((open) => !open)}
                aria-label="Preferencias de vista"
                aria-expanded={viewOpen}
                aria-haspopup="dialog"
                title="Preferencias de vista"
                className="h-7 gap-1.5 text-muted-foreground hover:text-foreground"
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Vista</span>
              </Button>
              {viewOpen && (
                <div
                  role="dialog"
                  aria-label="Preferencias de vista"
                  className="absolute right-0 z-50 mt-2 w-60 rounded-xl border border-border bg-card p-3 text-card-foreground shadow-lg"
                >
                  <div className="flex flex-col gap-3">{viewOptions}</div>
                </div>
              )}
            </div>
          )}

          {onToggleTheme && theme && (
            <Button
              variant="outline"
              size="xs"
              onClick={onToggleTheme}
              aria-label={
                theme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro"
              }
              title={
                theme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro"
              }
              className="size-7 px-0 text-muted-foreground hover:text-foreground"
            >
              {theme === "dark" ? (
                <Sun className="size-3.5" aria-hidden="true" />
              ) : (
                <Moon className="size-3.5" aria-hidden="true" />
              )}
            </Button>
          )}

          {operatorName && (
            <Badge variant="secondary" className="h-7 gap-1.5 px-2.5 font-medium">
              <User className="size-3 text-muted-foreground" aria-hidden="true" />
              <span className="max-w-28 truncate">{operatorName}</span>
            </Badge>
          )}

          {onLogout && (
            <Button
              variant="ghost"
              size="xs"
              onClick={onLogout}
              className="h-7 text-muted-foreground hover:text-foreground"
            >
              <LogOut className="size-3.5" aria-hidden="true" />
              <span>Salir</span>
            </Button>
          )}
        </div>
      </div>

      {bottomSlot}
    </header>
  );
}
