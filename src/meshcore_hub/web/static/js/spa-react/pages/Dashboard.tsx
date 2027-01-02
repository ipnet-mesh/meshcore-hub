import { useMemo, type CSSProperties, type ReactNode } from "react";
import { useQueries } from "@tanstack/react-query";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";

import { ErrorAlert, Loading } from "@/components/Alerts";
import {
  RoutesTrendChart,
  StackedBarChart,
  TrendLineChart,
} from "@/components/charts/Charts";
import { ChannelRef, FeatureLink, PacketRef, RouteRef } from "@/components/EntityLinks";
import { MessageText } from "@/components/MessageText";
import { ObserverList } from "@/components/ObserverBadges";
import { PageHeader } from "@/components/PageHeader";
import { RouteTypeBadge } from "@/components/RouteTypeBadge";
import {
  IconAdvertisements,
  IconChannel,
  IconDashboard,
  IconMessages,
  IconNodes,
  IconPackets,
} from "@/components/icons";
import {
  getChannelLabelsMap,
  resolveChannelLabel,
  useAppConfig,
} from "@/context/AppConfigContext";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useThemeColors } from "@/hooks/useThemeColors";
import { apiGet } from "@/utils/api";
import { qk } from "@/utils/queryKeys";
import {
  averageRouteTier,
  ChartColors,
  type ActivitySeries,
  type BreakdownBucket,
} from "@/utils/charts";
import { formatNumber, useFormatDateTime } from "@/utils/format";
import { packetsUrl } from "@/utils/links";

interface Trend {
  key: string;
  /** The full list behind the number. */
  to: string;
  enabled: boolean;
  colorVar: string;
  icon: ReactNode;
  title: string;
  subtitle: string;
  value: number;
  data: ActivitySeries | null;
  label: string;
  borderColor: string;
  backgroundColor: string;
}

interface DashboardStats {
  total_nodes: number;
  advertisements_7d: number;
  messages_7d: number;
  packets_7d: number;
  packets_window_days: number;
}

interface PacketBreakdown {
  days: number;
  by_event_type: BreakdownBucket[];
  by_path_width: BreakdownBucket[];
}

