import type { CSSProperties, ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { formatNumber } from "@/utils/format";
import { percentChange } from "@/utils/stats";

/** The parts of a query that decide what a card shows. */
interface CardQuery {
  data?: unknown;
  error: Error | null;
  isPlaceholderData?: boolean;
}

export function panelStyle(colorVar: string): CSSProperties {
  return { "--panel-color": `var(${colorVar})` } as CSSProperties;
}

/** Shows content once it has loaded, or why it has not, in the card's own space. */
export function CardBody({
  query,
  empty = false,
  className = "min-h-20",
  children,
}: {
  query: CardQuery;
  /** Loaded, but without anything to show. */
  empty?: boolean;
  className?: string;
  children: () => ReactNode;
}) {
  const { t } = useTranslation();
  if (query.data === undefined) {
    return query.error ? (
      <p role="alert" className="text-sm text-error">
        {query.error.message || t("common.failed_to_load_page")}
      </p>
    ) : (
      <div
        className={`skeleton w-full ${className}`}
        role="status"
        aria-label={t("common.loading")}
      />
    );
  }
  if (empty) {
    return <p className="text-sm opacity-70">{t("dashboard.nothing_recorded")}</p>;
  }
  return (
    <div
      className={`min-w-0 flex flex-col flex-1 transition-opacity ${query.isPlaceholderData ? "opacity-50" : ""}`}
    >
      {children()}
    </div>
  );
}

/** Change against the period before. Neutral, as more is not always better. */
export function ChangeBadge({
  total,
  previous,
}: {
  total: number | null | undefined;
  previous: number | null | undefined;
}) {
  const { t } = useTranslation();
  const change = percentChange(total, previous);
  if (change === null) return null;
  return (
    <span
      className="badge badge-ghost badge-sm tabular-nums whitespace-nowrap"
      data-testid="change-badge"
      title={t("dashboard.compared_with", { count: formatNumber(previous) })}
    >
      {change > 0 ? "▲ " : change < 0 ? "▼ " : ""}
      {formatNumber(Math.abs(change))}%
    </span>
  );
}

export function StatsCard({
  colorVar,
  icon,
  title,
  subtitle,
  value,
  actions,
  className = "",
  children,
}: {
  colorVar: string;
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: string;
  value?: number | null;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={`card surface min-w-0 ${className}`}
      style={panelStyle(colorVar)}
    >
      <div className="card-body">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="card-title text-base">
              {icon && <span className="text-[var(--panel-color)]">{icon}</span>}
              {title}
            </h2>
            {subtitle && <p className="text-xs opacity-70">{subtitle}</p>}
          </div>
          {actions}
          {value != null && (
            <div className="text-3xl font-semibold tabular-nums leading-none text-[var(--panel-color)]">
              {formatNumber(value)}
            </div>
          )}
        </div>
        {children}
      </div>
    </section>
  );
}

/** A small row of buttons of which one is active. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="join" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={`join-item btn btn-sm ${option.value === value ? "bg-base-content/20" : ""}`}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
