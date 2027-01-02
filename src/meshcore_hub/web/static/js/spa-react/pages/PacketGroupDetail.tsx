import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { usePageTitle } from "@/hooks/usePageTitle";
import { apiGet } from "@/utils/api";
import { qk } from "@/utils/queryKeys";
import { formatNumber, useFormatDateTime } from "@/utils/format";
import { groupByObserver } from "@/utils/packetGroupHelpers";
import { Loading, WarningBadge } from "@/components/Alerts";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { NodeRef } from "@/components/EntityLinks";
import { IconPackets, IconSatelliteDish } from "@/components/icons";
import { NotFoundState } from "@/components/NotFoundState";
import { PacketLinks, type RelatedEntities } from "@/components/PacketLinks";
import { PathHop } from "@/components/PathHop";
import { TimeAgo } from "@/components/TimeAgo";
import { DefinitionGrid } from "@/components/Definition";
import {
  buildChannelNames,
  isNotFoundError,
  type ChannelItem,
} from "@/utils/packets";
import {
  Field,
  RedactedNotice,
  RawHexBlock,
  DecodedJsonBlock,
} from "@/components/PacketParts";

const PATH_MAX_BADGES = 16;
const PATH_HEAD = 7;
const PATH_TAIL = 7;

interface Reception {
  packet_id: string;
  observed_by: string | null;
  observer_name: string | null;
  observer_tag_name: string | null;
  path_hashes: string[] | null;
  path_len: number | null;
  snr: number | null;
  received_at: string | null;
}

interface PacketGroupData {
  packet_hash: string | null;
  event_type: string | null;
  channel_idx: number | null;
  source_pubkey_prefix: string | null;
  packet_type: number | null;
  payload_type: number | null;
  route_type: string | null;
  reception_count: number;
  observer_count: number;
  first_seen: string | null;
  redacted: boolean;
  raw_hex: string | null;
  decoded: unknown;
  related?: RelatedEntities | null;
  receptions: Reception[];
}

interface ChannelsResponse {
  items: ChannelItem[];
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col">
      <span className="text-[10px] uppercase opacity-60">{label}</span>
      <span className="text-sm">{value}</span>
    </div>
  );
}

function PathFlow({
  reception,
  sourcePrefix,
}: {
  reception: Reception;
  sourcePrefix: string | null;
}) {
  const { t } = useTranslation();
  const hashes = reception.path_hashes ?? [];

  let middle: ReactNode[];
  if (hashes.length > 0) {
    if (hashes.length <= PATH_MAX_BADGES) {
      middle = hashes.map((h, i) => (
        <PathHop key={`${i}-${h}`} hash={h} />
      ));
    } else {
      const hidden = hashes.length - PATH_HEAD - PATH_TAIL;
      middle = [
        ...hashes
          .slice(0, PATH_HEAD)
          .map((h, i) => (
            <PathHop key={`head-${i}-${h}`} hash={h} />
          )),
        <span
          key="ellipsis"
          className="badge badge-sm badge-ghost cursor-help"
          title={t("packets.hops_hidden", { count: hidden })}
        >
          …
        </span>,
        ...hashes
          .slice(-PATH_TAIL)
          .map((h, i) => (
            <PathHop key={`tail-${i}-${h}`} hash={h} />
          )),
      ];
    }
  } else if (reception.path_len != null) {
    middle = [
      <span key="len" className="text-xs opacity-60">
        {reception.path_len} {t("common.hops").toLowerCase()}
      </span>,
    ];
  } else {
    middle = [
      <span key="none" className="opacity-50">
        —
      </span>,
    ];
  }

  const parts: ReactNode[] = [
    <span
      key="sender"
      className="inline-block h-3 w-3 rounded-full bg-success flex-shrink-0"
      title={
        sourcePrefix
          ? `${t("packets.col_source")}: ${sourcePrefix}`
          : t("packets.col_source")
      }
    />,
    ...middle,
    <span key="observer" className="flex-shrink-0">
      <IconSatelliteDish className="h-4 w-4 opacity-70" />
    </span>,
  ];

  const joined: ReactNode[] = [];
  parts.forEach((part, i) => {
    if (i > 0) {
      joined.push(
        <span key={`arrow-${i}`} className="opacity-40 text-xs">
          →
        </span>,
      );
    }
    joined.push(part);
  });

  return <span className="flex flex-wrap items-center gap-1">{joined}</span>;
}