interface RouteHealthEntry {
  date: string;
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

interface RoutesOverview {
  days: number;
  routes: RouteOverviewItem[];
}

interface ObserverInfo {
  public_key: string;
  name?: string;
  tag_name?: string;
}

interface RecentAdvertisement {
  public_key: string;
  name?: string | null;
  tag_name?: string | null;
  route_type?: string | null;
  received_at: string;
  observed_by?: string | null;
  packet_hash?: string | null;
  observers?: ObserverInfo[];
}

interface ChannelMessage {
  received_at: string;
  text?: string | null;
  packet_hash?: string | null;
}

interface RecentActivity {
  recent_advertisements: RecentAdvertisement[];
  channel_messages: Record<string, ChannelMessage[]>;
}

interface ChannelsResponse {
  items?: { channel_hash: string; name: string }[];
}

interface DashboardData {
  stats: DashboardStats;
  recentActivity: RecentActivity;
  advertActivity: ActivitySeries | null;
  messageActivity: ActivitySeries | null;
  nodeCount: ActivitySeries | null;
  packetActivity: ActivitySeries | null;
  packetBreakdown: PacketBreakdown;
  routesOverview: RoutesOverview | null;
  channelsData: ChannelsResponse;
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

function panelStyle(colorVar: string): CSSProperties {
  return { "--panel-color": `var(${colorVar})` } as CSSProperties;
}

function ChartCard({
  colorVar,
  icon,
  title,
  subtitle,
  value,
  className = "",
  children,
}: {
  colorVar: string;
  icon?: ReactNode;
  title: string;
  subtitle: string;
  value?: number;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={`card surface min-w-0 ${className}`}
      style={panelStyle(colorVar)}
    >
      <div className="card-body">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="card-title text-base">
              {icon && (
                <span className="text-[var(--panel-color)]">{icon}</span>
              )}
              {title}
            </h2>
            <p className="text-xs opacity-70">{subtitle}</p>
          </div>
          {value !== undefined && (
            <div
              className="text-3xl font-semibold tabular-nums leading-none"
              style={{ color: `var(${colorVar})` }}
            >
              {formatNumber(value)}
            </div>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

/** Number and label beside a small axis-free trend line. */
function CompactTrendCard({ trend }: { trend: Trend }) {
  return (
    <div
      className="card surface min-w-0 flex-1"
      data-testid="dashboard-compact"
      style={panelStyle(trend.colorVar)}
    >
      <div className="card-body p-5 flex-row items-center gap-4">
        <div className="shrink-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <span className="text-[var(--panel-color)]">{trend.icon}</span>
            <Link to={trend.to} className="link link-hover">
              {trend.title}
            </Link>
          </h2>
          <div className="text-3xl font-semibold tabular-nums leading-none text-[var(--panel-color)] my-2">
            {formatNumber(trend.value)}
          </div>
          <p className="text-xs opacity-70">{trend.subtitle}</p>
        </div>
        <div className="flex-1 min-w-0">
          <TrendLineChart
            data={trend.data}
            label={trend.label}
            borderColor={trend.borderColor}
            backgroundColor={trend.backgroundColor}
            compact
            className="h-20"
          />
        </div>
      </div>
    </div>
  );
}

function BreakdownLegend({
  buckets,
  colors,
  linkFor,
}: {
  buckets: BreakdownBucket[] | null | undefined;
  colors: string[];
  /** Packets in a bucket, or null for a collective one. */
  linkFor: (label: string) => string | null;
}) {
  const total = buckets?.reduce((sum, b) => sum + b.count, 0) ?? 0;
  if (!buckets || total === 0) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {buckets.map((b, i) => (
        <li key={b.label} className="flex items-center gap-1.5">
          <span
            className="w-2.5 h-2.5 rounded-sm"
            style={{ background: colors[i % colors.length] }}
          ></span>
          <FeatureLink feature="packets" to={linkFor(b.label)}>
            {b.label}
          </FeatureLink>
          <span className="opacity-70 tabular-nums">
            {((b.count / total) * 100).toFixed(1)}%
          </span>
        </li>
      ))}
    </ul>
  );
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
        const averageTier =
          history.length > 0 ? averageRouteTier(history) : null;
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
            <div className="flex gap-1 flex-shrink-0">
              {history.map((entry) => (
                <div
                  key={entry.date}
                  className="route-health-cell"
                  style={{ background: qualityColor(entry.quality) }}
                  title={`${entry.date} \u2014 ${labelFor(entry.quality)} (${entry.matched_count})`}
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

export function DashboardPage() {
  const { t } = useTranslation();
  const config = useAppConfig();
  const { formatDateTime } = useFormatDateTime();
  usePageTitle("entities.dashboard");
  useThemeColors();

  const features = config.features ?? {};
  const showNodes = features.nodes !== false;
  const showAdverts = features.advertisements !== false;
  const showMessages = features.messages !== false;
  const showPackets = features.packets !== false;
  const showRoutes = features.routes !== false;

  const queries = useQueries({
    queries: [
      {
        queryKey: qk.dashboard.stats(),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          apiGet<DashboardStats>("/api/v1/dashboard/stats", {}, { signal }),
      },
      {
        queryKey: qk.dashboard.recent({}),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          apiGet<RecentActivity>(
            "/api/v1/dashboard/recent-activity",
            {},
            { signal },
          ),
      },
      {
        queryKey: qk.dashboard.series("activity", { days: 7 }),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          apiGet<ActivitySeries>(
            "/api/v1/dashboard/activity",
            { days: 7 },
            { signal },
          ),
      },
      {
        queryKey: qk.dashboard.series("message-activity", { days: 7 }),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          apiGet<ActivitySeries>(
            "/api/v1/dashboard/message-activity",
            { days: 7 },
            { signal },
          ),
      },
      {
        queryKey: qk.dashboard.series("node-count", { days: 7 }),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          apiGet<ActivitySeries>(
            "/api/v1/dashboard/node-count",
            { days: 7 },
            { signal },
          ),
      },
      {
        queryKey: qk.dashboard.series("packet-activity", { days: 7 }),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          apiGet<ActivitySeries>(
            "/api/v1/dashboard/packet-activity",
            { days: 7 },
            { signal },
          ),
      },
      {
        queryKey: qk.dashboard.series("packet-breakdown", { days: 7 }),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          apiGet<PacketBreakdown>(
            "/api/v1/dashboard/packet-breakdown",
            { days: 7 },
            { signal },
          ),
      },
      {
        queryKey: qk.dashboard.routesOverview(),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          apiGet<RoutesOverview>(
            "/api/v1/dashboard/routes-overview",
            { days: 7 },
            { signal },
          ),
        enabled: showRoutes,
      },
      {
        queryKey: qk.channels.list({}),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          apiGet<ChannelsResponse>("/api/v1/channels", {}, { signal }),
      },
    ],
  });

  const [
    statsQ,
    recentQ,
    advertQ,
    messageQ,
    nodeCountQ,
    packetActivityQ,
    packetBreakdownQ,
    routesOverviewQ,
    channelsQ,
  ] = queries;

  const loading = queries.some((q) => q.isLoading);
  const firstError = queries.find((q) => q.error)?.error ?? null;
  const error = firstError
    ? firstError instanceof Error && firstError.message
      ? firstError.message
      : t("common.failed_to_load_page")
    : null;

  const data: DashboardData | null =
    !loading && !error
      ? {
          stats: statsQ.data as DashboardStats,
          recentActivity: recentQ.data as RecentActivity,
          advertActivity: (advertQ.data as ActivitySeries | undefined) ?? null,
          messageActivity:
            (messageQ.data as ActivitySeries | undefined) ?? null,
          nodeCount: (nodeCountQ.data as ActivitySeries | undefined) ?? null,
          packetActivity:
            (packetActivityQ.data as ActivitySeries | undefined) ?? null,
          packetBreakdown: packetBreakdownQ.data as PacketBreakdown,
          routesOverview:
            (routesOverviewQ.data as RoutesOverview | undefined) ?? null,
          channelsData: channelsQ.data as ChannelsResponse,
        }
      : null;

  const channelLabels = useMemo(() => {
    if (!data) return new Map<number, string>();
    return new Map<number, string>([
      ...getChannelLabelsMap(config),
      ...(data.channelsData.items || [])
        .map((ch) => [parseInt(ch.channel_hash, 16), ch.name] as [number, string])
        .filter(([idx]) => Number.isInteger(idx)),
    ]);
  }, [config, data]);

  if (loading) return <Loading />;
  if (error) return <ErrorAlert message={error} />;
  if (!data) return null;

  const { stats, recentActivity, packetBreakdown, routesOverview } = data;

  const formatTimeOnly = (iso: string | null) =>
    formatDateTime(iso, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  const formatTimeShort = (iso: string | null) =>
    formatDateTime(iso, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  const labelForChannel = (channel: string): string => {
    const idx = parseInt(String(channel), 10);
    if (Number.isInteger(idx)) {
      return resolveChannelLabel(idx, channelLabels) || `Ch ${idx}`;
    }
    return String(channel);
  };

  const eventTypeTotal =
    packetBreakdown?.by_event_type?.reduce((sum, b) => sum + b.count, 0) ?? 0;
  const pathWidthTotal =
    packetBreakdown?.by_path_width?.reduce((sum, b) => sum + b.count, 0) ?? 0;
  const hasRoutes = !!(
    routesOverview &&
    routesOverview.routes &&
    routesOverview.routes.length
  );
  const showRouteCards = showRoutes && hasRoutes;

  const ads = recentActivity.recent_advertisements ?? [];
  const channelEntries = Object.entries(recentActivity.channel_messages ?? {});

  // In order of preference for the lead chart
  const trends: Trend[] = [
    {
      key: "packets",
      to: "/packets",
      enabled: showPackets,
      colorVar: "--color-packets",
      icon: <IconPackets className="h-5 w-5" />,
      title: t("entities.packets"),
      subtitle: t("time.per_day_last_n_days", {
        n: data.packetActivity?.days ?? 7,
      }),
      value: stats.packets_7d,
      data: data.packetActivity,
      label: t("entities.packets"),
      borderColor: ChartColors.packets,
      backgroundColor: ChartColors.packetsFill,
    },
    {
      key: "messages",
      to: "/messages",
      enabled: showMessages,
      colorVar: "--color-messages",
      icon: <IconMessages className="h-5 w-5" />,
      title: t("entities.messages"),
      subtitle: t("time.per_day_last_7_days"),
      value: stats.messages_7d,
      data: data.messageActivity,
      label: t("entities.messages"),
      borderColor: ChartColors.messages,
      backgroundColor: ChartColors.messagesFill,
    },
    {
      key: "adverts",
      to: "/advertisements",
      enabled: showAdverts,
      colorVar: "--color-adverts",
      icon: <IconAdvertisements className="h-5 w-5" />,
      title: t("entities.advertisements"),
      subtitle: t("time.per_day_last_7_days"),
      value: stats.advertisements_7d,
      data: data.advertActivity,
      label: t("entities.advertisements"),
      borderColor: ChartColors.adverts,
      backgroundColor: ChartColors.advertsFill,
    },
    {
      key: "nodes",
      to: "/nodes",
      enabled: showNodes,
      colorVar: "--color-nodes",
      icon: <IconNodes className="h-5 w-5" />,
      title: t("entities.nodes"),
      subtitle: t("time.over_time_last_7_days"),
      value: stats.total_nodes,
      data: data.nodeCount,
      label: t("common.total_entity", { entity: t("entities.nodes") }),
      borderColor: ChartColors.nodes,
      backgroundColor: ChartColors.nodesFill,
    },
  ];
  const [lead, ...others] = trends.filter((trend) => trend.enabled);
  // Remaining cards read nodes, adverts, messages from top to bottom
  const compact = others.reverse();

  const breakdowns = [
    {
      key: "event-types",
      title: t("entities.packet_event_types"),
      total: eventTypeTotal,
      buckets: packetBreakdown?.by_event_type,
      colors: ChartColors.breakdown,
      linkFor: (label: string) =>
        ["other", "unknown"].includes(label)
          ? null
          : packetsUrl({ event_type: label }),
    },
    {
      key: "path-width",
      title: t("entities.path_hash_width"),
      total: pathWidthTotal,
      buckets: packetBreakdown?.by_path_width,
      colors: ChartColors.breakdown.slice(0, 3),
      // Labels are "1b", "2b" and "3b"
      linkFor: (label: string) =>
        packetsUrl({ path_hash_bytes: parseInt(label, 10) }),
    },
  ];

  const showMessagesCard = showMessages && channelEntries.length > 0;

  return (
    <>
      <PageHeader title={t("entities.dashboard")} icon={IconDashboard} />

      {lead && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 mb-4">
          <div
            className={`card surface min-w-0 ${compact.length > 0 ? "lg:col-span-8" : "lg:col-span-12"}`}
            data-testid="dashboard-lead"
            data-lead={lead.key}
            style={panelStyle(lead.colorVar)}
          >
            <div className="card-body">
              <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 mb-2">
                <div>
                  <h2 className="card-title text-xl">
                    <span className="text-[var(--panel-color)]">
                      {lead.icon}
                    </span>
                    <Link to={lead.to} className="link link-hover">
                      {lead.title}
                    </Link>
                  </h2>
                  <p className="text-sm opacity-70">{lead.subtitle}</p>
                </div>
                <div className="text-5xl sm:text-6xl font-semibold tracking-tight tabular-nums leading-none text-[var(--panel-color)]">
                  {formatNumber(lead.value)}
                </div>
              </div>
              <TrendLineChart
                data={lead.data}
                label={lead.label}
                borderColor={lead.borderColor}
                backgroundColor={lead.backgroundColor}
                className="relative h-60 lg:h-auto lg:min-h-72 lg:flex-1"
              />
            </div>
          </div>
          {compact.length > 0 && (
            <div className="flex flex-col gap-4 min-w-0 lg:col-span-4">
              {compact.map((trend) => (
                <CompactTrendCard key={trend.key} trend={trend} />
              ))}
            </div>
          )}
        </div>
      )}

      {(showPackets || showRouteCards) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 mb-4">
          {showRouteCards && (
            <div
              className={`flex flex-col gap-4 min-w-0 ${showPackets ? "lg:col-span-7" : "lg:col-span-12"}`}
            >
              <ChartCard
                colorVar="--color-routes"
                title={t("dashboard.route_health")}
                subtitle={t("time.last_7_days")}
              >
                <RoutesHealth routes={routesOverview!.routes} />
              </ChartCard>
              <ChartCard
                colorVar="--color-routes"
                title={t("dashboard.routes_trend")}
                subtitle={t("time.routes_over_last_n_days", {
                  n: routesOverview!.days,
                })}
                className="flex-1"
              >
                <RoutesTrendChart
                  routes={routesOverview!.routes}
                  className="relative h-40 lg:h-auto lg:min-h-40 lg:flex-1"
                />
              </ChartCard>
            </div>
          )}
          {showPackets && (
            <div
              className={`grid gap-4 min-w-0 ${showRouteCards ? "lg:col-span-5" : "sm:grid-cols-2 lg:col-span-12"}`}
            >
              {breakdowns.map(({ key, title, total, buckets, colors, linkFor }) => (
                <ChartCard
                  key={key}
                  colorVar="--color-packets"
                  icon={<IconPackets className="h-5 w-5" />}
                  title={title}
                  subtitle={t("time.last_n_days", {
                    n: packetBreakdown?.days ?? 7,
                  })}
                  value={total}
                >
                  <StackedBarChart
                    buckets={buckets ?? null}
                    colors={colors}
                    className="h-20"
                  />
                  <BreakdownLegend
                    buckets={buckets}
                    colors={colors}
                    linkFor={linkFor}
                  />
                </ChartCard>
              ))}
            </div>
          )}
        </div>
      )}

      {(showAdverts || showMessagesCard) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {showAdverts && (
            <div
              className={`card surface min-w-0 ${showMessagesCard ? "lg:col-span-7" : "lg:col-span-12"}`}
              style={panelStyle("--color-adverts")}
            >
              <div className="card-body">
                <h2 className="card-title text-base">
                  <IconAdvertisements className="h-5 w-5 text-[var(--panel-color)]" />
                  {t("common.recent_entity", {
                    entity: t("entities.advertisements"),
                  })}
                </h2>
                {ads.length === 0 ? (
                  <p className="text-sm opacity-70">
                    {t("common.no_entity_yet", {
                      entity: t("entities.advertisements").toLowerCase(),
                    })}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="table table-sm w-full">
                      <thead>
                        <tr>
                          <th>{t("entities.node")}</th>
                          <th className="hidden md:table-cell">
                            {t("common.type")}
                          </th>
                          <th className="text-right">{t("common.received")}</th>
                          <th>{t("common.observers")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ads.map((ad, i) => {
                          const friendlyName = ad.tag_name || ad.name;
                          const displayName =
                            friendlyName || ad.public_key.slice(0, 12) + "...";
                          return (
                            <tr key={`${ad.public_key}-${ad.received_at}-${i}`}>
                              <td>
                                <Link
                                  to={`/nodes/${ad.public_key}`}
                                  className="link link-hover"
                                >
                                  <div className="font-medium max-w-[10rem] truncate">
                                    {displayName}
                                  </div>
                                </Link>
                                {friendlyName && (
                                  <div className="text-xs opacity-70 font-mono max-w-[10rem] truncate">
                                    {ad.public_key.slice(0, 12)}...
                                  </div>
                                )}
                              </td>
                              <td className="hidden md:table-cell">
                                <RouteTypeBadge routeType={ad.route_type ?? null} />
                              </td>
                              <td className="text-right text-sm opacity-70">
                                <PacketRef hash={ad.packet_hash}>
                                  {formatTimeOnly(ad.received_at)}
                                </PacketRef>
                              </td>
                              <td>
                                {ad.observers && ad.observers.length >= 1 ? (
                                  <ObserverList observers={ad.observers} />
                                ) : ad.observed_by ? (
                                  <span className="opacity-50">{"\u{1F4E1}"}</span>
                                ) : (
                                  <span className="opacity-50">-</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {showMessagesCard && (
            <div
              className={`card surface min-w-0 ${showAdverts ? "lg:col-span-5" : "lg:col-span-12"}`}
              style={panelStyle("--color-messages")}
            >
              <div className="card-body">
                <h2 className="card-title text-base">
                  <IconChannel className="h-5 w-5 text-[var(--panel-color)]" />
                  {t("dashboard.recent_channel_messages")}
                </h2>
                <div className="space-y-4">
                  {channelEntries.map(([channel, messages]) => (
                    <div key={channel}>
                      <h3 className="font-semibold text-sm mb-2 flex items-center gap-2">
                        <span className="badge badge-info badge-sm">
                          <ChannelRef idx={Number(channel)}>
                            {labelForChannel(channel)}
                          </ChannelRef>
                        </span>
                      </h3>
                      <div className="space-y-1 pl-3 border-l border-hairline">
                        {messages.map((msg, i) => (
                          <div
                            key={`${channel}-${msg.received_at}-${i}`}
                            className="text-sm"
                          >
                            <span className="text-xs opacity-70 tabular-nums">
                              <PacketRef hash={msg.packet_hash}>
                                {formatTimeShort(msg.received_at)}
                              </PacketRef>
                            </span>{" "}
                            <span
                              className="break-words"
                              style={{ whiteSpace: "pre-wrap" }}
                            >
                              <MessageText text={msg.text || ""} isChannel />
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
