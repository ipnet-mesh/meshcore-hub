import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";

import type { ActiveFilter } from "@/components/ActiveFilters";
import { useAppConfig } from "@/context/AppConfigContext";
import {
  dateRangeToApi,
  parseDateRange,
  PERIODS,
  type DateRange,
  type Period,
} from "@/utils/dateRange";

export function usePeriodLabel() {
  const { t } = useTranslation();
  return (period: Period) =>
    period === "24h"
      ? t("time.last_24_hours")
      : t("time.last_n_days", { n: PERIODS[period] / 24 });
}

/** The date filter of a list, read from the address. */
export function useDateRange() {
  const { t } = useTranslation();
  const { timezone_iana: timeZone } = useAppConfig();
  const periodLabel = usePeriodLabel();
  const [searchParams] = useSearchParams();
  const range = parseDateRange(searchParams);
  const { period, since, until } = range;
  const active = !!(period || since || until);

  const filter: ActiveFilter = {
    param: ["period", "since", "until"],
    label: t("common.date_range"),
    value: period
      ? periodLabel(period)
      : active
        ? `${since || "…"} – ${until || "…"}`
        : null,
  };
  return {
    range,
    active,
    /** For links within the page. */
    params: { ...range } as Record<keyof DateRange, string>,
    /** Call when fetching, as a period ends now. */
    toApi: () => dateRangeToApi(range, timeZone || "UTC"),
    filter,
  };
}
