import type { ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import {
  getChannelLabelsMap,
  useAppConfig,
} from "@/context/AppConfigContext";
import { apiGet } from "@/utils/api";
import { qk } from "@/utils/queryKeys";
import { useFormatDateTime } from "@/utils/format";
import {
  parseSenderFromText,
  collapseNewlines,
  channelInfo,
  messageTextWithSender,
  dedupeBySignature,
} from "@/utils/messageHelpers";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useObserverFilter } from "@/hooks/useObserverFilter";
import { useAutoRefresh } from "@/hooks/useAutoRefresh";
import { useDateRange } from "@/hooks/useDateRange";
import { useFilterPanel } from "@/hooks/useFilterPanel";
import { IconMessages } from "@/components/icons";
import { Pagination } from "@/components/Pagination";
import {
  FilterForm,
  FilterField,
  FilterSearch,
  FilterSelect,
  autoSubmit,
} from "@/components/FilterForm";
import { MobileSortSelect, SortableTableHeader } from "@/components/SortableTable";
import {
  ObserverFilter,
  ObserverList,
} from "@/components/ObserverBadges";
import { Loading } from "@/components/Alerts";
import { ChannelRef, NodeKeyRef, NodeRef } from "@/components/EntityLinks";
import { ActiveFilters } from "@/components/ActiveFilters";
import { DateRangeField } from "@/components/DateRangeField";
import { NoMatches } from "@/components/NoMatches";
import { LinkRow } from "@/components/LinkRow";
import { ListResults } from "@/components/ListResults";
import { ListToolbar } from "@/components/ListToolbar";
import { MessageText } from "@/components/MessageText";
import { PacketTime } from "@/components/PacketTime";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState, EmptyRow } from "@/components/EmptyState";

interface ObserverInfo {
  node_id?: string;
  public_key: string;
  name?: string;
  tag_name?: string;
  snr?: number | null;
  observed_at?: string;
}

interface Message {
  message_type: string;
  text: string;
  channel_idx?: number | null;
  channel_name?: string | null;
  signature?: string | null;
  pubkey_prefix?: string | null;
  sender_public_key?: string | null;
  sender_name?: string | null;
  sender_tag_name?: string | null;
  observed_by?: string | null;
  observer_name?: string | null;
  observer_tag_name?: string | null;
  received_at: string;
  packet_hash?: string | null;
  spam_score?: number | null;
  observers?: ObserverInfo[];
}

interface ChannelItem {
  channel_hash: string;
  name: string;
  visibility?: string;
  enabled?: boolean;
}

interface ListResponse<T> {
  items?: T[];
  total?: number;
}

const BUILTIN_PUBLIC_CHANNEL_IDX = 17;

