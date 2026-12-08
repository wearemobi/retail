import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./cn";

export const alertVariants = cva(
  "relative grid w-full grid-cols-[1fr] has-[>svg]:grid-cols-[auto_1fr] items-start gap-x-3 gap-y-1 rounded-xl border px-4 py-3 text-sm [&>svg]:row-span-2 [&>svg]:mt-0.5 [&>svg]:shrink-0 [&>svg~*]:col-start-2",
  {
    variants: {
      variant: {
        default: "border-border bg-card text-card-foreground",
        warning:
          "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/60 dark:text-amber-50",
        destructive:
          "border-destructive/30 bg-destructive/10 text-destructive dark:border-destructive/50",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface AlertProps
  extends HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof alertVariants> {}

export function Alert({ className, variant, role = "alert", ...props }: AlertProps) {
  return (
    <div
      role={role}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  );
}

export function AlertTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h5
      className={cn("text-sm font-semibold leading-5 tracking-tight", className)}
      {...props}
    />
  );
}

export function AlertDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return (
    <div
      className={cn("text-xs leading-relaxed opacity-85", className)}
      {...props}
    />
  );
}
