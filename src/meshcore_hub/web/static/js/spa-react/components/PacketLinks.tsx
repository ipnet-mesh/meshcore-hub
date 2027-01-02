import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import {
  ChannelRef,
  FeatureLink,
  NodeRef,
  RouteRef,
} from "@/components/EntityLinks";
import { Field, channelNameDisplay } from "@/components/PacketParts";
import { advertsUrl, messagesUrl, nodesUrl, packetsUrl } from "@/utils/links";

export interface RelatedEntities {
  source_node: { public_key: string; name: string | null } | null;
  message: { text: string; sender_name: string | null } | null;
  advertisement: { public_key: string; name: string | null } | null;
  routes: { id: string; from_label: string; to_label: string }[];
}

interface LinkedPacket {
  packet_hash: string | null;
  channel_idx: number | null;
  source_pubkey_prefix: string | null;
  redacted: boolean;
  /** Null when the packet is restricted. */
  related?: RelatedEntities | null;
}

// The API accepts no shorter key when filtering by sender.
const MIN_SOURCE_LENGTH = 8;

/** Fields of a packet that lead to what it came from, carried or passed. */
export function PacketLinks({
  packet,
  channelNames,
}: {
  packet: LinkedPacket;
  channelNames: Map<number, string>;
}) {
  const { t } = useTranslation();
  const { related, packet_hash: hash, channel_idx: channelIdx } = packet;
  const prefix = packet.source_pubkey_prefix;
  const sender = related?.source_node;
  const sourceKey = sender?.public_key ?? prefix;
  const channel = channelNameDisplay(channelNames, channelIdx);

  let source: ReactNode = <span className="opacity-50">—</span>;
  if (sender) {
    source = <NodeRef publicKey={sender.public_key} name={sender.name} />;
  } else if (prefix) {
    source = (
      <FeatureLink feature="nodes" to={nodesUrl({ pubkey_prefix: prefix })}>
        <code className="font-mono text-xs">{prefix}</code>
      </FeatureLink>
    );
  }

  return (
    <>
      <Field label={t("entities.channel")}>
        {channelIdx != null && !packet.redacted ? (
          <ChannelRef idx={channelIdx}>{channel}</ChannelRef>
        ) : (
          channel
        )}
      </Field>
      <Field label={t("packets.col_source")}>
        {source}
        {sourceKey && sourceKey.length >= MIN_SOURCE_LENGTH && (
          <span className="ml-3 text-xs">
            <FeatureLink
              feature="packets"
              to={packetsUrl({ source: sourceKey })}
              className="link link-hover opacity-70"
            >
              {t("packets.from_source")}
            </FeatureLink>
          </span>
        )}
      </Field>
      {related?.message && (
        <Field label={t("entities.message")}>
          <FeatureLink
            feature="messages"
            to={messagesUrl({ packet_hash: hash, include_spam: "true" })}
          >
            <span className="break-words">
              {related.message.sender_name &&
                `${related.message.sender_name}: `}
              {related.message.text}
            </span>
          </FeatureLink>
        </Field>
      )}
      {related?.advertisement && (
        <Field label={t("entities.advertisement")}>
          <FeatureLink
            feature="advertisements"
            to={advertsUrl({ packet_hash: hash })}
          >
            {related.advertisement.name ||
              related.advertisement.public_key.slice(0, 12)}
          </FeatureLink>
        </Field>
      )}
      {related && related.routes.length > 0 && (
        <Field label={t("entities.routes")}>
          <ul>
            {related.routes.map((route) => (
              <li key={route.id}>
                <RouteRef id={route.id}>
                  {route.from_label} → {route.to_label}
                </RouteRef>
              </li>
            ))}
          </ul>
        </Field>
      )}
    </>
  );
}
