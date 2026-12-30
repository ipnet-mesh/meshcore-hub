import type { ReactNode } from "react";
import { Bar, Line } from "react-chartjs-2";
import { useTranslation } from "react-i18next";

import { useThemeColors } from "@/hooks/useThemeColors";
import {
  buildActivityChart,
  buildHourlyBar,
  buildLineChart,
  buildRouteDetailStrip,
  buildRoutesTrend,
  buildStackedBar,
  type ActivitySeries,
  type BreakdownBucket,
  type RouteHistory,
  type RouteOverviewEntry,
} from "@/utils/charts";

function ChartFrame({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  return <div className={className}>{children}</div>;
}

export function ActivityChart({
  advertData,
  messageData,
  className = "h-48",
}: {
  advertData: ActivitySeries | null;
  messageData: ActivitySeries | null;
  className?: string;
}) {
  useThemeColors();
  const { t } = useTranslation();
  const cfg = buildActivityChart(advertData, messageData, t);
  return (
    <ChartFrame className={className}>
      {cfg && <Line data={cfg.data} options={cfg.options} />}
    </ChartFrame>
  );
}

export function TrendLineChart({
  data,
  label,
  borderColor,
  backgroundColor,
  fill = true,
  compact = false,
  className = "h-32",
}: {
  data: ActivitySeries | null;
  label: string;
  borderColor: string;
  backgroundColor: string;
  fill?: boolean;
  compact?: boolean;
  className?: string;
}) {
  useThemeColors();
  const cfg = buildLineChart(data, label, borderColor, backgroundColor, fill, compact);
  return (
    <ChartFrame className={className}>
      {cfg && <Line data={cfg.data} options={cfg.options} />}
    </ChartFrame>
  );
}

export function StackedBarChart({
  buckets,
  colors,
  className = "h-32",
}: {
  buckets: BreakdownBucket[] | null;
  colors: string[];
  className?: string;
}) {
  useThemeColors();
  const cfg = buildStackedBar(buckets, colors);
  return (
    <ChartFrame className={className}>
      {cfg && <Bar data={cfg.data} options={cfg.options} />}
    </ChartFrame>
  );
}

export function HourlyBarChart({
  counts,
  label,
  className = "h-32",
}: {
  counts: number[];
  label: string;
  className?: string;
}) {
  useThemeColors();
  const cfg = buildHourlyBar(counts, label);
  return (
    <ChartFrame className={className}>
      {cfg && <Bar data={cfg.data} options={cfg.options} />}
    </ChartFrame>
  );
}

export function RoutesTrendChart({
  routes,
  className = "h-32",
}: {
  routes: RouteOverviewEntry[] | null;
  className?: string;
}) {
  useThemeColors();
  const { t } = useTranslation();
  const cfg = buildRoutesTrend(routes, t);
  return (
    <ChartFrame className={className}>
      {cfg && <Line data={cfg.data} options={cfg.options} />}
    </ChartFrame>
  );
}

export function RouteDetailStrip({ data }: { data: RouteHistory | undefined }) {
  useThemeColors();
  const { t } = useTranslation();
  const cfg = buildRouteDetailStrip(data, t);
  return (
    <div style={{ height: "40px" }}>
      {cfg && <Bar data={cfg.data} options={cfg.options} />}
    </div>
  );
}
