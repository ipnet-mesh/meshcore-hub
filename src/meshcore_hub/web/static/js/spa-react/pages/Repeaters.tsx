import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";

import { Loading } from "@/components/Alerts";
import { EmptyRow } from "@/components/EmptyState";
import {
  autoSubmit,
  FilterField,
  FilterForm,
  FilterSelect,
} from "@/components/FilterForm";
import { ListToolbar } from "@/components/ListToolbar";
import { PageHeader } from "@/components/PageHeader";
import { Pagination } from "@/components/Pagination";
import { PathStatusBadge } from "@/components/PathStatusBadge";
import { IconRepeater } from "@/components/icons";
import { useAutoRefresh } from "@/hooks/useAutoRefresh";
import { usePageTitle } from "@/hooks/usePageTitle";
import { apiGet } from "@/utils/api";
import { formatNumber, formatRelativeTime } from "@/utils/format";
import { qk } from "@/utils/queryKeys";
import {
  formatPercent,
  nodeLabel,
  type RepeaterList,
  type RepeaterStats,
} from "@/utils/topology";

const PERIODS = [1, 7, 30];
const DEFAULT_DAYS = 7;

function RepeaterIdentity({ entry }: { entry: RepeaterStats }) {
  const { t } = useTranslation();
  const hashes = (
    <span className="font-mono text-xs opacity-70">
      {entry.hashes.join(", ")}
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
  const includeUnknown = searchParams.get("include_unknown") === "true";
  const page = parseInt(searchParams.get("page") ?? "", 10) || 1;
  const limit = parseInt(searchParams.get("limit") ?? "", 10) || 20;
  const offset = (page - 1) * limit;

  const [filterOpen, setFilterOpen] = useState(
    days !== DEFAULT_DAYS || includeUnknown,
  );
  const autoRefresh = useAutoRefresh();

  const params = { days, include_unknown: includeUnknown, limit, offset };
  const { data, error } = useQuery({
    queryKey: qk.topology.repeaters(params),
    queryFn: ({ signal }) =>
      apiGet<RepeaterList>("/api/v1/topology/repeaters", params, { signal }),
    refetchInterval: autoRefresh.refetchInterval,
  });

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
        filterToggle={{
          open: filterOpen,
          onChange: () => setFilterOpen((open) => !open),
        }}
      />

      {filterOpen && (
        <div className="mb-4">
          <FilterForm basePath="/repeaters">
            <FilterField label={t("topology.period")}>
              <FilterSelect
                name="days"
                key={`days-${days}`}
                defaultValue={String(days)}
                onChange={autoSubmit}
                options={PERIODS.map((period) => ({
                  value: String(period),
                  label: t("time.last_n_days", { n: period }),
                }))}
              />
            </FilterField>
            <FilterField label={t("topology.status.unknown")}>
              <label
                className="label cursor-pointer justify-start gap-2 py-1"
                title={t("topology.status_help.unknown")}
              >
                <input
                  type="checkbox"
                  name="include_unknown"
                  value="true"
                  key={`include_unknown-${includeUnknown}`}
                  className="checkbox checkbox-sm"
                  data-testid="show-unknown"
                  defaultChecked={includeUnknown}
                  onChange={autoSubmit}
                />
                <span className="text-sm">
                  {t("topology.show_unknown", {
                    count: formatNumber(data?.unknown_count ?? 0),
                  })}
                </span>
              </label>
            </FilterField>
          </FilterForm>
        </div>
      )}

      <p className="text-sm opacity-70 mb-4">{t("topology.repeaters_intro")}</p>

      {!data ? (
        !error && <Loading />
      ) : (
        <>
          <p className="text-sm mb-2">
            {t("topology.relayed_total", {
              count: formatNumber(data.total_packets),
            })}
          </p>
          <div className="overflow-x-auto surface">
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t("node_types.repeater")}</th>
                  <th>{t("topology.match")}</th>
                  <th className="text-right">{t("entities.packets")}</th>
                  <th className="text-right" title={t("topology.share_help")}>
                    {t("topology.share")}
                  </th>
                  <th className="text-right hidden md:table-cell">
                    {t("topology.per_day")}
                  </th>
                  <th className="hidden sm:table-cell">
                    {t("common.last_seen")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.items.length === 0 ? (
                  <EmptyRow colSpan={7}>{t("topology.no_data")}</EmptyRow>
                ) : (
                  data.items.map((entry, index) => (
                    <tr
                      key={entry.node?.public_key ?? entry.hashes[0]}
                      data-testid="list-row"
                    >
                      <td className="opacity-70">{offset + index + 1}</td>
                      <td>
                        <RepeaterIdentity entry={entry} />
                      </td>
                      <td>
                        <PathStatusBadge status={entry.status} />
                      </td>
                      <td className="text-right">
                        <Link
                          to={`/packets?path_node=${entry.hashes[0]}`}
                          className="link link-hover"
                        >
                          {formatNumber(entry.packet_count)}
                        </Link>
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
            basePath="/repeaters"
            params={{
              days: String(days),
              include_unknown: includeUnknown ? "true" : "",
              limit: String(limit),
            }}
          />
        </>
      )}
    </div>
  );
}
