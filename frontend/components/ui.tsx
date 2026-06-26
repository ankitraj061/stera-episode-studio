"use client";

import { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import clsx from "clsx";
import { Loader2 } from "lucide-react";

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={clsx("glass rounded-2xl shadow-xl shadow-black/30", className)}>
      {children}
    </div>
  );
}

export function Button({
  children,
  className,
  variant = "primary",
  loading = false,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  loading?: boolean;
}) {
  const variants = {
    primary:
      "bg-gradient-to-r from-accent to-accent-glow text-white shadow-lg shadow-accent/30 hover:shadow-accent/50 hover:brightness-110",
    secondary: "bg-surface-raised text-gray-200 border border-border hover:border-accent/50",
    ghost: "bg-transparent text-gray-300 hover:bg-white/5",
    danger: "bg-red-500/10 text-red-400 border border-red-500/30 hover:bg-red-500/20",
  };

  return (
    <button
      className={clsx(
        "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50",
        variants[variant],
        className
      )}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={clsx(
        "w-full rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-gray-100 placeholder:text-gray-500 outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/20",
        props.className
      )}
      {...props}
    />
  );
}

const STATUS_STYLES: Record<string, string> = {
  discovered: "bg-sky-500/10 text-sky-300 border-sky-500/30",
  invalid: "bg-red-500/10 text-red-300 border-red-500/30",
  processed: "bg-emerald-500/10 text-emerald-300 border-emerald-500/30",
  queued: "bg-amber-500/10 text-amber-300 border-amber-500/30",
  running: "bg-accent/10 text-accent-glow border-accent/30",
  done: "bg-emerald-500/10 text-emerald-300 border-emerald-500/30",
  failed: "bg-red-500/10 text-red-300 border-red-500/30",
};

export function Badge({ status }: { status: string }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium capitalize",
        STATUS_STYLES[status] || "bg-gray-500/10 text-gray-300 border-gray-500/30"
      )}
    >
      {status}
    </span>
  );
}

export function ProgressBar({ value, animated = false }: { value: number; animated?: boolean }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-surface-raised">
      <div
        className={clsx(
          "h-full rounded-full bg-gradient-to-r from-accent to-accent-glow transition-all duration-500",
          animated && "shimmer"
        )}
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}

export function PageHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="mb-8">
      <h1 className="text-2xl font-semibold tracking-tight text-white">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-gray-400">{subtitle}</p>}
    </div>
  );
}