export function Messages() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const config = useAppConfig();
  const { formatDateTime, formatDateTimeShort } = useFormatDateTime();
  usePageTitle("entities.messages");

  const search = searchParams.get("search") ?? "";
  const dateRange = useDateRange();
  const messageType = searchParams.get("message_type") ?? "";
  const channelIdx = searchParams.get("channel_idx") ?? "";
  const pubkeyPrefix = searchParams.get("pubkey_prefix") ?? "";
  const packetHash = searchParams.get("packet_hash") ?? "";
  const includeSpamParam = searchParams.get("include_spam") === "true";
  const page = parseInt(searchParams.get("page") ?? "", 10) || 1;
  const limit = parseInt(searchParams.get("limit") ?? "", 10) || 50;
  const sort = searchParams.get("sort") ?? "time";
  const order = searchParams.get("order") ?? "desc";
  const offset = (page - 1) * limit;

  const features = config.features ?? {};
  const packetsEnabled = features.packets !== false;
  const spamEnabled = features.spam === true;
  const includeSpam = spamEnabled && includeSpamParam;
  const spamThreshold =
    typeof config.spam_score_threshold === "number"
      ? config.spam_score_threshold
      : 0.65;

  const observerFilter = useObserverFilter("/messages");
  const { observedBy } = observerFilter;
  const filterPanel = useFilterPanel(
    search !== "" ||
      messageType !== "" ||
      channelIdx !== "" ||
      includeSpam ||
      dateRange.active,
  );

  const { paused, toggle, intervalSeconds, refetchInterval } =
    useAutoRefresh();

  const { data, error: queryError, isPlaceholderData } = useQuery({
    placeholderData: keepPreviousData,
    queryKey: qk.messages.list({
      limit,
      offset,
      search,
      range: dateRange.range,
      messageType,
      channelIdx,
      pubkeyPrefix,
      packetHash,
      includeSpam,
      sort,
      order,
      channelLabels: config.channel_labels,
      observedBy,
    }),
    enabled: observerFilter.ready,
    refetchInterval,
    queryFn: async ({ signal }) => {
      const channelsData = await apiGet<ListResponse<ChannelItem>>(
        "/api/v1/channels",
        {},
        { signal },
      );

      const builtin = getChannelLabelsMap(config);
      const custom = new Map(
        (channelsData.items ?? [])
          .map((ch): [number, string] => [
            parseInt(ch.channel_hash, 16),
            ch.name,
          ])
          .filter(([idx]) => Number.isInteger(idx)),
      );
      const channelLabels = new Map([...builtin, ...custom]);

      // Channels that can serve a public per-channel feed (community +
      // enabled, plus the built-in public channel idx 17).
      const feedableChannelIdxs = new Set<number>([BUILTIN_PUBLIC_CHANNEL_IDX]);
      for (const ch of channelsData.items ?? []) {
        if (ch.visibility !== "community" || ch.enabled === false) continue;
        const idx = parseInt(ch.channel_hash, 16);
        if (Number.isInteger(idx)) feedableChannelIdxs.add(idx);
      }

      const apiParams: Record<string, unknown> = {
        limit,
        offset,
        search,
        ...dateRange.toApi(),
        message_type: messageType,
        channel_idx: channelIdx,
        sort,
        order,
      };
      if (pubkeyPrefix) apiParams.pubkey_prefix = pubkeyPrefix;
      if (packetHash) apiParams.packet_hash = packetHash;
      if (observedBy) apiParams.observed_by = observedBy;
      if (includeSpam) apiParams.include_spam = true;

      const messagesData = await apiGet<ListResponse<Message>>(
        "/api/v1/messages",
        apiParams,
        { signal },
      );
      return {
        items: dedupeBySignature(messagesData.items ?? []),
        total: messagesData.total ?? 0,
        builtinLabels: builtin,
        customLabels: custom,
        channelLabels,
        feedableChannelIdxs,
      };
    },
  });
  const error = queryError ? queryError.message : null;

  const items = data?.items ?? null;
  const total = data?.total ?? null;
  const builtinLabels = data?.builtinLabels ?? new Map<number, string>();
  const customLabels = data?.customLabels ?? new Map<number, string>();
  const channelLabels = data?.channelLabels ?? new Map<number, string>();
  const feedableChannelIdxs =
    data?.feedableChannelIdxs ?? new Set<number>([BUILTIN_PUBLIC_CHANNEL_IDX]);
  const feedIdx =
    channelIdx !== "" ? channelIdx : String(BUILTIN_PUBLIC_CHANNEL_IDX);
  const feedable =
    channelIdx === "" || feedableChannelIdxs.has(parseInt(channelIdx, 10));
  const feedHref =
    features.feeds !== false && feedable
      ? `/feeds/channels/${feedIdx}.xml`
      : undefined;

  const senderBlock = (msg: Message, emphasize = false): ReactNode => {
    const senderName = msg.sender_tag_name || msg.sender_name;
    if (msg.sender_public_key) {
      return <NodeRef publicKey={msg.sender_public_key} name={senderName} />;
    }
    if (senderName) {
      return emphasize ? (
        <span className="font-medium">{senderName}</span>
      ) : (
        <>{senderName}</>
      );
    }
    const prefix = (msg.pubkey_prefix || "").slice(0, 12);
    if (prefix) return <span className="font-mono text-xs">{prefix}</span>;
    return <span className="opacity-50">-</span>;
  };

  const channelLabel = (msg: Message, label: string | null): ReactNode => {
    const text = label || t("messages.type_channel");
    if (msg.channel_idx == null) return text;
    return <ChannelRef idx={msg.channel_idx}>{text}</ChannelRef>;
  };

  const spamBadge = (msg: Message): ReactNode => {
    if (
      !spamEnabled ||
      msg.spam_score == null ||
      msg.spam_score < spamThreshold
    ) {
      return null;
    }
    return (
      <span
        className="badge badge-warning badge-sm"
        title={`${t("messages.spam.badge")} ${msg.spam_score.toFixed(2)}`}
      >
        {t("messages.spam.badge")}
      </span>
    );
  };

  const renderReceivers = (msg: Message, variant: "mobile" | "desktop") => {
    if (msg.observers && msg.observers.length >= 1) {
      return <ObserverList observers={msg.observers} />;
    }
    if (msg.observed_by) {
      return (
        <span className={`opacity-50 ${variant === "mobile" ? "text-xs" : ""}`}>
          {"\u{1F4E1}"}
        </span>
      );
    }
    return variant === "desktop" ? <span className="opacity-50">-</span> : null;
  };

  const totalPages = total !== null ? Math.ceil(total / limit) : 0;
  const headerParams: Record<string, string> = {
    search,
    ...dateRange.params,
    message_type: messageType,
    channel_idx: channelIdx,
    pubkey_prefix: pubkeyPrefix,
    packet_hash: packetHash,
    observed_by: observerFilter.param,
    limit: String(limit),
  };
  if (includeSpam) headerParams.include_spam = "true";
  const paginationParams: Record<string, string> = {
    ...headerParams,
    sort,
    order,
  };
  const emptyMessage = t("common.no_entity_found", {
    entity: t("entities.messages").toLowerCase(),
  });

  const typeOptions = [
    { value: "", label: t("common.all_types") },
    { value: "contact", label: t("messages.type_direct") },
    { value: "channel", label: t("messages.type_channel") },
  ];

  return (
    <>
      <PageHeader title={t("entities.messages")} icon={IconMessages} />

      <ListToolbar
        total={total}
        error={error}
        autoRefresh={{ paused, onToggle: toggle, intervalSeconds }}
        filterToggle={filterPanel}
        feedHref={feedHref}
      />

      {filterPanel.open && (
        <div className="mb-4">
          <FilterForm
            basePath="/messages"
            keep={["pubkey_prefix", "packet_hash"]}
          >
            <FilterSearch
              value={search}
              placeholder={t("messages.search_placeholder")}
            />
            <DateRangeField range={dateRange.range} />
            <FilterField label={t("common.type")}>
              <FilterSelect
                name="message_type"
                key={`message_type-${messageType}`}
                defaultValue={messageType}
                onChange={autoSubmit}
                options={typeOptions}
              />
            </FilterField>
            <FilterField label={t("entities.channel")}>
              <select
                name="channel_idx"
                // Custom channels arrive after the address sets the value
                key={customLabels.size}
                defaultValue={channelIdx}
                className="select select-sm"
                onChange={autoSubmit}
              >
                <option value="">{t("common.all_channels")}</option>
                {builtinLabels.size > 0 && (
                  <optgroup label={t("channels.optgroup_standard")}>
                    {[...builtinLabels.entries()].map(([idx, label]) => (
                      <option key={idx} value={idx}>
                        {label}
                      </option>
                    ))}
                  </optgroup>
                )}
                {customLabels.size > 0 && (
                  <optgroup label={t("channels.optgroup_custom")}>
                    {[...customLabels.entries()].map(([idx, label]) => (
                      <option key={idx} value={idx}>
                        {label}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </FilterField>
            {spamEnabled && (
              <FilterField label={t("messages.spam.filter_label")}>
                <label className="label cursor-pointer justify-start gap-2 py-1">
                  <input
                    type="checkbox"
                    name="include_spam"
                    value="true"
                    className="checkbox checkbox-sm"
                    defaultChecked={includeSpam}
                    onChange={autoSubmit}
                  />
                  <span className="text-sm">{t("messages.spam.show")}</span>
                </label>
              </FilterField>
            )}
          </FilterForm>
        </div>
      )}

      <ObserverFilter {...observerFilter.filter} />
      <ActiveFilters
        basePath="/messages"
        filters={[
          { param: "search", label: t("common.search"), value: search },
          dateRange.filter,
          {
            param: "message_type",
            label: t("common.type"),
            value: typeOptions.find(({ value }) => value === messageType)?.label,
          },
          {
            param: "channel_idx",
            label: t("entities.channel"),
            value: channelLabels.get(Number(channelIdx)) ?? channelIdx,
          },
          {
            param: "pubkey_prefix",
            label: t("common.from"),
            value: <NodeKeyRef publicKey={pubkeyPrefix} />,
          },
          {
            param: "packet_hash",
            label: t("entities.packet"),
            value: packetHash,
          },
        ]}
      />

      {items === null ? (
        !error && <Loading />
      ) : (
        <ListResults stale={isPlaceholderData}>
          <MobileSortSelect
            currentSort={sort}
            currentOrder={order}
            basePath="/messages"
            params={headerParams}
            options={[
              { value: "time:desc", label: t("messages.sort.newest") },
              { value: "time:asc", label: t("messages.sort.oldest") },
              { value: "type:asc", label: t("messages.sort.type_az") },
              { value: "type:desc", label: t("messages.sort.type_za") },
              { value: "from:asc", label: t("messages.sort.from_az") },
              { value: "from:desc", label: t("messages.sort.from_za") },
              { value: "message:asc", label: t("messages.sort.message_az") },
              {
                value: "message:desc",
                label: t("messages.sort.message_za"),
              },
            ]}
          />

          <div className="lg:hidden space-y-3">
            {items.length === 0 ? (
              <EmptyState>
                <NoMatches basePath="/messages">{emptyMessage}</NoMatches>
              </EmptyState>
            ) : (
              items.map((msg, idx) => {
                const isChannel = msg.message_type === "channel";
                const typeIcon = isChannel ? "\u{1F4FB}" : "\u{1F464}";
                const typeTitle = isChannel
                  ? t("messages.type_channel")
                  : t("messages.type_contact");
                const chInfo = channelInfo(
                  msg,
                  channelLabels,
                  t("messages.type_channel"),
                );
                const displayMessage = messageTextWithSender(
                  msg,
                  chInfo.text,
                );
                const fromPrimary = isChannel ? (
                  <span className="font-medium">
                    {channelLabel(msg, chInfo.label)}
                  </span>
                ) : (
                  senderBlock(msg)
                );
                const detailUrl =
                  packetsEnabled && msg.packet_hash
                    ? `/packets/hash/${msg.packet_hash}`
                    : null;
                return (
                  <LinkRow
                    as="div"
                    key={`${msg.signature ?? ""}-${msg.received_at}-${idx}`}
                    className="card surface"
                    to={detailUrl}
                  >
                    <div className="card-body p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="text-lg flex-shrink-0"
                            title={typeTitle}
                          >
                            {typeIcon}
                          </span>
                          <div className="min-w-0">
                            <div className="font-medium text-sm truncate">
                              {fromPrimary}
                            </div>
                            <div className="text-xs opacity-60 flex items-center gap-1">
                              <PacketTime to={detailUrl}>
                                {formatDateTimeShort(msg.received_at)}
                              </PacketTime>
                              {spamBadge(msg)}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          {renderReceivers(msg, "mobile")}
                        </div>
                      </div>
                      <p className="text-sm mt-2 break-words whitespace-pre-wrap">
                        <MessageText text={displayMessage} isChannel={isChannel} />
                      </p>
                    </div>
                  </LinkRow>
                );
              })
            )}
          </div>

          <div className="hidden lg:block overflow-x-auto overflow-y-visible surface">
            <table className="table">
              <thead>
                <tr>
                  <SortableTableHeader
                    label={t("common.type")}
                    sortKey="type"
                    currentSort={sort}
                    currentOrder={order}
                    basePath="/messages"
                    params={headerParams}
                  />
                  <SortableTableHeader
                    label={t("common.time")}
                    sortKey="time"
                    currentSort={sort}
                    currentOrder={order}
                    basePath="/messages"
                    params={headerParams}
                  />
                  <SortableTableHeader
                    label={t("common.from")}
                    sortKey="from"
                    currentSort={sort}
                    currentOrder={order}
                    basePath="/messages"
                    params={headerParams}
                  />
                  <SortableTableHeader
                    label={t("entities.message")}
                    sortKey="message"
                    currentSort={sort}
                    currentOrder={order}
                    basePath="/messages"
                    params={headerParams}
                  />
                  <th>{t("common.observers")}</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <EmptyRow colSpan={5}>
                    <NoMatches basePath="/messages">{emptyMessage}</NoMatches>
                  </EmptyRow>
                ) : (
                  items.map((msg, idx) => {
                    const isChannel = msg.message_type === "channel";
                    const typeIcon = isChannel ? "\u{1F4FB}" : "\u{1F464}";
                    const typeTitle = isChannel
                      ? t("messages.type_channel")
                      : t("messages.type_contact");
                    const chInfo = channelInfo(
                      msg,
                      channelLabels,
                      t("messages.type_channel"),
                    );
                    const displayMessage = messageTextWithSender(
                      msg,
                      chInfo.text,
                    );
                    const fromPrimary = isChannel ? (
                      <span className="font-medium">
                        {channelLabel(msg, chInfo.label)}
                      </span>
                    ) : (
                      senderBlock(msg, true)
                    );
                    const detailUrl =
                      packetsEnabled && msg.packet_hash
                        ? `/packets/hash/${msg.packet_hash}`
                        : null;
                    return (
                      <LinkRow
                        key={`${msg.signature ?? ""}-${msg.received_at}-${idx}`}
                        data-testid="list-row"
                        to={detailUrl}
                      >
                        <td className="text-lg" title={typeTitle}>
                          {typeIcon}
                        </td>
                        <td className="text-sm whitespace-nowrap">
                          <PacketTime to={detailUrl}>
                            {formatDateTime(msg.received_at)}
                          </PacketTime>
                        </td>
                        <td className="text-sm whitespace-nowrap">
                          <div>{fromPrimary}</div>
                        </td>
                        <td className="break-words max-w-md">
                          <div className="flex items-start gap-2">
                            <span style={{ whiteSpace: "pre-wrap" }}>
                              <MessageText text={displayMessage} isChannel={isChannel} />
                            </span>
                            {spamBadge(msg)}
                          </div>
                        </td>
                        <td>{renderReceivers(msg, "desktop")}</td>
                      </LinkRow>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            page={page}
            totalPages={totalPages}
            total={total}
            basePath="/messages"
            params={paginationParams}
          />
        </ListResults>
      )}
    </>
  );
}
