import { type ComponentType, type CSSProperties, type SVGProps } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";

import { ErrorAlert, Loading } from "@/components/Alerts";
import { ActivityChart } from "@/components/charts/Charts";
import { MeshBackdrop } from "@/components/MeshBackdrop";
import { StatCard } from "@/components/StatCard";
import {
  IconAdvertisements,
  IconAntenna,
  IconBandwidth,
  IconChannel,
  IconChart,
  IconCodingRate,
  IconDashboard,
  IconFrequency,
  IconInfo,
  IconMap,
  IconMembers,
  IconMessages,
  IconNodes,
  IconPage,
  IconPackets,
  IconPath,
  IconRepeater,
  IconSettings,
  IconSpreadingFactor,
  IconTxPower,
  IconUsers,
} from "@/components/icons";
import { useAppConfig, useFeatures } from "@/context/AppConfigContext";
import { useAutoRefresh } from "@/hooks/useAutoRefresh";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useThemeColors } from "@/hooks/useThemeColors";
import type { RadioConfigDisplay } from "@/types/config";
import { apiGet } from "@/utils/api";
import { qk } from "@/utils/queryKeys";
import { getPageColor } from "@/utils/format";

interface DashboardStats {
  total_nodes: number;
  advertisements_7d: number;
  messages_7d: number;
  packets_7d: number;
  packets_window_days: number;
  total_operators: number;
  total_members: number;
}

interface ActivitySeries {
  data: { date: string; count: number }[];
}

type IconComponent = ComponentType<SVGProps<SVGSVGElement>>;

interface NavTileItem {
  feature: string;
  href: string;
  icon: IconComponent;
  label: string;
  colorVar: string;
}

/** Sections shown as large tiles; disabled ones are backfilled in nav order. */
const PRIMARY_SECTIONS = ["dashboard", "nodes", "messages", "map"];

function splitNavItems(items: NavTileItem[]): {
  primary: NavTileItem[];
  secondary: NavTileItem[];
} {
  const preferred = items.filter((i) => PRIMARY_SECTIONS.includes(i.feature));
  const rest = items.filter((i) => !PRIMARY_SECTIONS.includes(i.feature));
  const missing = PRIMARY_SECTIONS.length - preferred.length;
  return {
    primary: [...preferred, ...rest.slice(0, missing)],
    secondary: rest.slice(missing),
  };
}

function PrimaryTile({
  item: { href, icon: Icon, label, colorVar },
  className = "",
}: {
  item: NavTileItem;
  className?: string;
}) {
  return (
    <Link
      to={href}
      data-testid="hero-card"
      data-hero-href={href}
      data-hero-size="large"
      className={`nav-tile rounded-box flex min-h-28 sm:min-h-36 p-4 sm:p-5 ${className}`}
      style={{ "--panel-color": `var(${colorVar})` } as CSSProperties}
    >
      <span className="relative z-10 text-lg sm:text-xl font-semibold tracking-tight">
        {label}
      </span>
      <Icon className="nav-tile-icon" />
    </Link>
  );
}

function SecondaryTile({
  item: { href, icon: Icon, label, colorVar },
}: {
  item: NavTileItem;
}) {
  return (
    <Link
      to={href}
      data-testid="hero-card"
      data-hero-href={href}
      className="surface surface-interactive flex flex-1 basis-36 items-center gap-3 p-3"
      style={{ "--panel-color": `var(${colorVar})` } as CSSProperties}
    >
      <span className="icon-chip w-9 h-9 p-2">
        <Icon className="w-full h-full" />
      </span>
      <span className="font-medium">{label}</span>
    </Link>
  );
}

