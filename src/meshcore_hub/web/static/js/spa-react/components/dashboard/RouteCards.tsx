import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { RoutesTrendChart } from "@/components/charts/Charts";
import { RouteRef } from "@/components/EntityLinks";
import { usePeriodText } from "@/hooks/useDashboardStats";
import { averageRouteTier } from "@/utils/charts";
import type { StatsRange } from "@/utils/stats";

import { CardBody, StatsCard } from "./StatsCard";

interface RouteHealthEntry {
  date: string;
  end?: string | null;
  /** Null if there is no history for these days. */
  quality: string | null;
  matched_count: number;
}

interface RouteOverviewItem {
  id: string;
  from_label: string;
  to_label: string;
  enabled: boolean;
  quality?: string | null;
  matched_count?: number;
  history?: RouteHealthEntry[];
}

export interface RoutesOverview {
  days: number;
  routes: RouteOverviewItem[];
}

const QUALITY_COLORS: Record<string, string> = {
  clear: "oklch(0.72 0.17 145)",
  marginal: "oklch(0.75 0.18 85)",
  failing: "oklch(0.62 0.24 25)",
  no_coverage: "oklch(0.65 0.15 250)",
  disabled: "oklch(0.55 0 0)",
};

function qualityColor(quality: string | null): string {
  return QUALITY_COLORS[quality ?? ""] ?? QUALITY_COLORS.no_coverage;
}

function periodOf({ date, end }: RouteHealthEntry): string {
  return end && end !== date ? `${date} \u2013 ${end}` : date;
}

function RoutesHealth({ routes }: { routes: RouteOverviewItem[] }) {
  const { t } = useTranslation();
  if (!routes || routes.length === 0) {
    return <p className="text-sm opacity-70">{t("dashboard.routes_empty")}</p>;
  }

  const labelFor = (quality: string | null) =>
    t("routes.quality_" + (quality || "unknown"));
  const sorted = routes
    .slice()
    .sort((a, b) => (b.matched_count || 0) - (a.matched_count || 0));
  const visible = sorted.slice(0, 6);
  const hidden = sorted.length - visible.length;

  return (
    <div className="divide-y divide-hairline">
      {visible.map((route, i) => {
        const history = route.history || [];
        const averageTier = history.some((entry) => entry.quality)
          ? averageRouteTier(history)
          : null;
        const current =
          averageTier ||
          (route.enabled ? route.quality || "no_coverage" : "disabled");
        return (
          <div
            key={`${route.from_label}->${route.to_label}-${i}`}
            className="flex items-center gap-3 py-2.5"
          >
            <span
              className="flex-1 min-w-0 truncate"
              title={`${route.from_label} \u2192 ${route.to_label}`}
            >
              <RouteRef id={route.id}>
                {route.from_label} <span className="opacity-50">→</span>{" "}
                {route.to_label}
              </RouteRef>
            </span>
            <div
              className={`flex justify-end w-1/2 sm:w-3/5 shrink-0 ${history.length > 10 ? "gap-px sm:gap-0.5" : "gap-1"}`}
            >
              {history.map((entry) => (
                <div
                  key={entry.date}
                  className="route-health-cell flex-1 min-w-0 max-w-7"
                  style={{
                    background: entry.quality
                      ? qualityColor(entry.quality)
                      : "var(--color-base-300)",
                  }}
                  title={`${periodOf(entry)} \u2014 ${entry.quality ? `${labelFor(entry.quality)} (${entry.matched_count})` : t("dashboard.not_recorded")}`}
                ></div>
              ))}
            </div>
            <span
              className="w-2 h-2 rounded-full flex-shrink-0"
              style={{ background: qualityColor(current) }}
              title={labelFor(current)}
            ></span>
          </div>
        );
      })}
      {hidden > 0 && (
        <p className="text-xs opacity-60 pt-1">
          <Link to="/routes" className="link link-hover">
            {t("dashboard.routes_more", { count: hidden })}
          </Link>
        </p>
      )}
    </div>
  );
}

/** Health of the community routes, as strips and as a chart. */
export function RouteCards({
  range,
  query,
  className = "",
}: {
  range: StatsRange;
  query: { data?: RoutesOverview; error: Error | null; isPlaceholderData?: boolean };
  className?: string;
}) {
  const { t } = useTranslation();
  const periodText = usePeriodText();
  const routes = query.data?.routes ?? [];
  // The first day with history for any route.
  const start = routes[0]?.history?.[0]?.date ?? null;
  const subtitle = periodText(range, {
    start,
    end: null,
    recorded_since: start,
    shortened: false,
  });
  return (
    <div className={`flex flex-col gap-4 min-w-0 ${className}`}>
      <StatsCard
        colorVar="--color-routes"
        title={t("dashboard.route_health")}
        subtitle={subtitle}
      >
        <CardBody query={query}>{() => <RoutesHealth routes={routes} />}</CardBody>
      </StatsCard>
      <StatsCard
        colorVar="--color-routes"
        title={t("dashboard.routes_trend")}
        subtitle={subtitle}
        className="flex-1"
      >
        <CardBody query={query} className="h-40">
          {() => (
            <RoutesTrendChart
              routes={routes}
              className="relative h-40 lg:h-auto lg:min-h-40 lg:flex-1"
            />
          )}
        </CardBody>
      </StatsCard>
    </div>
  );
}
