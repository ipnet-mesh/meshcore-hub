import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";

import { Loading } from "@/components/Alerts";
import { EmptyRow } from "@/components/EmptyState";
import { ActiveFilters } from "@/components/ActiveFilters";
import { NoMatches } from "@/components/NoMatches";
import { SortableTableHeader } from "@/components/SortableTable";
import { FeatureLink } from "@/components/EntityLinks";
import {
  autoSubmit,
  FilterField,
  FilterSearch,
  FilterForm,
  FilterSelect,
} from "@/components/FilterForm";
import { ListResults } from "@/components/ListResults";
import { ListToolbar } from "@/components/ListToolbar";
import { ObserverFilter } from "@/components/ObserverBadges";
import { PageHeader } from "@/components/PageHeader";
import { Pagination } from "@/components/Pagination";
import { PathStatusBadge } from "@/components/PathStatusBadge";
import { IconRepeater } from "@/components/icons";
import { useAutoRefresh } from "@/hooks/useAutoRefresh";
import { useFilterPanel } from "@/hooks/useFilterPanel";
import { useObserverFilter } from "@/hooks/useObserverFilter";
import { usePageTitle } from "@/hooks/usePageTitle";
import { apiGet } from "@/utils/api";
import { formatNumber, formatRelativeTime } from "@/utils/format";
import { packetsUrl } from "@/utils/links";
import { qk } from "@/utils/queryKeys";
import {
  formatPercent,
  nodeLabel,
  type RepeaterList,
  type RepeaterStats,
} from "@/utils/topology";

const PERIODS = [1, 7, 30];
const DEFAULT_DAYS = 7;

/** Filter checkbox that also lists hashes not matched to one repeater. */
function HashToggle({
  status,
  checked,
  count,
}: {
  status: "ambiguous" | "unknown";
  checked: boolean;
  count?: number;
}) {
  const { t } = useTranslation();
  return (
    <FilterField label={t(`topology.status.${status}`)}>
      <label
        className="label cursor-pointer justify-start gap-2 py-1"
        title={t(`topology.status_help.${status}`)}
      >
        <input
          type="checkbox"
          name={`include_${status}`}
          value="true"
          key={String(checked)}
          className="checkbox checkbox-sm"
          data-testid={`show-${status}`}
          defaultChecked={checked}
          onChange={autoSubmit}
        />
        <span className="text-sm">
          {t(`topology.show_${status}`, { count: formatNumber(count ?? 0) })}
        </span>
      </label>
    </FilterField>
  );
}

function MatchBadge({ entry }: { entry: RepeaterStats }) {
  return (
    <PathStatusBadge
      status={entry.status}
      detail={
        entry.status === "inferred"
          ? formatPercent(entry.inferred_count / entry.packet_count)
          : undefined
      }
    />
  );
}

