import { useEffect, useState } from "react";
import { Package, Plus, Refrigerator, Snowflake, Star } from "lucide-react";
import { Badge, Button, Card, CardFooter, CardHeader, Skeleton } from "@wearemobi/ui";
import { fetchVaultDownloadUrl, productUnitPrice, type Product } from "../../lib/api";
import {
  formatScaledMoney,
  formatScaledQuantity,
  isWeightedUnit,
  toScaled,
  unitLabel,
} from "../../lib/quantity";
import { useCartStore } from "../../store/cart.store";
import type { PosColumnCount } from "./PosHeader";

const COLUMN_CLASSES: Record<PosColumnCount, string> = {
  2: "grid-cols-2",
  3: "grid-cols-2 sm:grid-cols-3",
  4: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4",
  6: "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6",
};

interface CatalogGridProps {
  products: Product[];
  columns: PosColumnCount;
  onAdd: (product: Product) => void;
}

function storageLabel(product: Product): string | null {
  if (product.storage_type === "REFRIGERATED") return "Refrigerado";
  if (product.storage_type === "FROZEN") return "Congelado";
  return null;
}

export function CatalogSkeleton({ columns }: { columns: PosColumnCount }) {
  const count = columns <= 2 ? 4 : columns * 2;
  return (
    <ul
      role="status"
      aria-label="Cargando catálogo"
      aria-busy="true"
      className={`grid gap-3 ${COLUMN_CLASSES[columns]}`}
    >
      {Array.from({ length: count }, (_, index) => (
        <li key={index} aria-hidden="true">
          <Card className="@container flex h-full flex-col">
            <CardHeader className="flex-1 p-3 pb-2">
              <div className="flex flex-col gap-2.5 @[270px]:flex-row @[270px]:items-start @[270px]:gap-3">
                <Skeleton className="h-28 w-full shrink-0 rounded-xl @[270px]:h-20 @[270px]:w-20" />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <Skeleton className="h-4 w-4/5" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
            </CardHeader>
            <div className="mt-auto flex flex-col gap-2 px-3 pb-3 @[270px]:flex-row @[270px]:items-center @[270px]:justify-between">
              <div className="flex items-baseline justify-between gap-2 @[270px]:justify-start">
                <Skeleton className="h-5 w-16" />
                <Skeleton className="h-4 w-12 rounded-full" />
              </div>
              <Skeleton className="h-8 w-full rounded-lg @[270px]:h-9 @[270px]:w-24" />
            </div>
          </Card>
        </li>
      ))}
      <span className="sr-only">Cargando catálogo…</span>
    </ul>
  );
}

