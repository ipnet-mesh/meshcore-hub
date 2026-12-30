import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";

import { ErrorAlert, Loading } from "@/components/Alerts";
import { EmptyRow } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { PathStatusBadge } from "@/components/PathStatusBadge";
import { IconRepeater } from "@/components/icons";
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
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = Number(searchParams.get("days"));
  const days = PERIODS.includes(requested) ? requested : 7;

  const showUnknown = searchParams.get("unknown") === "1";

  const setParam = (key: string, value: string | null) =>
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value === null) next.delete(key);
      else next.set(key, value);
      return next;
    });

  const params = { days, include_unknown: showUnknown };
  const { data, error } = useQuery({
    queryKey: qk.topology.repeaters(params),
    queryFn: ({ signal }) =>
      apiGet<RepeaterList>("/api/v1/topology/repeaters", params, { signal }),
  });

  return (
    <div>
      <PageHeader title={t("entities.repeaters")} icon={IconRepeater}>
        <div className="join" role="group" aria-label={t("topology.period")}>
          {PERIODS.map((period) => (
            <button
              key={period}
              className={`btn btn-sm join-item ${period === days ? "btn-active" : ""}`}
              aria-pressed={period === days}
              data-testid={`period-${period}`}
              onClick={() => setParam("days", String(period))}
            >
              {t("topology.days_short", { count: period })}
            </button>
          ))}
        </div>
      </PageHeader>

      <p className="text-sm opacity-70 mb-4">{t("topology.repeaters_intro")}</p>

      {error ? (
        <ErrorAlert message={error.message} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm mb-2">
            <span>
              {t("topology.relayed_total", {
                count: formatNumber(data.total_packets),
              })}
            </span>
            <label
              className="flex items-center gap-2 cursor-pointer"
              title={t("topology.status_help.unknown")}
            >
              <input
                type="checkbox"
                className="checkbox checkbox-sm"
                data-testid="show-unknown"
                checked={showUnknown}
                onChange={(e) =>
                  setParam("unknown", e.currentTarget.checked ? "1" : null)
                }
              />
              {t("topology.show_unknown", {
                count: formatNumber(data.unknown_count),
              })}
            </label>
          </div>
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
                      <td className="opacity-70">{index + 1}</td>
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
        </>
      )}
    </div>
  );
}
