import { useTranslation } from "react-i18next";

import { StackedBarChart } from "@/components/charts/Charts";
import { FeatureLink } from "@/components/EntityLinks";
import { IconChannel, IconPackets } from "@/components/icons";
import { resolveChannelLabel, useAppConfig } from "@/context/AppConfigContext";
import {
  useChannelLabels,
  useDashboardStats,
  usePeriodText,
} from "@/hooks/useDashboardStats";
import { ChartColors } from "@/utils/charts";
import { channelUrl, packetsUrl } from "@/utils/links";
import type { Breakdown, StatsRange } from "@/utils/stats";

import { CardBody, StatsCard } from "./StatsCard";

type Kind = "event-type" | "path-width" | "channel";

const TITLES: Record<Kind, string> = {
  "event-type": "entities.packet_event_types",
  "path-width": "entities.path_hash_width",
  channel: "dashboard.messages_by_channel",
};

/** What packets or messages were made up of. */
export function BreakdownCard({
  kind,
  range,
  className,
}: {
  kind: Kind;
  range: StatsRange;
  className?: string;
}) {
  const { t } = useTranslation();
  const { features } = useAppConfig();
  const periodText = usePeriodText();
  const channelLabels = useChannelLabels();
  const query = useDashboardStats<Breakdown>(`breakdown/${kind}`, { range });

  const isChannel = kind === "channel";
  const Icon = isChannel ? IconChannel : IconPackets;
  const describe = (label: string): { text: string; to: string | null } => {
    if (label === "other") return { text: t("dashboard.other"), to: null };
    if (isChannel) {
      const idx = Number(label);
      return {
        text: resolveChannelLabel(idx, channelLabels) || `Ch ${idx}`,
        to: channelUrl(idx, features),
      };
    }
    if (kind === "path-width") {
      // Labels are "1b", "2b" and "3b"
      return { text: label, to: packetsUrl({ path_hash_bytes: parseInt(label, 10) }) };
    }
    return {
      text: label,
      to: label === "unknown" ? null : packetsUrl({ event_type: label }),
    };
  };

  const buckets = (query.data?.data ?? []).map(({ label, count }) => ({
    key: label,
    count,
    ...describe(label),
  }));
  const total = buckets.reduce((sum, bucket) => sum + bucket.count, 0);
  const colors = ChartColors.breakdown;

  return (
    <StatsCard
      colorVar={isChannel ? "--color-messages" : "--color-packets"}
      icon={<Icon className="h-5 w-5" />}
      title={t(TITLES[kind])}
      subtitle={periodText(range, query.data)}
      value={query.data && total}
      className={className}
    >
      <CardBody query={query} empty={total === 0} className="h-28">
        {() => (
          <>
            <StackedBarChart
              buckets={buckets.map(({ text, count }) => ({ label: text, count }))}
              colors={colors}
              className="h-20"
            />
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {buckets.map(({ key, text, to, count }, i) => (
                <li key={key} className="flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-sm"
                    style={{ background: colors[i % colors.length] }}
                  ></span>
                  <FeatureLink feature={isChannel ? "messages" : "packets"} to={to}>
                    {text}
                  </FeatureLink>
                  <span className="opacity-70 tabular-nums">
                    {((count / total) * 100).toFixed(1)}%
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardBody>
    </StatsCard>
  );
}
