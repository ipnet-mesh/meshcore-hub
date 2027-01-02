import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";

import { BreakdownCard } from "@/components/dashboard/BreakdownCard";
import { BusiestHoursCard } from "@/components/dashboard/BusiestHoursCard";
import { NodeActivityCard } from "@/components/dashboard/NodeActivityCard";
import { RecentCards } from "@/components/dashboard/RecentCards";
import { RecordsCard } from "@/components/dashboard/RecordsCard";
import { RouteCards, type RoutesOverview } from "@/components/dashboard/RouteCards";
import { Choice } from "@/components/dashboard/StatsCard";
import { TopNodesCard } from "@/components/dashboard/TopNodesCard";
import { TrendCards } from "@/components/dashboard/TrendCards";
import { IconDashboard } from "@/components/icons";
import { PageHeader } from "@/components/PageHeader";
import { useAppConfig } from "@/context/AppConfigContext";
import { useDashboardStats } from "@/hooks/useDashboardStats";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useThemeColors } from "@/hooks/useThemeColors";
import {
  DEFAULT_RANGE,
  parseStatsRange,
  STATS_RANGES,
  type StatsRange,
} from "@/utils/stats";

const ROW = "grid grid-cols-1 lg:grid-cols-12 gap-4";

export function DashboardPage() {
  const { t } = useTranslation();
  const features = useAppConfig().features ?? {};
  usePageTitle("entities.dashboard");
  useThemeColors();

  const [searchParams, setSearchParams] = useSearchParams();
  const range = parseStatsRange(searchParams.get("range"));
  const setRange = (next: StatsRange) =>
    setSearchParams(
      (params) => {
        if (next === DEFAULT_RANGE) params.delete("range");
        else params.set("range", next);
        return params;
      },
      { replace: true },
    );

  const showNodes = features.nodes !== false;
  const showMessages = features.messages !== false;
  const showPackets = features.packets !== false;
  const showActivity =
    showPackets || showMessages || features.advertisements !== false;

  // Whether there are any routes decides the layout of the row they are in.
  const routesEnabled = features.routes !== false;
  const routes = useDashboardStats<RoutesOverview>(
    "routes-overview",
    { range },
    routesEnabled,
  );
  const showRoutes =
    routesEnabled && (!routes.data || (routes.data.routes ?? []).length > 0);

  return (
    <>
      <PageHeader title={t("entities.dashboard")} icon={IconDashboard} />
      <div className="mb-4">
        <Choice
          label={t("dashboard.range")}
          value={range}
          options={STATS_RANGES.map((value) => ({
            value,
            label: t(`dashboard.range_short_${value}`),
          }))}
          onChange={setRange}
        />
      </div>

      <div className="flex flex-col gap-4">
        <TrendCards range={range} />

        <div className={ROW}>
          {showNodes && <NodeActivityCard range={range} className="lg:col-span-8" />}
          <RecordsCard className={showNodes ? "lg:col-span-4" : "lg:col-span-12"} />
        </div>

        {showActivity && (
          <div className={ROW}>
            <BusiestHoursCard
              range={range}
              className={showMessages ? "lg:col-span-8" : "lg:col-span-12"}
            />
            {showMessages && (
              <BreakdownCard kind="channel" range={range} className="lg:col-span-4" />
            )}
          </div>
        )}

        {(showPackets || showRoutes) && (
          <div className={ROW}>
            {showRoutes && (
              <RouteCards
                range={range}
                query={routes}
                className={showPackets ? "lg:col-span-7" : "lg:col-span-12"}
              />
            )}
            {showPackets && (
              <div
                className={`grid gap-4 min-w-0 ${showRoutes ? "lg:col-span-5" : "sm:grid-cols-2 lg:col-span-12"}`}
              >
                <BreakdownCard kind="event-type" range={range} />
                <BreakdownCard kind="path-width" range={range} />
              </div>
            )}
          </div>
        )}

        {showNodes && <TopNodesCard range={range} />}

        <RecentCards />
      </div>
    </>
  );
}
