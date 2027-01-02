import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";

import { ALL_OBSERVERS } from "@/utils/links";

/** Settings that don't hide anything from a list. */
const NOT_A_FILTER = ["sort", "order", "limit", "page"];
const narrows = (name: string, value: string) =>
  !NOT_A_FILTER.includes(name) &&
  !name.startsWith("include_") &&
  value !== "" &&
  value !== "all";

/** Message of an empty list, with a way out when filters may have emptied it. */
export function NoMatches({
  basePath,
  children,
}: {
  basePath: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();

  const rest = new URLSearchParams();
  let filtered = false;
  for (const [name, value] of searchParams) {
    if (!narrows(name, value)) {
      if (name !== "page") rest.append(name, value);
      continue;
    }
    filtered = true;
    // Without this, the remembered observers would apply again.
    if (name === "observed_by") rest.set(name, ALL_OBSERVERS);
  }
  const query = rest.toString();

  return (
    <>
      <p>{children}</p>
      {filtered && (
        <Link
          to={query ? `${basePath}?${query}` : basePath}
          className="btn btn-sm btn-outline mt-4"
          data-testid="clear-filters"
        >
          {t("common.clear_filters")}
        </Link>
      )}
    </>
  );
}
