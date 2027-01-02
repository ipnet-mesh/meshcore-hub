import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { useAppConfig } from "@/context/AppConfigContext";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useAutoRefresh } from "@/hooks/useAutoRefresh";
import { useObserverFilter } from "@/hooks/useObserverFilter";
import { useDateRange } from "@/hooks/useDateRange";
import { useFilterPanel } from "@/hooks/useFilterPanel";
import { apiGet } from "@/utils/api";
import { qk } from "@/utils/queryKeys";
import { formatNumber, useFormatDateTime } from "@/utils/format";
import {
  buildChannelList,
  packetUrl,
  type ChannelEntry,
} from "@/utils/packetHelpers";
import { Pagination } from "@/components/Pagination";
import {
  FilterForm,
  FilterField,
  FilterSearch,
  FilterSelect,
  autoSubmit,
} from "@/components/FilterForm";
import { ChannelRef, NodeKeyRef } from "@/components/EntityLinks";
import { ActiveFilters } from "@/components/ActiveFilters";
import { DateRangeField } from "@/components/DateRangeField";
import { NoMatches } from "@/components/NoMatches";
import { LinkRow } from "@/components/LinkRow";
import { ListResults } from "@/components/ListResults";
import {
  MobileSortSelect,
  SortableTableHeader,
} from "@/components/SortableTable";
import { Loading } from "@/components/Alerts";
import { ListToolbar } from "@/components/ListToolbar";
import { ObserverFilter } from "@/components/ObserverBadges";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState, EmptyRow } from "@/components/EmptyState";
import { IconPath, IconPackets, IconRuler, IconSatelliteDish } from "@/components/icons";

/** Values of the route type filter, each covering packets from any scope. */
const FLOOD = "flood,transport_flood";
const DIRECT = "direct,transport_direct";

const EVENT_TYPES = [
  "advertisement",
  "channel_msg_recv",
  "contact_msg_recv",
  "trace_data",
  "telemetry_response",
  "path_updated",
  "status_response",
  "req",
  "response",
  "ack",
  "encrypted_direct",
  "encrypted_channel",
  "grp_data",
  "anon_req",
  "multipart",
  "control",
  "raw_custom",
  "advert",
  "path",
  "trace",
  "letsmesh_packet",
];

interface PacketGroupItem {
  packet_hash: string | null;
  event_type: string | null;
  channel_idx: number | null;
  path_hash_bytes: number | null;
  reception_count: number | null;
  observer_count: number | null;
  first_seen: string | null;
  redacted?: boolean;
  receptions?: { packet_id: string }[];
}

interface PacketGroupsResponse {
  items: PacketGroupItem[];
  total: number;
}

interface ChannelItem {
  name: string;
  channel_hash: string;
}

interface ChannelsResponse {
  items: ChannelItem[];
}

function ChannelLabel({
  packet,
  channelNames,
}: {
  packet: PacketGroupItem;
  channelNames: Map<number, string>;
}) {
  const { t } = useTranslation();
  if (packet.channel_idx == null) return <span className="opacity-50">—</span>;
  const name = channelNames.get(packet.channel_idx);
  const text = name ? `${name} (${packet.channel_idx})` : `${packet.channel_idx}`;
  return (
    <>
      {packet.redacted ? (
        text
      ) : (
        <ChannelRef idx={packet.channel_idx}>{text}</ChannelRef>
      )}
      {packet.redacted && (
        <>
          {" "}
          <span className="opacity-60" title={t("packets.redacted_title")}>
            {"\u{1F512}"}
          </span>
        </>
      )}
    </>
  );
}

