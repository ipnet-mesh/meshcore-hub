import { useTranslation } from "react-i18next";

import { IconClock } from "@/components/icons";
import { useAppConfig } from "@/context/AppConfigContext";
import { useDashboardStats } from "@/hooks/useDashboardStats";
import { formatNumber } from "@/utils/format";
import { formatDay, type DashboardRecords } from "@/utils/stats";

import { CardBody, StatsCard } from "./StatsCard";

const RECORDS = [
  ["packets", "packets", "entities.packets"],
  ["messages", "messages", "entities.messages"],
  ["adverts", "advertisements", "entities.advertisements"],
  ["active_nodes", "nodes", "dashboard.nodes_heard"],
] as const;

/** All-time totals and busiest days, whatever range is chosen. */
export function RecordsCard({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { features, datetime_locale: locale } = useAppConfig();
  const query = useDashboardStats<DashboardRecords>("records");
  const rows = RECORDS.flatMap(([key, feature, label]) => {
    const record = query.data?.[key];
    return record && features?.[feature] !== false ? [{ key, label, record }] : [];
  });

  return (
    <StatsCard
      colorVar="--color-base-content"
      icon={<IconClock className="h-5 w-5" />}
      title={t("dashboard.records")}
      subtitle={t("dashboard.range_all")}
      className={className}
    >
      <CardBody query={query} empty={!rows.length} className="h-52">
        {() => (
          <ul className="divide-y divide-hairline">
            {rows.map(({ key, label, record }) => (
              <li key={key} className="py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm">{t(label)}</span>
                  <span className="text-xl font-semibold tabular-nums">
                    {formatNumber(record.total)}
                  </span>
                </div>
                <div className="flex flex-wrap justify-between gap-x-4 text-xs opacity-70">
                  <span>
                    {t("dashboard.since", { date: formatDay(record.since, locale) })}
                  </span>
                  {record.busiest && (
                    <span>
                      {t("dashboard.busiest_day", {
                        date: formatDay(record.busiest.date, locale),
                        count: formatNumber(record.busiest.count),
                      })}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </StatsCard>
  );
}
