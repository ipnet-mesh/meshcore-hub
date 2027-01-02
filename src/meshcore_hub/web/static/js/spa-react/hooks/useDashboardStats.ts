import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { getChannelLabelsMap, useAppConfig } from "@/context/AppConfigContext";
import { apiGet } from "@/utils/api";
import { qk } from "@/utils/queryKeys";
import { formatDay, type StatsPeriod, type StatsRange } from "@/utils/stats";

/** One dashboard request. Cards asking for the same thing share it. */
export function useDashboardStats<T>(
  path: string,
  params: Record<string, string> = {},
  enabled = true,
) {
  return useQuery({
    queryKey: qk.dashboard.series(path, params),
    queryFn: ({ signal }) =>
      apiGet<T>(`/api/v1/dashboard/${path}`, params, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Describes the days a card covers, such as "Last 30 days". */
export function usePeriodText() {
  const { t } = useTranslation();
  const { datetime_locale: locale } = useAppConfig();
  return (range: StatsRange, period?: StatsPeriod): string => {
    if (period?.start && (period.shortened || range === "all")) {
      return t("dashboard.since", { date: formatDay(period.start, locale) });
    }
    return t(`dashboard.range_${range}`);
  };
}

/** Channel names by index. */
export function useChannelLabels(): Map<number, string> {
  const config = useAppConfig();
  const { data } = useQuery({
    queryKey: qk.channels.list({}),
    queryFn: ({ signal }) =>
      apiGet<{ items?: { channel_hash: string; name: string }[] }>(
        "/api/v1/channels",
        {},
        { signal },
      ),
  });
  return new Map([
    ...getChannelLabelsMap(config),
    ...(data?.items ?? [])
      .map((ch): [number, string] => [parseInt(ch.channel_hash, 16), ch.name])
      .filter(([idx]) => Number.isInteger(idx)),
  ]);
}
