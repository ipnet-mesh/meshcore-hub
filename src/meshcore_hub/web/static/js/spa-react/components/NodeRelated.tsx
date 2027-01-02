import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { PacketRef, RouteRef } from "@/components/EntityLinks";
import { QualityBadge } from "@/components/routes/RouteCard";
import type { RouteListResponse } from "@/components/routes/types";
import { useFeatures } from "@/context/AppConfigContext";
import { apiGet } from "@/utils/api";
import { useFormatDateTime } from "@/utils/format";
import { advertsUrl, mapUrl, messagesUrl, packetsUrl } from "@/utils/links";
import { qk } from "@/utils/queryKeys";

const RECENT_MESSAGES = 10;

/** Everything else the site knows about a node, as filtered lists. */
export function NodeLinks({
  publicKey,
  isObserver,
  onMap,
}: {
  publicKey: string;
  isObserver: boolean;
  onMap: boolean;
}) {
  const { t } = useTranslation();
  const features = useFeatures();
  const links = [
    {
      feature: "advertisements",
      to: advertsUrl({ public_key: publicKey }),
      label: t("entities.advertisements"),
    },
    {
      feature: "messages",
      to: messagesUrl({ pubkey_prefix: publicKey }),
      label: t("entities.messages"),
    },
    {
      feature: "packets",
      to: packetsUrl({ source: publicKey }),
      label: t("nodes.packets_sent"),
    },
    isObserver && {
      feature: "packets",
      to: packetsUrl({ observed_by: publicKey }),
      label: t("nodes.packets_heard"),
    },
    onMap && {
      feature: "map",
      to: mapUrl({ node: publicKey }),
      label: t("nodes.show_on_map"),
    },
  ].filter((link) => link && features?.[link.feature] !== false) as {
    to: string;
    label: string;
  }[];
  if (links.length === 0) return null;

  return (
    <nav
      className="flex flex-wrap gap-2 mb-6"
      aria-label={t("nodes.related")}
      data-testid="node-links"
    >
      {links.map(({ to, label }) => (
        <Link key={to} to={to} className="btn btn-sm btn-outline">
          {label}
        </Link>
      ))}
    </nav>
  );
}

function Card({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="card surface min-w-0">
      <div className="card-body">
        <div className="flex items-center justify-between gap-2">
          <h2 className="card-title">{title}</h2>
          {action}
        </div>
        {children}
      </div>
    </div>
  );
}

interface NodeMessage {
  text: string;
  received_at: string;
  packet_hash?: string | null;
}

/** Messages sent by the node; nothing if there are none. */
export function NodeMessages({ publicKey }: { publicKey: string }) {
  const { t } = useTranslation();
  const features = useFeatures();
  const { formatDateTime } = useFormatDateTime();
  const params = { pubkey_prefix: publicKey, limit: RECENT_MESSAGES };
  const { data } = useQuery({
    queryKey: qk.messages.list(params),
    queryFn: ({ signal }) =>
      apiGet<{ items?: NodeMessage[] }>("/api/v1/messages", params, { signal }),
    enabled: features?.messages !== false,
  });
  const messages = data?.items ?? [];
  if (messages.length === 0) return null;

  return (
    <Card
      title={t("common.recent_entity", { entity: t("entities.messages") })}
      action={
        <Link
          to={messagesUrl({ pubkey_prefix: publicKey })}
          className="btn btn-sm btn-ghost"
        >
          {t("common.view_all")}
        </Link>
      }
    >
      <ul className="space-y-2 text-sm">
        {messages.map((message, i) => (
          <li key={`${message.received_at}-${i}`}>
            <span className="text-xs opacity-70 whitespace-nowrap">
              <PacketRef hash={message.packet_hash}>
                {formatDateTime(message.received_at)}
              </PacketRef>
            </span>{" "}
            <span className="break-words">{message.text}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Monitored routes the node is part of; nothing if there are none. */
export function NodeRoutes({ publicKey }: { publicKey: string }) {
  const { t } = useTranslation();
  const features = useFeatures();
  const { data } = useQuery({
    queryKey: qk.routes.list({ node: publicKey }),
    queryFn: ({ signal }) =>
      apiGet<RouteListResponse>("/api/v1/routes", {}, { signal }),
    enabled: features?.routes !== false,
  });
  const routes = (data?.items ?? []).filter((route) =>
    [...(route.route_nodes ?? []), ...(route.route_observers ?? [])].some(
      (node) => node.public_key === publicKey,
    ),
  );
  if (routes.length === 0) return null;

  return (
    <Card title={t("entities.routes")}>
      <ul className="space-y-2 text-sm">
        {routes.map((route) => (
          <li key={route.id} className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate">
              <RouteRef id={route.id}>
                {route.from_label} → {route.to_label}
              </RouteRef>
            </span>
            <QualityBadge route={route} />
          </li>
        ))}
      </ul>
    </Card>
  );
}
