import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";

import { StatsTrendChart } from "@/components/charts/Charts";
import {
  IconAdvertisements,
  IconMessages,
  IconNodes,
  IconPackets,
} from "@/components/icons";
import { useAppConfig } from "@/context/AppConfigContext";
import { useDashboardStats, usePeriodText } from "@/hooks/useDashboardStats";
import { ChartColors } from "@/utils/charts";
import { formatNumber } from "@/utils/format";
import { advertsUrl, messagesUrl, packetsUrl } from "@/utils/links";
import type { StatsRange, Trend, TrendPoint } from "@/utils/stats";

import { CardBody, ChangeBadge, panelStyle } from "./StatsCard";

interface TrendSpec {
  key: string;
  feature: string;
  /** The full list behind the number. */
  to: string;
  /** The list for one point of the chart. */
  drillDown?: (point: TrendPoint) => string;
  colorVar: string;
  icon: ReactNode;
  entity: string;
  color: () => [line: string, fill: string];
}

const days = ({ start, end }: TrendPoint) => ({ since: start, until: end });

// In order of preference for the lead chart
const TRENDS: TrendSpec[] = [
  {
    key: "packets",
    feature: "packets",
    to: "/packets",
    drillDown: (point) => packetsUrl(days(point)),
    colorVar: "--color-packets",
    icon: <IconPackets className="h-5 w-5" />,
    entity: "entities.packets",
    color: () => [ChartColors.packets, ChartColors.packetsFill],
  },
  {
    key: "messages",
    feature: "messages",
    to: "/messages",
    // The chart counts likely spam too.
    drillDown: (point) => messagesUrl({ ...days(point), include_spam: "true" }),
    colorVar: "--color-messages",
    icon: <IconMessages className="h-5 w-5" />,
    entity: "entities.messages",
    color: () => [ChartColors.messages, ChartColors.messagesFill],
  },
  {
    key: "adverts",
    feature: "advertisements",
    to: "/advertisements",
    // Flood adverts, as in the chart.
    drillDown: (point) => advertsUrl({ ...days(point), route_type: null }),
    colorVar: "--color-adverts",
    icon: <IconAdvertisements className="h-5 w-5" />,
    entity: "entities.advertisements",
    color: () => [ChartColors.adverts, ChartColors.advertsFill],
  },
  {
    key: "nodes",
    feature: "nodes",
    to: "/nodes",
    colorVar: "--color-nodes",
    icon: <IconNodes className="h-5 w-5" />,
    entity: "entities.nodes",
    color: () => [ChartColors.nodes, ChartColors.nodesFill],
  },
];

function TrendCard({
  spec,
  range,
  lead = false,
  className = "",
}: {
  spec: TrendSpec;
  range: StatsRange;
  lead?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const periodText = usePeriodText();
  const query = useDashboardStats<Trend>(`trends/${spec.key}`, { range });
  const trend = query.data;
  const { drillDown } = spec;
  const [borderColor, backgroundColor] = spec.color();

  const title = (
    <>
      <span className="text-[var(--panel-color)]">{spec.icon}</span>
      <Link to={spec.to} className="link link-hover">
        {t(spec.entity)}
      </Link>
    </>
  );
  const subtitle =
    spec.key === "nodes" || !trend
      ? periodText(range, trend)
      : `${t(`dashboard.per_${trend.step}`)} · ${periodText(range, trend)}`;
  const figure = (size: string) => (
    <div
      className={`${size} font-semibold tabular-nums leading-none text-[var(--panel-color)]`}
    >
      {trend?.total == null ? "–" : formatNumber(trend.total)}
    </div>
  );
  const change = (
    <ChangeBadge total={trend?.total} previous={trend?.previous_total} />
  );
  const chart = (height: string) => (
    <CardBody query={query} empty={!trend?.data.length} className={height}>
      {() => (
        <StatsTrendChart
          trend={trend!}
          series={[
            {
              points: trend!.data,
              label: t(spec.entity),
              borderColor,
              backgroundColor,
            },
          ]}
          compact={!lead}
          onPick={drillDown && ((point) => navigate(drillDown(point)))}
          className={lead ? "relative h-60 lg:h-auto lg:min-h-72 lg:flex-1" : height}
        />
      )}
    </CardBody>
  );

  if (!lead) {
    return (
      <section
        className={`card surface min-w-0 ${className}`}
        data-testid="dashboard-compact"
        style={panelStyle(spec.colorVar)}
      >
        <div className="card-body p-5 flex-row items-center gap-4">
          <div className="shrink-0">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              {title}
            </h2>
            <div className="flex items-center gap-2 my-2">
              {figure("text-3xl")}
              {change}
            </div>
            <p className="text-xs opacity-70">{subtitle}</p>
          </div>
          <div className="flex-1 min-w-0">{chart("h-20")}</div>
        </div>
      </section>
    );
  }
  return (
    <section
      className={`card surface min-w-0 ${className}`}
      data-testid="dashboard-lead"
      data-lead={spec.key}
      style={panelStyle(spec.colorVar)}
    >
      <div className="card-body">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 mb-2">
          <div>
            <h2 className="card-title text-xl">{title}</h2>
            <p className="text-sm opacity-70">{subtitle}</p>
          </div>
          <div className="flex items-center gap-3">
            {change}
            {figure("text-5xl sm:text-6xl tracking-tight")}
          </div>
        </div>
        {chart("h-60 lg:h-72")}
      </div>
    </section>
  );
}

/** A large chart of the main metric beside small ones of the others. */
export function TrendCards({ range }: { range: StatsRange }) {
  const { features } = useAppConfig();
  const [lead, ...others] = TRENDS.filter(
    ({ feature }) => features?.[feature] !== false,
  );
  if (!lead) return null;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <TrendCard
        spec={lead}
        range={range}
        lead
        className={others.length ? "lg:col-span-8" : "lg:col-span-12"}
      />
      {others.length > 0 && (
        <div className="flex flex-col gap-4 min-w-0 lg:col-span-4">
          {/* Nodes, adverts, messages from top to bottom */}
          {others.reverse().map((spec) => (
            <TrendCard key={spec.key} spec={spec} range={range} className="flex-1" />
          ))}
        </div>
      )}
    </div>
  );
}
