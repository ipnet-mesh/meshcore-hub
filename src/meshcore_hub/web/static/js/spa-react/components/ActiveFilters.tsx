import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";

export interface ActiveFilter {
  /** Name in the address, or several that only make sense together. */
  param: string | string[];
  label: string;
  value: ReactNode;
}

/** What narrows a list, each with a button to remove it. */
export function ActiveFilters({
  basePath,
  filters,
}: {
  basePath: string;
  filters: ActiveFilter[];
}) {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const active = filters
    .map((filter) => ({ ...filter, names: [filter.param].flat() }))
    .filter(
      ({ names, value }) => value && names.some((name) => searchParams.get(name)),
    );
  if (active.length === 0) return null;

  const without = (names: string[]) => {
    const rest = new URLSearchParams(searchParams);
    for (const name of [...names, "page"]) rest.delete(name);
    const query = rest.toString();
    return query ? `${basePath}?${query}` : basePath;
  };

  return (
    <div className="flex flex-wrap gap-2 mb-4">
      {active.map(({ names, label, value }) => (
        <span
          key={names[0]}
          className="badge badge-lg badge-ghost gap-1 max-w-full"
          data-testid={`active-filter-${names[0]}`}
        >
          <span className="opacity-70">{label}:</span>
          <span className="truncate">{value}</span>
          <Link
            to={without(names)}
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