function ReceptionBadge({ packet }: { packet: PacketGroupItem }) {
  const { t } = useTranslation();
  const rc = packet.reception_count ?? 1;
  const oc = packet.observer_count ?? 1;
  const pb = packet.path_hash_bytes;
  const knownWidth = pb != null && pb > 0;
  const widthLabel = knownWidth
    ? t("packets.path_width_bytes", { count: pb })
    : t("packets.path_width_unknown");
  return (
    <span className="inline-flex items-center gap-1">
      <IconSatelliteDish className="h-4 w-4 opacity-70" />
      <span
        className="badge badge-sm badge-primary"
        title={t("common.observers")}
      >
        {formatNumber(oc)}
      </span>
      <span className="opacity-40" aria-hidden="true">
        ×
      </span>
      <IconPath className="h-4 w-4 opacity-70" />
      <span
        className="badge badge-sm badge-primary"
        title={t("packets.reception_plural")}
      >
        {formatNumber(rc)}
      </span>
      <span className="opacity-40" aria-hidden="true">
        @
      </span>
      <IconRuler className="h-4 w-4 opacity-70" />
      <span
        className={`badge badge-sm badge-primary ${knownWidth ? "" : "opacity-60"}`}
        title={t("packets.path_width_title")}
      >
        {widthLabel}
      </span>
    </span>
  );
}

