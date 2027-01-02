import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { ChannelRef, PacketRef } from "@/components/EntityLinks";
import { IconAdvertisements, IconChannel } from "@/components/icons";
import { MessageText } from "@/components/MessageText";
import { ObserverList } from "@/components/ObserverBadges";
import { RouteTypeBadge } from "@/components/RouteTypeBadge";
import { resolveChannelLabel, useAppConfig } from "@/context/AppConfigContext";
import { useChannelLabels, useDashboardStats } from "@/hooks/useDashboardStats";
import { useFormatDateTime } from "@/utils/format";

import { CardBody, StatsCard } from "./StatsCard";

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

function RecentAdverts({ ads }: { ads: RecentAdvertisement[] }) {
  const { t } = useTranslation();
  const { formatDateTime } = useFormatDateTime();
  const formatTimeOnly = (iso: string | null) =>
    formatDateTime(iso, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  if (ads.length === 0) {
    return (
      <p className="text-sm opacity-70">
        {t("common.no_entity_yet", {
          entity: t("entities.advertisements").toLowerCase(),
        })}
      </p>
    );
  }
  return (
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
  );
}

function RecentMessages({ channels }: { channels: [string, ChannelMessage[]][] }) {
  const { formatDateTime } = useFormatDateTime();
  const channelLabels = useChannelLabels();
  const formatTimeShort = (iso: string | null) =>
    formatDateTime(iso, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  const labelForChannel = (channel: string): string => {
    const idx = parseInt(channel, 10);
    if (Number.isInteger(idx)) {
      return resolveChannelLabel(idx, channelLabels) || `Ch ${idx}`;
    }
    return channel;
  };
  return (
    <div className="space-y-4">
      {channels.map(([channel, messages]) => (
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
  );
}

/** The latest adverts and channel messages, whatever range is chosen. */
export function RecentCards() {
  const { t } = useTranslation();
  const { features } = useAppConfig();
  const showAdverts = features?.advertisements !== false;
  const query = useDashboardStats<RecentActivity>(
    "recent-activity",
    {},
    showAdverts || features?.messages !== false,
  );
  const channels = Object.entries(query.data?.channel_messages ?? {});
  const showMessages =
    features?.messages !== false && (!query.data || channels.length > 0);
  if (!showAdverts && !showMessages) return null;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {showAdverts && (
        <StatsCard
          colorVar="--color-adverts"
          icon={<IconAdvertisements className="h-5 w-5" />}
          title={t("common.recent_entity", { entity: t("entities.advertisements") })}
          className={showMessages ? "lg:col-span-7" : "lg:col-span-12"}
        >
          <CardBody query={query} className="h-72">
            {() => <RecentAdverts ads={query.data?.recent_advertisements ?? []} />}
          </CardBody>
        </StatsCard>
      )}
      {showMessages && (
        <StatsCard
          colorVar="--color-messages"
          icon={<IconChannel className="h-5 w-5" />}
          title={t("dashboard.recent_channel_messages")}
          className={showAdverts ? "lg:col-span-5" : "lg:col-span-12"}
        >
          <CardBody query={query} className="h-72">
            {() => <RecentMessages channels={channels} />}
          </CardBody>
        </StatsCard>
      )}
    </div>
  );
}
