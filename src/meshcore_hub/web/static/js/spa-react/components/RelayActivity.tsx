import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { ErrorAlert } from "@/components/Alerts";
import { HourlyBarChart, TrendLineChart } from "@/components/charts/Charts";
import { FeatureLink } from "@/components/EntityLinks";
import { PathStatusBadge } from "@/components/PathStatusBadge";
import { apiGet } from "@/utils/api";
import { ChartColors } from "@/utils/charts";
import { formatNumber } from "@/utils/format";
import { packetsUrl } from "@/utils/links";
import { qk } from "@/utils/queryKeys";
import { formatPercent, nodeLabel, type NodeRelayStats } from "@/utils/topology";

const DAYS = 7;
const MAX_NEIGHBOURS = 10;

/** Relay statistics for one node; renders nothing if it never relayed. */
export function RelayActivity({ publicKey }: { publicKey: string }) {
  const { t } = useTranslation();
  const { data, error } = useQuery({
    queryKey: qk.topology.node(publicKey, DAYS),
    queryFn: ({ signal }) =>
      apiGet<NodeRelayStats>(
        `/api/v1/topology/nodes/${publicKey}`,
        { days: DAYS },
        { signal },
      ),
  });

  if (error) return <ErrorAlert message={error.message} />;
  if (!data) return null;
  const { neighbours, shared_hashes: shared } = data;
  const exact = data.hashes.length > 0;
  if (!data.packet_count && !neighbours.length && !shared.length) return null;

  return (
    <div className="card surface mb-6" data-testid="relay-activity">
      <div className="card-body">
        <div className="flex items-center justify-between gap-2">
          <h2 className="card-title">{t("topology.relay_activity")}</h2>
          {exact && (
            <FeatureLink
              feature="packets"
              to={packetsUrl({ path_node: data.hashes[0] })}
              className="btn btn-sm btn-ghost"
            >
              {t("common.view_entity", { entity: t("entities.packets") })}
            </FeatureLink>
          )}
        </div>

        {shared.length > 0 && (
          <p className="text-sm opacity-70">
            {t("topology.shared_hashes", { hashes: shared.join(", ") })}
          </p>
        )}

        {data.packet_count > 0 && (
          <>
            <p className="text-sm">
              {t("topology.relay_summary", {
                packets: formatNumber(data.packet_count),
                days: data.days,
                inferred: formatPercent(
                  data.inferred_count / data.packet_count,
                ),
              })}
              {exact &&
                ` ${t("topology.hop_shares", {
                  first: formatPercent(data.first_hop_share),
                  last: formatPercent(data.last_hop_share),
                })}`}
            </p>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div>
                <h3 className="text-sm opacity-70">
                  {t("time.per_day_last_n_days", { n: data.days })}
                </h3>
                <TrendLineChart
                  data={{ days: data.days, data: data.daily }}
                  label={t("entities.packets")}
                  borderColor={ChartColors.packets}
                  backgroundColor={ChartColors.packetsFill}
                />
              </div>
              {exact && (
                <div>
                  <h3 className="text-sm opacity-70">
                    {t("topology.hourly", { days: data.hourly_days })}
                  </h3>
                  <HourlyBarChart
                    counts={data.hourly}
                    label={t("entities.packets")}
                  />
                </div>
              )}
            </div>
          </>
        )}

        {neighbours.length > 0 && (
          <div className="overflow-x-auto">
            <table className="table table-sm">
              <thead>
                <tr>
                  <th>{t("topology.neighbour")}</th>
                  <th>{t("topology.match")}</th>
                  <th className="text-right">{t("topology.heard_from")}</th>
                  <th className="text-right">{t("topology.heard_by")}</th>
                  <th className="text-right">{t("common.snr_db")}</th>
                </tr>
              </thead>
              <tbody>
                {neighbours.slice(0, MAX_NEIGHBOURS).map((neighbour) => (
                  <tr key={neighbour.node.public_key}>
                    <td>
                      <Link
                        to={`/nodes/${neighbour.node.public_key}`}
                        className="link link-hover"
                      >
                        {nodeLabel(neighbour.node)}
                      </Link>
                    </td>
                    <td>
                      <PathStatusBadge status={neighbour.status} />
                    </td>
                    <td className="text-right">
                      {formatNumber(neighbour.received_count)}
                    </td>
                    <td className="text-right">
                      {formatNumber(neighbour.sent_count)}
                    </td>
                    <td className="text-right">
                      {neighbour.snr_avg?.toFixed(1) ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
