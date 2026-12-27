import { useState } from "react";
import { ArrowRight, Send, ShoppingCart, Trash2, X } from "lucide-react";
import { Button, QuantityStepper } from "@wearemobi/ui";
import {
  formatScaledMoney,
  formatScaledQuantity,
  fromScaled,
  toScaled,
  unitLabel,
} from "../../lib/quantity";
import {
  cartLineTotal,
  resolveCartTotals,
  useCartStore,
  type CartItem,
} from "../../store/cart.store";
import { useAuthStore, storedBusinessId } from "../../store/auth";
import {
  createPresaleOrder,
  getCurrentEmissionPoint,
  newOrderIdempotencyKey,
  resolveTenantId,
  WAREHOUSE_ID,
} from "../../lib/api";
import PresaleConfirmDialog from "./PresaleConfirmDialog";

interface CartPanelProps {
  items: CartItem[];
  onCheckout: () => void;
  onPresaleCreated?: () => void;
  onClose?: () => void;
  variant?: "sidebar" | "drawer";
  subtotal?: number;
  taxTotal?: number;
  total?: number;
  taxLabel?: string;
}

export default function CartPanel({
  items,
  onCheckout,
  onPresaleCreated,
  onClose,
  variant = "sidebar",
  subtotal: subtotalProp,
  taxTotal: taxTotalProp,
  total: totalProp,
  taxLabel = "Impuestos",
}: CartPanelProps) {
  const setQuantity = useCartStore((state) => state.setQuantity);
  const removeItem = useCartStore((state) => state.removeItem);
  const taxRateBps = useCartStore((state) => state.taxRateBps);
  const serverQuote = useCartStore((state) => state.serverQuote);
  const fallbackTotals = resolveCartTotals(items, taxRateBps, serverQuote);
  const subtotal = subtotalProp ?? fallbackTotals.subtotal;
  const tax = taxTotalProp ?? fallbackTotals.taxTotal;
  const total = totalProp ?? fallbackTotals.grandTotal;
  const clear = useCartStore((state) => state.clear);

  async function handlePresale() {
    if (items.length === 0 || presaleSubmitting) return;
    setPresaleSubmitting(true);
    setPresaleError("");
    try {
      const businessId =
        useAuthStore.getState().businessId ||
        storedBusinessId(resolveTenantId());
      const order = await createPresaleOrder({
        business_id: businessId,
        request_id: newOrderIdempotencyKey(),
        order_type: "TAKEAWAY",
        source_channel: "POS",
        app_id: "ware-retail",
        currency_code: "USD",
        emission_point: getCurrentEmissionPoint(),
        warehouse_id: WAREHOUSE_ID,
        items: items.map((item) => ({
          sku: item.sku,
          name: item.name,
          quantity: item.quantity,
          unit_price: item.unitPrice,
        })),
        payment_status: "UNPAID",
      } as any);
      const resolvedDisplayId =
        order.display_id?.trim() || (order.id ? `#${order.id.slice(0, 8)}` : "");
      setPresaleDisplayId(resolvedDisplayId);
      setPresaleOpen(true);
      clear();
      onPresaleCreated?.();
    } catch (err) {
      setPresaleError(err instanceof Error ? err.message : "No se pudo enviar a caja.");
    } finally {
      setPresaleSubmitting(false);
    }
  }

  const [presaleOpen, setPresaleOpen] = useState(false);
  const [presaleDisplayId, setPresaleDisplayId] = useState("");
  const [presaleSubmitting, setPresaleSubmitting] = useState(false);
  const [presaleError, setPresaleError] = useState("");

  const content = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-[52px] shrink-0 items-center justify-between border-b border-border px-4">
        <div className="flex items-center gap-2">
          <ShoppingCart className="h-4 w-4 text-accent-brand" aria-hidden="true" />
          <h2 className="text-sm font-bold">Carrito</h2>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
            {items.length}
          </span>
        </div>
        {variant === "drawer" && onClose && (
          <Button
            variant="ghost"
            size="xs"
            onClick={onClose}
            aria-label="Cerrar carrito"
            className="h-7 w-7 px-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {items.length === 0 ? (
          <div className="flex h-full min-h-48 flex-col items-center justify-center gap-2 text-center text-muted-foreground">
            <ShoppingCart className="h-8 w-8" aria-hidden="true" />
            <p className="text-sm font-medium">El carrito está vacío.</p>
            <p className="text-xs">Agrega productos desde el catálogo.</p>
          </div>
        ) : (
          <ul className="space-y-2.5" aria-label="Ítems del carrito">
            {items.map((item) => {
              const label = unitLabel(item.unitOfMeasure);
              return (
                <li
                  key={item.sku}
                  className="rounded-xl border border-border bg-background p-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{item.name}</p>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {item.sku} · {formatScaledMoney(item.unitPrice)} / {label}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => removeItem(item.sku)}
                      aria-label={`Quitar ${item.name}`}
                      className="h-7 w-7 shrink-0 px-0 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>

                  <div className="mt-2 flex items-center gap-2">
                    <QuantityStepper
                      value={fromScaled(item.quantity)}
                      onChange={(next) => setQuantity(item.sku, toScaled(next))}
                      min={0}
                      step={item.isWeighted ? 0.25 : 1}
                      allowDecimals={item.isWeighted}
                      precision={4}
                      unitLabel={label}
                      aria-label={`Cantidad de ${item.name}`}
                      className="flex-1"
                    />
                    <span className="w-20 shrink-0 text-right font-mono text-sm font-bold">
                      {formatScaledMoney(cartLineTotal(item))}
                    </span>
                  </div>
                  {item.isWeighted && (
                    <p className="mt-1 text-right text-[10px] text-muted-foreground">
                      {formatScaledQuantity(item.quantity)} {label} · precisión 10⁻⁴
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="border-t border-border p-3">
        <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
          <span>Subtotal</span>
          <span>{formatScaledMoney(subtotal)}</span>
        </div>
        <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
          <span>{taxLabel}</span>
          <span>{formatScaledMoney(tax)}</span>
        </div>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-sm text-muted-foreground">Total</span>
          <span className="text-xl font-bold text-accent-brand">
            {formatScaledMoney(total)}
          </span>
        </div>
        {presaleError && (
          <p className="mb-2 text-xs text-destructive">{presaleError}</p>
        )}
        <div className="flex gap-2">
          <Button
            variant="accent"
            size="lg"
            className="flex-1"
            disabled={items.length === 0}
            onClick={onCheckout}
          >
            Cobrar
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="flex-1"
            disabled={items.length === 0 || presaleSubmitting}
            onClick={() => void handlePresale()}
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            {presaleSubmitting ? "Enviando…" : "Enviar a Caja"}
          </Button>
        </div>
        <PresaleConfirmDialog
          open={presaleOpen}
          displayId={presaleDisplayId}
          onClose={() => setPresaleOpen(false)}
        />
      </div>
    </div>
  );

  if (variant === "drawer") {
    return (
      <div
        className="fixed inset-0 z-40 flex justify-end bg-black/60 lg:hidden"
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose?.();
        }}
      >
        <div className="h-full w-full max-w-md border-l border-border bg-card">
          {content}
        </div>
      </div>
    );
  }

  return <div className="h-full">{content}</div>;
}