export default function CatalogGrid({ products, columns, onAdd }: CatalogGridProps) {
  const items = useCartStore((state) => state.items);
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    for (const product of products) {
      if (!product.image_file_id) continue;
      const key = product.id ?? product.sku ?? product.name ?? "";
      if (!key || imageUrls[key]) continue;
      fetchVaultDownloadUrl(product.image_file_id)
        .then((url) => {
          if (!cancelled) setImageUrls((current) => ({ ...current, [key]: url }));
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [products, imageUrls]);

  if (products.length === 0) {
    return (
      <div className="flex min-h-64 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border p-8 text-center text-muted-foreground">
        <Package className="h-8 w-8" aria-hidden="true" />
        <p className="text-sm font-medium">No se encontraron productos.</p>
        <p className="text-xs">Prueba con otro nombre, SKU o código de barras.</p>
      </div>
    );
  }

  return (
    <ul
      className={`animate-fade-slide-in grid gap-3 ${COLUMN_CLASSES[columns]}`}
      aria-label="Catálogo de productos"
    >
      {products.map((product, index) => {
        const sku = product.sku ?? "";
        const key = product.id ?? sku ?? product.name ?? String(index);
        const label = unitLabel(product.unit_of_measure);
        const weighted = product.is_weighable ?? isWeightedUnit(product.unit_of_measure);
        const hasStock =
          typeof product.stock_quantity === "number" || typeof product.stock === "number";
        const stockScaled =
          product.stock_quantity ??
          (typeof product.stock === "number" ? toScaled(product.stock) : 0);
        const outOfStock = hasStock && stockScaled <= 0;
        const inCart = items.find((item) => item.sku === sku);
        const imageUrl = product.image_file_id && !failedImages[key] ? imageUrls[key] : undefined;
        const storage = storageLabel(product);

        return (
          <li key={`${sku || "product"}-${index}`}>
            <Card className="@container flex h-full flex-col">
              <CardHeader className="flex-1 p-3 pb-2">
                <div className="flex flex-col gap-2.5 @[270px]:flex-row @[270px]:items-start @[270px]:gap-3">
                  <span
                    className={`relative flex h-28 w-full shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border/50 @[270px]:h-20 @[270px]:w-20 ${
                      imageUrl ? "bg-muted/40 dark:bg-white/95" : "bg-muted/60"
                    }`}
                  >
                    {imageUrl ? (
                      <img
                        src={imageUrl}
                        alt={product.name ?? "Producto"}
                        loading="lazy"
                        className="h-full w-full object-contain p-1.5 mix-blend-multiply dark:mix-blend-normal"
                        onError={() =>
                          setFailedImages((current) =>
                            current[key] ? current : { ...current, [key]: true },
                          )
                        }
                      />
                    ) : (
                      <Package className="h-7 w-7 text-muted-foreground/60" aria-hidden="true" />
                    )}
                    {product.is_favorite && (
                      <Badge
                        variant="accent"
                        title="Favorito"
                        className="absolute top-1 right-1 shrink-0 px-1.5 py-0.5 text-[10px]"
                      >
                        <Star className="h-3 w-3" aria-hidden="true" />
                        <span className="@[270px]:sr-only">Favorito</span>
                      </Badge>
                    )}
                  </span>

                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="line-clamp-2 text-sm leading-tight font-semibold">
                      {product.name ?? "Producto"}
                    </span>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="font-mono">{sku || "—"}</span>
                      {product.category_name && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[11px]">{product.category_name}</span>
                        </>
                      )}
                    </div>

                    {(storage || product.is_perishable) && (
                      <span className="flex flex-wrap gap-1 pt-0.5">
                        {storage && (
                          <Badge variant="secondary" className="text-[10px]">
                            {storage === "Congelado" ? (
                              <Snowflake className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <Refrigerator className="h-3 w-3" aria-hidden="true" />
                            )}
                            {storage}
                          </Badge>
                        )}
                        {product.is_perishable && (
                          <Badge variant="amber" className="text-[10px]">
                            Perecedero
                          </Badge>
                        )}
                      </span>
                    )}
                  </div>
                </div>
              </CardHeader>

              <CardFooter className="mt-auto flex flex-col items-stretch gap-2 p-3 pt-0 @[270px]:flex-row @[270px]:items-center @[270px]:justify-between @[270px]:gap-3">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 @[270px]:justify-start">
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-1 whitespace-nowrap">
                      <span className="text-lg font-bold tabular-nums text-accent-brand">
                        {formatScaledMoney(productUnitPrice(product))}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        / {weighted ? "peso" : "u."}
                      </span>
                    </div>
                    {inCart && (
                      <p className="text-[11px] font-medium text-muted-foreground">
                        En carrito: {formatScaledQuantity(inCart.quantity)} {label}
                      </p>
                    )}
                  </div>
                  {hasStock &&
                    (outOfStock ? (
                      <Badge variant="destructive" className="shrink-0 text-[10px]">
                        Agotado
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="shrink-0 font-mono text-[10px]">
                        {formatScaledQuantity(stockScaled)} {label}
                      </Badge>
                    ))}
                </div>

                <Button
                  size="sm"
                  variant={outOfStock ? "outline" : "accent"}
                  className="w-full shrink-0 @[270px]:h-9 @[270px]:w-auto @[270px]:px-4"
                  disabled={outOfStock}
                  onClick={() => onAdd(product)}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  {outOfStock ? "Agotado" : "Agregar"}
                </Button>
              </CardFooter>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