function RadioSpec({ rc }: { rc?: RadioConfigDisplay }) {
  const { t } = useTranslation();
  if (!rc) return null;

  const rows = [
    { icon: IconSettings, label: t("links.profile"), value: rc.profile },
    { icon: IconFrequency, label: t("home.frequency"), value: rc.frequency },
    { icon: IconBandwidth, label: t("home.bandwidth"), value: rc.bandwidth },
    {
      icon: IconSpreadingFactor,
      label: t("home.spreading_factor"),
      value: rc.spreading_factor,
    },
    {
      icon: IconCodingRate,
      label: t("home.coding_rate"),
      value: rc.coding_rate,
    },
    { icon: IconTxPower, label: t("home.tx_power"), value: rc.tx_power },
  ].filter((row) => row.value);

  if (rows.length === 0) return null;

  return (
    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-10">
      {rows.map(({ icon: Icon, label, value }) => (
        <div
          key={label}
          className="flex items-center gap-3 py-3 border-t border-hairline"
        >
          <Icon className="radio-tile-icon w-5 h-5 shrink-0" />
          <dt className="text-sm opacity-70">{label}</dt>
          <dd className="ml-auto text-right font-semibold tabular-nums">
            {String(value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function HomePage() {
  const { t } = useTranslation();
  const config = useAppConfig();
  const features = useFeatures();
  usePageTitle();
  useThemeColors();

  const networkName = config.network_name || "MeshCore Network";
  const logoUrl = config.logo_url || "/static/img/logo.svg";
  const logoInvertLight = config.logo_invert_light !== false;
  const customPages = config.custom_pages || [];

  const showAdvertSeries = features.advertisements !== false;
  const showMessageSeries = features.messages !== false;
  const showActivityChart = showAdvertSeries || showMessageSeries;
  const showMembersPanel = features.members !== false;
  const showRadioPanel = features.radio_config !== false;

  const { refetchInterval } = useAutoRefresh();

  const statsQuery = useQuery({
    queryKey: qk.dashboard.stats(),
    queryFn: ({ signal }) =>
      apiGet<DashboardStats>("/api/v1/dashboard/stats", {}, { signal }),
    refetchInterval,
  });
  const advertQuery = useQuery({
    queryKey: qk.dashboard.series("activity", { days: 7 }),
    queryFn: ({ signal }) =>
      apiGet<ActivitySeries>(
        "/api/v1/dashboard/activity",
        { days: 7 },
        { signal },
      ),
    refetchInterval,
  });
  const messageQuery = useQuery({
    queryKey: qk.dashboard.series("message-activity", { days: 7 }),
    queryFn: ({ signal }) =>
      apiGet<ActivitySeries>(
        "/api/v1/dashboard/message-activity",
        { days: 7 },
        { signal },
      ),
    refetchInterval,
  });

  const stats = statsQuery.data ?? null;
  const advertActivity = advertQuery.data ?? null;
  const messageActivity = messageQuery.data ?? null;
  const loading =
    statsQuery.isLoading || advertQuery.isLoading || messageQuery.isLoading;
  const firstError =
    statsQuery.error ?? advertQuery.error ?? messageQuery.error;
  const error =
    !stats && firstError
      ? firstError.message || t("common.failed_to_load_page")
      : null;

  if (loading) return <Loading />;
  if (error) return <ErrorAlert message={error} />;
  if (!stats) return null;

  const navItems: NavTileItem[] = [
    {
      feature: "dashboard",
      href: "/dashboard",
      icon: IconDashboard,
      label: t("entities.dashboard"),
      colorVar: "--color-dashboard",
    },
    {
      feature: "nodes",
      href: "/nodes",
      icon: IconNodes,
      label: t("entities.nodes"),
      colorVar: "--color-nodes",
    },
    {
      feature: "advertisements",
      href: "/advertisements",
      icon: IconAdvertisements,
      label: t("entities.advertisements"),
      colorVar: "--color-adverts",
    },
    {
      feature: "routes",
      href: "/routes",
      icon: IconPath,
      label: t("entities.routes"),
      colorVar: "--color-routes",
    },
    {
      feature: "topology",
      href: "/repeaters",
      icon: IconRepeater,
      label: t("entities.repeaters"),
      colorVar: "--color-repeaters",
    },
    {
      feature: "channels",
      href: "/channels",
      icon: IconChannel,
      label: t("entities.channels"),
      colorVar: "--color-channels",
    },
    {
      feature: "messages",
      href: "/messages",
      icon: IconMessages,
      label: t("entities.messages"),
      colorVar: "--color-messages",
    },
    {
      feature: "packets",
      href: "/packets",
      icon: IconPackets,
      label: t("entities.packets"),
      colorVar: "--color-packets",
    },
    {
      feature: "map",
      href: "/map",
      icon: IconMap,
      label: t("entities.map"),
      colorVar: "--color-map",
    },
    {
      feature: "members",
      href: "/members",
      icon: IconMembers,
      label: t("entities.members"),
      colorVar: "--color-members",
    },
  ];

  const { primary, secondary } = splitNavItems(
    navItems.filter((item) => features[item.feature] !== false),
  );

  const counters = [
    {
      feature: "nodes",
      icon: IconNodes,
      color: "nodes",
      title: t("entities.nodes"),
      to: "/nodes",
      value: stats.total_nodes,
      description: t("home.all_discovered_nodes"),
    },
    {
      feature: "advertisements",
      icon: IconAdvertisements,
      color: "adverts",
      title: t("entities.advertisements"),
      to: "/advertisements",
      value: stats.advertisements_7d,
      description: t("time.last_7_days"),
    },
    {
      feature: "messages",
      icon: IconMessages,
      color: "messages",
      title: t("entities.messages"),
      to: "/messages",
      value: stats.messages_7d,
      description: t("time.last_7_days"),
    },
    {
      feature: "packets",
      icon: IconPackets,
      color: "packets",
      title: t("entities.packets"),
      to: "/packets",
      value: stats.packets_7d,
      description: t("time.last_n_days", { n: stats.packets_window_days }),
    },
  ].filter((counter) => features[counter.feature] !== false);

  const counterCols =
    ["", "", "", "lg:grid-cols-3", "lg:grid-cols-4"][counters.length] ?? "";
  const showPages = features.pages !== false && customPages.length > 0;

  return (
    <>
      <section className="relative isolate pt-6 pb-10 sm:pt-12 sm:pb-14">
        <MeshBackdrop />
        <div className="relative z-10 lg:max-w-[68%]">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5 sm:gap-8">
            <img
              src={logoUrl}
              alt={networkName}
              className={`theme-logo ${logoInvertLight ? "theme-logo--invert-light" : ""} h-20 w-20 sm:h-32 sm:w-32 shrink-0`}
            />
            <div className="min-w-0">
              <h1 className={`hero-title ${networkName.length > 24 ? "text-[clamp(2rem,4vw,3.25rem)]" : "text-[clamp(2.5rem,6vw,5rem)]"} font-bold leading-[1.02] text-balance [overflow-wrap:anywhere]`}>
                {networkName}
              </h1>
              {config.network_city && config.network_country && (
                <p className="text-lg sm:text-2xl opacity-70 mt-2">
                  {config.network_city}, {config.network_country}
                </p>
              )}
            </div>
          </div>
          <p className="mt-6 sm:mt-8 max-w-[60ch] text-base sm:text-lg leading-relaxed text-pretty">
            {config.network_welcome_text ||
              t("home.welcome_default", { network_name: networkName })}
          </p>
          {showPages && (
            <div className="flex flex-wrap gap-3 mt-6">
              {customPages.slice(0, 3).map((page) => (
                <Link
                  key={page.slug}
                  to={page.url}
                  className="btn bg-base-100 border-hairline font-medium"
                >
                  <IconPage className="h-5 w-5" />
                  {page.title}
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      {counters.length > 0 && (
        <section
          className={`grid ${counters.length > 1 ? "grid-cols-2" : ""} ${counterCols} gap-x-4 gap-y-8 mb-10 sm:mb-14`}
        >
          {counters.map(({ icon: Icon, color, title, value, description, to }) => (
            <StatCard
              key={color}
              variant="strip"
              icon={<Icon className="h-5 w-5" />}
              color={getPageColor(color)}
              title={title}
              value={value}
              description={description}
              to={to}
            />
          ))}
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {primary.length > 0 && (
          <div
            className={`grid grid-cols-2 gap-4 ${showActivityChart ? "lg:col-span-5" : "lg:col-span-12 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none"}`}
          >
            {primary.map((item, i) => (
              <PrimaryTile
                key={item.href}
                item={item}
                className={
                  primary.length % 2 === 1 && i === primary.length - 1
                    ? `col-span-2 ${showActivityChart ? "" : "lg:col-span-1"}`
                    : ""
                }
              />
            ))}
          </div>
        )}
        {secondary.length > 0 && (
          <div className="flex flex-wrap gap-4 lg:order-1 lg:col-span-12">
            {secondary.map((item) => (
              <SecondaryTile key={item.href} item={item} />
            ))}
          </div>
        )}
        {showActivityChart && (
          <div
            className={`card surface min-w-0 ${primary.length > 0 ? "lg:col-span-7" : "lg:col-span-12"}`}
          >
            <div className="card-body">
              <h2 className="card-title">
                <IconChart className="h-5 w-5 opacity-70" />
                {t("home.network_activity")}
              </h2>
              <p className="text-sm opacity-70 grow-0">
                {t("time.activity_per_day_last_7_days")}
              </p>
              <ActivityChart
                advertData={showAdvertSeries ? advertActivity : null}
                messageData={showMessageSeries ? messageActivity : null}
                className="relative h-56 lg:h-auto lg:min-h-52 lg:flex-1"
              />
            </div>
          </div>
        )}
        {showRadioPanel && (
          <div
            className={`card surface lg:order-2 ${showMembersPanel ? "lg:col-span-8" : "lg:col-span-12"}`}
          >
            <div className="card-body">
              <h2 className="card-title mb-2">
                <IconInfo className="h-5 w-5 opacity-70" />
                {t("home.network_info")}
              </h2>
              <RadioSpec rc={config.network_radio_config} />
            </div>
          </div>
        )}
        {showMembersPanel && (
          <div
            className={`card surface lg:order-3 ${showRadioPanel ? "lg:col-span-4" : "lg:col-span-12"}`}
          >
            <div className="card-body">
              <h2 className="card-title mb-2">
                <IconMembers className="h-5 w-5 opacity-70" />
                {t("entities.members")}
              </h2>
              <div className="grid grid-cols-2 gap-4 my-auto">
                <StatCard
                  variant="strip"
                  icon={<IconAntenna className="h-5 w-5" />}
                  color={getPageColor("members")}
                  title={t("members_page.operators")}
                  value={stats.total_operators ?? 0}
                  to="/members"
                />
                <StatCard
                  variant="strip"
                  icon={<IconUsers className="h-5 w-5" />}
                  color={getPageColor("members")}
                  title={t("members_page.members")}
                  value={stats.total_members ?? 0}
                  to="/members"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
