import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";

export interface LinkedFilter {
  param: string;
  label: string;
  value: ReactNode;
}

/**
 * Filters that arrive through a link and have no field of their own, each with
 * a button to remove it. Name them in `FilterForm`'s `keep` as well.
 */
export function LinkedFilters({
  basePath,
  filters,
}: {
  basePath: string;
  filters: LinkedFilter[];
}) {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const active = filters.filter(({ param }) => searchParams.get(param));
  if (active.length === 0) return null;

  const without = (param: string) => {
    const rest = new URLSearchParams(searchParams);
    rest.delete(param);
    rest.delete("page");
    const query = rest.toString();
    return query ? `${basePath}?${query}` : basePath;
  };

  return (
    <div className="flex flex-wrap gap-2 mb-4">
      {active.map(({ param, label, value }) => (
        <span
          key={param}
          className="badge badge-lg badge-ghost gap-1"
          data-testid={`linked-filter-${param}`}
        >
          <span className="opacity-70">{label}:</span>
          {value}
          <Link
            to={without(param)}
            className="ml-1 opacity-70 hover:opacity-100"
            aria-label={t("common.remove_filter", { label })}
          >
            ✕
          </Link>
        </span>
      ))}
    </div>
  );
}