export function PacketGroupDetail() {
  const { t } = useTranslation();
  usePageTitle("packets.detail_title");
  const { hash } = useParams();
  const { formatDateTime } = useFormatDateTime();

  const groupQuery = useQuery({
    queryKey: qk.packets.group(hash ?? ""),
    queryFn: ({ signal }) =>
      apiGet<PacketGroupData>(`/api/v1/packet-groups/${hash}`, {}, { signal }),
    enabled: !!hash,
  });
  const channelsQuery = useQuery({
    queryKey: qk.channels.list({ limit: 200 }),
    queryFn: ({ signal }) =>
      apiGet<ChannelsResponse>("/api/v1/channels", { limit: 200 }, {
        signal,
      }).catch(() => ({ items: [] as ChannelItem[] })),
  });

  const group = groupQuery.data ?? null;
  const channelNames = buildChannelNames(channelsQuery.data?.items || []);
  const notFound = groupQuery.error
    ? isNotFoundError(groupQuery.error)
    : false;
  const error =
    groupQuery.error && !isNotFoundError(groupQuery.error)
      ? groupQuery.error instanceof Error
        ? groupQuery.error.message
        : String(groupQuery.error)
      : null;

  const leaf = group?.packet_hash || group?.event_type || "";
  const receptions = group?.receptions ?? [];
  const sourcePrefix = group?.source_pubkey_prefix ?? null;
  const observerGroups = groupByObserver(receptions);

  const receptionTime = (r: Reception) => <TimeAgo iso={r.received_at} />;

  return (
    <div>
      <Breadcrumbs
        items={[
          { label: t("entities.home"), to: "/" },
          { label: t("entities.packets"), to: "/packets" },
          { label: leaf || t("packets.detail_title") },
        ]}
      />

      <h1 className="text-3xl font-bold flex items-center gap-2 mb-6">
        <IconPackets className="h-8 w-8" />
        {leaf || t("packets.detail_title")}
      </h1>

      {notFound && (
        <NotFoundState tone="warning" message={t("packets.not_found_retention")} />
      )}
      {error && <WarningBadge message={error} />}
      {!group && !notFound && !error && <Loading />}

      {group && (
        <>
          {group.redacted && <RedactedNotice />}
          <div className="card surface">
            <div className="card-body">
              <DefinitionGrid>
                <Field label={t("common.time")}>
                  {formatDateTime(group.first_seen)}
                </Field>
                <Field label={t("packets.col_event_type")}>
                  {group.event_type || "—"}
                </Field>
                <PacketLinks packet={group} channelNames={channelNames} />
                <Field label={t("packets.packet_hash")}>
                  {group.packet_hash ? (
                    <code className="font-mono text-xs">
                      {group.packet_hash}
                    </code>
                  ) : (
                    <span className="opacity-50">—</span>
                  )}
                </Field>
                <Field label={t("packets.packet_type")}>
                  {group.packet_type != null ? group.packet_type : "—"}
                </Field>
                <Field label={t("packets.payload_type")}>
                  {group.payload_type != null ? group.payload_type : "—"}
                </Field>
                <Field label={t("packets.col_route_type")}>
                  {group.route_type || "—"}
                </Field>
                <Field label={t("packets.receptions_count")}>
                  {formatNumber(group.reception_count)}{" "}
                  {group.reception_count === 1
                    ? t("packets.reception_singular")
                    : t("packets.reception_plural")}{" "}
                  · {formatNumber(group.observer_count)}{" "}
                  {t("common.observers").toLowerCase()}
                </Field>
              </DefinitionGrid>

              {receptions.length > 0 && (
                <div className="mt-6">
                  <h2 className="text-sm font-semibold uppercase opacity-60 mb-3">
                    {t("packets.receptions_title")}
                    <span className="ml-1 normal-case opacity-80">
                      ({formatNumber(group.reception_count)}{" "}
                      {group.reception_count === 1
                        ? t("packets.reception_singular")
                        : t("packets.reception_plural")}
                      , {formatNumber(group.observer_count)}{" "}
                      {t("common.observers").toLowerCase()})
                    </span>
                  </h2>
                  {[...observerGroups.entries()].map(([key, recs]) => {
                    const first = recs[0];
                    const displayName =
                      first.observer_tag_name ||
                      first.observer_name ||
                      (first.observed_by
                        ? first.observed_by.slice(0, 12) + "…"
                        : "—");
                    return (
                      <div key={key} className="mb-5">
                        <div className="text-sm font-medium mb-1">
                          {"\u{1F4E1}"}{" "}
                          {first.observed_by ? (
                            <NodeRef
                              publicKey={first.observed_by}
                              name={displayName}
                            />
                          ) : (
                            displayName
                          )}
                          {recs.length > 1 && (
                            <span className="text-xs opacity-70 ml-1">
                              ({formatNumber(recs.length)}{" "}
                              {t("packets.reception_plural")})
                            </span>
                          )}
                        </div>

                        <div className="lg:hidden space-y-2">
                          {recs.map((r) => (
                            <div
                              key={r.packet_id}
                              className="rounded-box bg-base-200/60 p-3"
                            >
                              <div className="mb-2">
                                <PathFlow
                                  reception={r}
                                  sourcePrefix={sourcePrefix}
                                />
                              </div>
                              <div className="grid grid-cols-3 gap-2">
                                <Stat
                                  label={t("common.time")}
                                  value={receptionTime(r)}
                                />
                                <Stat
                                  label={t("common.hops")}
                                  value={r.path_len != null ? r.path_len : "—"}
                                />
                                <Stat
                                  label={t("common.snr_db")}
                                  value={
                                    r.snr != null
                                      ? Number(r.snr).toFixed(1)
                                      : "—"
                                  }
                                />
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="hidden lg:block overflow-x-auto">
                          <table className="table table-xs table-fixed w-full">
                            <thead>
                              <tr>
                                <th>{t("packets.col_path")}</th>
                                <th className="w-16 text-right">
                                  {t("common.hops")}
                                </th>
                                <th className="w-20 text-right">
                                  {t("common.snr_db")}
                                </th>
                                <th className="w-32 text-right">
                                  {t("common.time")}
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {recs.map((r) => (
                                <tr key={r.packet_id}>
                                  <td className="whitespace-normal align-top">
                                    <PathFlow
                                      reception={r}
                                      sourcePrefix={sourcePrefix}
                                    />
                                  </td>
                                  <td className="w-16 text-right text-sm align-top">
                                    {r.path_len != null ? r.path_len : "—"}
                                  </td>
                                  <td className="w-20 text-right text-sm align-top">
                                    {r.snr != null
                                      ? Number(r.snr).toFixed(1)
                                      : "—"}
                                  </td>
                                  <td className="w-32 text-right text-xs opacity-60 align-top whitespace-nowrap">
                                    {receptionTime(r)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {!group.redacted && group.raw_hex && (
                <RawHexBlock hex={group.raw_hex} />
              )}

              {!group.redacted && group.decoded != null && (
                <DecodedJsonBlock value={group.decoded} />
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
