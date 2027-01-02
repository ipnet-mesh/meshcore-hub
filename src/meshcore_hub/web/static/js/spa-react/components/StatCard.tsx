import type { ReactNode } from "react";
import { Link } from "react-router";
import { formatNumber } from "@/utils/format";

interface StatCardProps {
  icon: ReactNode;
  color: string;
  title: string;
  value: number | string;
  description?: string;
  /** `card` is a boxed tile; `strip` is a large unboxed counter. */
  variant?: "card" | "strip";
  /** Where the title leads. */
  to?: string;
}

export function StatCard({
  icon,
  color,
  title,
  value,
  description,
  variant = "card",
  to,
}: StatCardProps) {
  const heading = to ? (
    <Link to={to} className="link link-hover">
      {title}
    </Link>
  ) : (
    title
  );
  if (variant === "strip") {
    const text = formatNumber(value);
    return (
      <div
        className="stat @container block p-0 pl-4 sm:pl-5 border-0 border-l-2 border-l-[var(--panel-color)]"
        style={{ "--panel-color": color } as React.CSSProperties}
      >
        <div
          className="stat-value [--stat-size:2.25rem] sm:[--stat-size:3rem] xl:[--stat-size:3.75rem] font-semibold tracking-tight tabular-nums leading-none"
          style={{
            color,
            // Digits are ~0.6em wide: shrink long counts to fit the column
            fontSize: `min(var(--stat-size), ${(100 / (0.62 * text.length)).toFixed(1)}cqi)`,
          }}
        >
          {text}
        </div>
        <div className="stat-title flex items-center gap-2 mt-3 text-base font-medium text-base-content">
          {icon}
          {heading}
        </div>
        {description && <div className="stat-desc mt-0.5">{description}</div>}
      </div>
    );
  }

  return (
    <div
      className="stat rounded-box panel-accent !py-3"
      style={{ "--panel-color": color } as React.CSSProperties}
    >
      <div className="stat-figure icon-chip p-2.5">
        {icon}
      </div>
      <div className="stat-title">{heading}</div>
      <div className="stat-value text-3xl font-semibold tabular-nums" style={{ color }}>{formatNumber(value)}</div>
      {description && <div className="stat-desc">{description}</div>}
    </div>
  );
}