export function Packets() {
  const { t } = useTranslation();
  usePageTitle("entities.packets");
  const [searchParams] = useSearchParams();
  const config = useAppConfig();
  const { formatDateTime, formatDateTimeShort } = useFormatDateTime();

  const search = searchParams.get("search") ?? "";
  const eventType = searchParams.get("event_type") ?? "";
  const channelIdx = searchParams.get("channel_idx") ?? "";
  const pathHashBytes = searchParams.get("path_hash_bytes") ?? "";
  const pathNode = searchParams.get("path_node") ?? "";
  const source = searchParams.get("source") ?? "";
  const routeType = searchParams.get("route_type") ?? "";
  const dateRange = useDateRange();
  const page = parseInt(searchParams.get("page") ?? "", 10) || 1;
  const limit = parseInt(searchParams.get("limit") ?? "", 10) || 20;
  const sort = searchParams.get("sort") ?? "time";
  const order = searchParams.get("order") ?? "desc";
  const offset = (page - 1) * limit;

  const hasActiveFilters =
    search !== "" ||
    eventType !== "" ||
    channelIdx !== "" ||
    pathHashBytes !== "" ||
    pathNode !== "" ||
    source !== "" ||
    routeType !== "" ||
    dateRange.active;
  const filterPanel = useFilterPanel(hasActiveFilters);

  const observerFilter = useObserverFilter("/packets");
  const { observedBy } = observerFilter;
  const autoRefresh = useAutoRefresh();

  const { data, error: queryError, isPlaceholderData } = useQuery({
    placeholderData: keepPreviousData,
    queryKey: qk.packets.groups({
      search,
      eventType,
      channelIdx,
      pathHashBytes,
      pathNode,
      source,
      routeType,
      range: dateRange.range,
      observedBy,
      limit,
      offset,
      sort,
      order,
    }),
    enabled: observerFilter.ready,
    refetchInterval: autoRefresh.refetchInterval,
    queryFn: async ({ signal }) => {
      const apiParams: Record<string, unknown> = {
        limit,
        offset,
        search,
        sort,
        order,
      };
      if (eventType) apiParams.event_type = eventType;
      if (channelIdx !== "") apiParams.channel_idx = channelIdx;
      if (pathHashBytes !== "") apiParams.path_hash_bytes = pathHashBytes;
      if (pathNode) apiParams.path_node = pathNode;
      if (source) apiParams.source = source;
      if (routeType) apiParams.route_type = routeType;
      Object.assign(apiParams, dateRange.toApi());
      // The API goes back a week unless told where to start.
      if (apiParams.until && !apiParams.since) {
        apiParams.since = new Date(0).toISOString();
      }
      if (observedBy) apiParams.observed_by = observedBy;

      const [groupsData, channelsData] = await Promise.all([
        apiGet<PacketGroupsResponse>("/api/v1/packet-groups", apiParams, {
          signal,
        }),
        apiGet<ChannelsResponse>("/api/v1/channels", { limit: 200 }, {
          signal,
        }).catch(() => ({ items: [] as ChannelItem[] })),
      ]);

      return {
        packets: groupsData.items || [],
        total: groupsData.total || 0,
        channels: buildChannelList(channelsData.items || []),
      };
    },
  });
  const error = queryError ? queryError.message : null;

  const packets = data?.packets ?? null;
  const total = data?.total ?? 0;
  const channels = data?.channels ?? [];

  const channelNames = useMemo(
    () => new Map(channels.map((c) => [c.idx, c.name])),
    [channels],
  );

  const totalPages = Math.ceil(total / limit);
  const filterParams: Record<string, string> = {
    search,
    event_type: eventType,
    channel_idx: channelIdx,
    path_hash_bytes: pathHashBytes,
    path_node: pathNode,
    source,
    route_type: routeType,
    ...dateRange.params,
    observed_by: observerFilter.param,
    limit: String(limit),
  };
  const noneFound = t("common.no_entity_found", {
    entity: t("entities.packets").toLowerCase(),
  });

  const routeTypeOptions = [
    { value: "", label: t("common.all") },
    { value: FLOOD, label: t("packets.route_type_flood") },
    { value: DIRECT, label: t("packets.route_type_direct") },
  ];

  return (
    <div>
      <PageHeader title={t("entities.packets")} icon={IconPackets} />

      <ListToolbar
        total={packets !== null ? total : null}
        error={error}
        autoRefresh={{
          paused: autoRefresh.paused,
          onToggle: autoRefresh.toggle,
          intervalSeconds: autoRefresh.intervalSeconds,
        }}
        filterToggle={filterPanel}
      />

      {filterPanel.open && (
        <div className="mb-4">
          <FilterForm basePath="/packets">
            <FilterSearch
              value={search}
              placeholder={t("packets.search_placeholder")}
            />
            <DateRangeField
              range={dateRange.range}
              defaultLabel={t("time.last_n_days", { n: 7 })}
            />
            <FilterField
              label={t("packets.filter_event_type")}
              className="max-w-48"
            >
              <FilterSelect
                name="event_type"
                defaultValue={eventType}
                onChange={autoSubmit}
                options={[
                  { value: "", label: t("common.all_types") },
                  ...EVENT_TYPES.map((et) => ({ value: et, label: et })),
                ]}
              />
            </FilterField>
            <FilterField label={t("entities.channel")} className="max-w-48">
              <FilterSelect
                // The options arrive after the address sets the value
                key={channels.length}
                name="channel_idx"
                defaultValue={channelIdx}
                onChange={autoSubmit}
                options={[
                  { value: "", label: t("common.all_channels") },
                  ...channels.map((c) => ({
                    value: String(c.idx),
                    label: `${c.name} (${c.idx})`,
                  })),
                ]}
              />
            </FilterField>
            <FilterField
              label={t("packets.filter_path_width")}
              className="max-w-48"
            >
              <FilterSelect
                name="path_hash_bytes"
                defaultValue={pathHashBytes}
                onChange={autoSubmit}
                options={[
                  { value: "", label: t("common.all") },
                  ...[1, 2, 3].map((w) => ({
                    value: String(w),
                    label: t("packets.path_width_bytes", { count: w }),
                  })),
                ]}
              />
            </FilterField>
            <FilterField label={t("packets.filter_path_node")}>
              <input
                type="text"
                name="path_node"
                defaultValue={pathNode}
                placeholder="A1FA"
                pattern="([0-9A-Fa-f]{2}){1,3}"
                title={t("packets.filter_path_node_help")}
                className="input input-sm w-32 font-mono"
              />
            </FilterField>
            <FilterField label={t("packets.filter_source")}>
              <input
                type="text"
                name="source"
                defaultValue={source}
                pattern="[0-9A-Fa-f]{8,64}"
                title={t("packets.filter_source_help")}
                className="input input-sm w-40 font-mono"
              />
            </FilterField>
            <FilterField label={t("packets.col_route_type")} className="max-w-48">
              <FilterSelect
                name="route_type"
                defaultValue={routeType}
                onChange={autoSubmit}
                options={routeTypeOptions}
              />
            </FilterField>
          </FilterForm>
        </div>
      )}

      <ObserverFilter {...observerFilter.filter} />
      <ActiveFilters
        basePath="/packets"
        filters={[
          { param: "search", label: t("common.search"), value: search },
          dateRange.filter,
          {
            param: "event_type",
            label: t("packets.filter_event_type"),
            value: eventType,
          },
          {
            param: "channel_idx",
            label: t("entities.channel"),
            value: channelNames.get(Number(channelIdx)) ?? channelIdx,
          },
          {
            param: "path_hash_bytes",
            label: t("packets.filter_path_width"),
            value:
              pathHashBytes &&
              t("packets.path_width_bytes", { count: Number(pathHashBytes) }),
          },
          {
            param: "path_node",
            label: t("packets.filter_path_node"),
            value: pathNode,
          },
          {
            param: "route_type",
            label: t("packets.col_route_type"),
            value:
              routeTypeOptions.find(({ value }) => value === routeType)?.label ??
              routeType,
          },
          {
            param: "source",
            label: t("packets.col_source"),
            value: <NodeKeyRef publicKey={source} />,
          },
        ]}
      />

      {packets === null ? (
        !error && <Loading />
      ) : (
        <ListResults stale={isPlaceholderData}>
          <MobileSortSelect
            currentSort={sort}
            currentOrder={order}
            basePath="/packets"
            params={filterParams}
            options={[
              { value: "time:desc", label: t("packets.sort.newest") },
              { value: "time:asc", label: t("packets.sort.oldest") },
              { value: "event_type:asc", label: t("packets.sort.event_az") },
              {
                value: "reception_count:desc",
                label: t("packets.sort.receptions_high"),
              },
            ]}
          />

          <div className="lg:hidden space-y-3">
            {packets.length === 0 ? (
              <EmptyState>
                <NoMatches basePath="/packets">{noneFound}</NoMatches>
              </EmptyState>
            ) : (
              packets.map((p, i) => (
                <LinkRow
                  as="div"
                  key={p.packet_hash ?? p.receptions?.[0]?.packet_id ?? i}
                  to={packetUrl(p)}
                  className="card surface"
                >
                  <div className="card-body p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-sm truncate">
                          <Link to={packetUrl(p)} className="link link-hover">
                            {p.event_type || "—"}
                          </Link>
                        </div>
                        <div className="text-xs opacity-60">
                          <ChannelLabel packet={p} channelNames={channelNames} />
                        </div>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <div className="text-xs opacity-60">
                          {formatDateTimeShort(p.first_seen)}
                        </div>
                        <div className="text-xs opacity-60">
                          <ReceptionBadge packet={p} />
                        </div>
                      </div>
                    </div>
                  </div>
                </LinkRow>
              ))
            )}
          </div>

          <div className="hidden lg:block overflow-x-auto overflow-y-visible surface">
            <table className="table">
              <thead>
                <tr>
                  <SortableTableHeader
                    label={t("common.time")}
                    sortKey="time"
                    currentSort={sort}
                    currentOrder={order}
                    basePath="/packets"
                    params={filterParams}
                  />
                  <th>{t("packets.packet_hash")}</th>
                  <th title={t("packets.receptions_title")}>
                    {t("packets.col_receptions")}
                  </th>
                  <SortableTableHeader
                    label={t("packets.col_event_type")}
                    sortKey="event_type"
                    currentSort={sort}
                    currentOrder={order}
                    basePath="/packets"
                    params={filterParams}
                  />
                  <th>{t("entities.channel")}</th>
                </tr>
              </thead>
              <tbody>
                {packets.length === 0 ? (
                  <EmptyRow colSpan={5}>
                    <NoMatches basePath="/packets">{noneFound}</NoMatches>
                  </EmptyRow>
                ) : (
                  packets.map((p, i) => (
                    <LinkRow
                      key={p.packet_hash ?? p.receptions?.[0]?.packet_id ?? i}
                      data-testid="list-row"
                      to={packetUrl(p)}
                    >
                      <td className="text-sm whitespace-nowrap">
                        {formatDateTime(p.first_seen)}
                      </td>
                      <td>
                        <Link
                          to={packetUrl(p)}
                          className="link link-hover font-mono text-xs"
                        >
                          {p.packet_hash || "—"}
                        </Link>
                      </td>
                      <td className="text-sm">
                        <ReceptionBadge packet={p} />
                      </td>
                      <td className="font-mono text-xs">
                        {p.event_type || "—"}
                      </td>
                      <td className="text-sm">
                        <ChannelLabel packet={p} channelNames={channelNames} />
                      </td>
                    </LinkRow>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            page={page}
            totalPages={totalPages}
            total={total}
            basePath="/packets"
            params={{ ...filterParams, sort, order }}
          />
        </ListResults>
      )}
    </div>
  );
}