function RepeaterIdentity({ entry }: { entry: RepeaterStats }) {
  const { t } = useTranslation();
  const hashes = (
    <span className="font-mono text-xs opacity-70">
      {entry.hashes.join(", ") ||
        entry.node?.public_key.slice(0, 6).toUpperCase()}
    </span>
  );
  if (entry.node) {
    return (
      <div>
        <Link
          to={`/nodes/${entry.node.public_key}`}
          className="link link-hover font-medium"
        >
          {nodeLabel(entry.node)}
        </Link>
        <div>{hashes}</div>
      </div>
    );
  }
  return (
    <div>
      {hashes}
      {entry.candidates.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer opacity-70">
            {t("topology.candidates", { count: entry.candidates.length })}
          </summary>
          <ul className="mt-1 space-y-0.5">
            {entry.candidates.map((node) => (
              <li key={node.public_key}>
                <Link
                  to={`/nodes/${node.public_key}`}
                  className="link link-hover"
                >
                  {nodeLabel(node)}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function Repeaters() {
  const { t } = useTranslation();
  usePageTitle("entities.repeaters");
  const [searchParams] = useSearchParams();

  const requestedDays = Number(searchParams.get("days"));
  const days = PERIODS.includes(requestedDays) ? requestedDays : DEFAULT_DAYS;
  const includeAmbiguous = searchParams.get("include_ambiguous") === "true";
  const includeUnknown = searchParams.get("include_unknown") === "true";
  const search = searchParams.get("search") ?? "";
  const sort = searchParams.get("sort") ?? "packets";
  const order = searchParams.get("order") ?? "desc";
  const page = parseInt(searchParams.get("page") ?? "", 10) || 1;
  const limit = parseInt(searchParams.get("limit") ?? "", 10) || 20;
  const offset = (page - 1) * limit;

  const filterPanel = useFilterPanel(
    search !== "" || days !== DEFAULT_DAYS || includeAmbiguous || includeUnknown,
  );
  const observerFilter = useObserverFilter("/repeaters");
  const autoRefresh = useAutoRefresh();

  const params = {
    days,
    include_ambiguous: includeAmbiguous,
    include_unknown: includeUnknown,
    search,
    sort,
    order,
    limit,
    offset,
    ...(observerFilter.observedBy && {
      observed_by: observerFilter.observedBy,
    }),
  };
  const { data, error, isPlaceholderData } = useQuery({
    placeholderData: keepPreviousData,
    queryKey: qk.topology.repeaters(params),
    enabled: observerFilter.ready,
    queryFn: ({ signal }) =>
      apiGet<RepeaterList>("/api/v1/topology/repeaters", params, { signal }),
    refetchInterval: autoRefresh.refetchInterval,
  });

  const listParams = {
    search,
    days: String(days),
    include_ambiguous: includeAmbiguous ? "true" : "",
    include_unknown: includeUnknown ? "true" : "",
    observed_by: observerFilter.param,
    limit: String(limit),
  };
  const sortProps = {
    currentSort: sort,
    currentOrder: order,
    basePath: "/repeaters",
    params: listParams,
  };
  const periodLabel = (period: number) =>
    t("time.last_n_days", { n: period });

  return (
    <div>
      <PageHeader title={t("entities.repeaters")} icon={IconRepeater} />

      <ListToolbar
        total={data ? data.total : null}
        error={error?.message}
        autoRefresh={{
          paused: autoRefresh.paused,
          onToggle: autoRefresh.toggle,
          intervalSeconds: autoRefresh.intervalSeconds,
        }}
        filterToggle={filterPanel}
      />

      {filterPanel.open && (
        <div className="mb-4">
          <FilterForm basePath="/repeaters">
            <FilterSearch
              value={search}
              placeholder={t("topology.search_placeholder")}
            />
            <FilterField label={t("topology.period")}>
              <FilterSelect
                name="days"
                key={`days-${days}`}
                defaultValue={String(days)}
                onChange={autoSubmit}
                options={PERIODS.map((period) => ({
                  value: String(period),
                  label: periodLabel(period),
                }))}
              />
            </FilterField>
            <HashToggle
              status="ambiguous"
              checked={includeAmbiguous}
              count={data?.ambiguous_count}
            />
            <HashToggle
              status="unknown"
              checked={includeUnknown}
              count={data?.unknown_count}
            />
          </FilterForm>
        </div>
      )}

      <p className="text-sm opacity-70 mb-4">{t("topology.repeaters_intro")}</p>

      <ObserverFilter {...observerFilter.filter} />
      <ActiveFilters
        basePath="/repeaters"
        filters={[
          { param: "search", label: t("common.search"), value: search },
          {
            param: "days",
            label: t("topology.period"),
            value: days !== DEFAULT_DAYS && periodLabel(days),
          },
        ]}
      />

      {!data ? (
        !error && <Loading />
      ) : (
        <ListResults stale={isPlaceholderData}>
          <p className="text-sm mb-2">
            {t("topology.relayed_total", {
              count: formatNumber(data.total_packets),
            })}
            {data.unmatched_packets > 0 &&
              ` ${t("topology.unmatched_total", {
                count: formatNumber(data.unmatched_packets),
              })}`}
          </p>
          <div className="overflow-x-auto surface">
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <SortableTableHeader
                    label={t("node_types.repeater")}
                    sortKey="name"
                    {...sortProps}
                  />
                  <th className="hidden sm:table-cell">{t("topology.match")}</th>
                  <SortableTableHeader
                    label={t("entities.packets")}
                    sortKey="packets"
                    firstOrder="desc"
                    className="text-right"
                    {...sortProps}
                  />
                  <th className="text-right" title={t("topology.share_help")}>
                    {t("topology.share")}
                  </th>
                  <th className="text-right hidden md:table-cell">
                    {t("topology.per_day")}
                  </th>
                  <SortableTableHeader
                    label={t("common.last_seen")}
                    sortKey="last_seen"
                    firstOrder="desc"
                    className="hidden sm:table-cell"
                    {...sortProps}
                  />
                </tr>
              </thead>
              <tbody>
                {data.items.length === 0 ? (
                  <EmptyRow colSpan={7}>
                    <NoMatches basePath="/repeaters">
                      {search
                        ? t("common.no_entity_found", {
                            entity: t("entities.repeaters").toLowerCase(),
                          })
                        : t("topology.no_data")}
                    </NoMatches>
                  </EmptyRow>
                ) : (
                  data.items.map((entry) => (
                    <tr
                      key={entry.node?.public_key ?? entry.hashes[0]}
                      data-testid="list-row"
                    >
                      <td className="opacity-70">{entry.rank}</td>
                      <td>
                        <RepeaterIdentity entry={entry} />
                        <div className="sm:hidden mt-1">
                          <MatchBadge entry={entry} />
                        </div>
                      </td>
                      <td className="hidden sm:table-cell">
                        <MatchBadge entry={entry} />
                      </td>
                      <td className="text-right">
                        {/* A shared hash would list other repeaters' packets. */}
                        {entry.hashes.length > 0 ? (
                          <FeatureLink
                            feature="packets"
                            to={packetsUrl({ path_node: entry.hashes[0] })}
                          >
                            {formatNumber(entry.packet_count)}
                          </FeatureLink>
                        ) : (
                          formatNumber(entry.packet_count)
                        )}
                      </td>
                      <td className="text-right">
                        {formatPercent(entry.share)}
                      </td>
                      <td className="text-right hidden md:table-cell">
                        {formatNumber(Math.round(entry.daily_average))}
                      </td>
                      <td className="hidden sm:table-cell whitespace-nowrap">
                        {formatRelativeTime(entry.last_seen)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            page={page}
            totalPages={Math.ceil(data.total / limit)}
            total={data.total}
            basePath="/repeaters"
            params={{ ...listParams, sort, order }}
          />
        </ListResults>
      )}
    </div>
  );
}
