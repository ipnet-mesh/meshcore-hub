import { useTranslation } from "react-i18next";

import { StatsTrendChart } from "@/components/charts/Charts";
import { IconPulse } from "@/components/icons";
import { useDashboardStats, usePeriodText } from "@/hooks/useDashboardStats";
import { ChartColors } from "@/utils/charts";
import { formatNumber } from "@/utils/format";
import type { StatsRange, Trend } from "@/utils/stats";

import { CardBody, ChangeBadge, StatsCard } from "./StatsCard";

/** How many nodes were heard, and how many for the first time. */
export function NodeActivityCard({
  range,
  className,
}: {
  range: StatsRange;
  className?: string;
}) {
  const { t } = useTranslation();
  const periodText = usePeriodText();
  const active = useDashboardStats<Trend>("trends/active-nodes", { range });
  const added = useDashboardStats<Trend>("trends/new-nodes", { range });
  const trend = active.data;

  // The two can start on different days, so match points by their day.
  const addedByDay = new Map(added.data?.data.map((point) => [point.end, point]));
  const figures = [
    [t("dashboard.active"), trend] as const,
    [t("dashboard.new"), added.data] as const,
  ];

  return (
    <StatsCard
      colorVar="--color-nodes"
      icon={<IconPulse className="h-5 w-5" />}
      title={t("dashboard.node_activity")}
      subtitle={
        trend
          ? `${t(`dashboard.per_${trend.step}`)} · ${periodText(range, trend)}`
          : periodText(range)
      }
      className={className}
      actions={
        <dl className="flex gap-6">
          {figures.map(([label, data]) => (
            <div key={label}>
              <dt className="text-xs opacity-70">{label}</dt>
              <dd className="flex items-center gap-2 text-2xl font-semibold tabular-nums leading-tight">
                {data?.total == null ? "–" : formatNumber(data.total)}
                <ChangeBadge total={data?.total} previous={data?.previous_total} />
              </dd>
            </div>
          ))}
        </dl>
      }
    >
      <CardBody query={active} empty={!trend?.data.length} className="h-52">
        {() => (
          <StatsTrendChart
            trend={trend!}
            series={[
              {
                points: trend!.data,
                label: t("dashboard.active"),
                borderColor: ChartColors.nodes,
                backgroundColor: ChartColors.nodesFill,
              },
              {
                points: trend!.data.map(
                  (point) => addedByDay.get(point.end) ?? { ...point, count: null },
                ),
                label: t("dashboard.new"),
                borderColor: ChartColors.text,
                dashed: true,
              },
            ]}
            className="relative h-52 lg:h-auto lg:min-h-52 lg:flex-1"
          />
        )}
      </CardBody>
    </StatsCard>
  );
}
