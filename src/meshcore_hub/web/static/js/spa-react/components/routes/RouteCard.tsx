import { Fragment, type SVGProps } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { RouteDetailStrip } from "@/components/charts/Charts";
import { FeatureLink, MemberRef, PacketRef } from "@/components/EntityLinks";
import {
  IconClock,
  IconEdit,
  IconNodes,
  IconPackets,
  IconPath,
  IconRuler,
  IconSatelliteDish,
  IconTrash,
  IconUser,
} from "@/components/icons";
import { PathHop } from "@/components/PathHop";
import type {
  MatchHop,
  RouteDetail,
  RouteHistory,
  RouteItem,
  RouteMatch,
} from "@/components/routes/types";
import { apiGet } from "@/utils/api";
import { useFormatDateTime } from "@/utils/format";
import { nodeUrl, routeUrl } from "@/utils/links";
import { qk } from "@/utils/queryKeys";
import {
  diagnosisText,
  qualityBadgeClass,
  qualityLabel,
  qualityOf,
} from "@/utils/routesHelpers";

type MatchEntry =
  | { kind: "hop"; hop: MatchHop }
  | { kind: "ellipsis"; hidden: number };

const PATH_MAX = 5;
const PATH_HEAD = 2;
const PATH_TAIL = 2;

function qualityDot(quality: string, enabled: boolean): string {
  if (!enabled) return "\u25CC";
  const dots: Record<string, string> = {
    clear: "\u25CF",
    marginal: "\u25CF",
    failing: "\u25CF",
    no_coverage: "\u25D0",
    unknown: "\u25D0",
  };
  return dots[quality] || "\u25D0";
}

function IconRouteFrom(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      className="h-5 w-5"
      {...props}
    >
      <circle cx="5" cy="12" r="2.5" strokeWidth={2} />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M7.5 12H21m0 0l-4-4m4 4l-4 4"
      />
    </svg>
  );
}

function IconRouteTo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      className="h-5 w-5"
      {...props}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M3 12h13.5m0 0l-4-4m4 4l-4 4"
      />
      <circle cx="19" cy="12" r="2.5" strokeWidth={2} />
    </svg>
  );
}

export function SummaryStrip({ routes }: { routes: RouteItem[] }) {
  const { t } = useTranslation();
  const counts = { clear: 0, marginal: 0, failing: 0, no_coverage: 0, disabled: 0 };
  for (const r of routes) {
    if (!r.enabled) {
      counts.disabled++;
      continue;
    }
    const q = qualityOf(r);
    if (q === "clear") counts.clear++;
    else if (q === "marginal") counts.marginal++;
    else if (q === "failing") counts.failing++;
    else counts.no_coverage++;
  }
  return (
    <div className="flex flex-wrap gap-4 mb-6 text-sm">
      <span className="flex items-center gap-1">
        <span className="text-success">{"\u25CF"}</span> {counts.clear}{" "}
        {t("routes.quality_clear")}
      </span>
      <span className="flex items-center gap-1">
        <span className="text-warning">{"\u25CF"}</span> {counts.marginal}{" "}
        {t("routes.quality_marginal")}
      </span>
      <span className="flex items-center gap-1">
        <span className="text-error">{"\u25CF"}</span> {counts.failing}{" "}
        {t("routes.quality_failing")}
      </span>
      <span className="flex items-center gap-1">
        <span className="text-info">{"\u25D0"}</span> {counts.no_coverage}{" "}
        {t("routes.quality_no_coverage")}
      </span>
      <span className="flex items-center gap-1 opacity-50">
        {"\u25CC"} {counts.disabled} {t("routes.disabled")}
      </span>
    </div>
  );
}

export function PathChips({ route }: { route: RouteItem }) {
  const nodes = route.route_nodes || [];
  const arrow = route.reversible !== false ? "\u2194" : "\u2192";
  const prefixLen = 2 * (route.match_width || 1);
  return (
    <div className="flex flex-wrap items-center gap-1 text-sm">
      {nodes.map((rn, i) => (
        <Fragment key={rn.node_id || rn.public_key || i}>
          {i > 0 && <span className="opacity-50">{arrow}</span>}
          <span className="badge badge-ghost badge-sm">
            <FeatureLink
              feature="nodes"
              to={rn.public_key ? nodeUrl(rn.public_key) : null}
            >
              {rn.name
                ? `${rn.name} (${rn.public_key?.slice(0, prefixLen)})`
                : rn.public_key?.slice(0, prefixLen) || rn.node_id?.slice(0, 8)}
            </FeatureLink>
          </span>
        </Fragment>
      ))}
    </div>
  );
}

export function StatsRow({ route }: { route: RouteItem }) {
  const { t } = useTranslation();
  const result = route.route_result;
  const matched = result?.matched_count ?? "?";
  const threshold = result?.threshold ?? "?";
  const degraded = result?.effective_clear ?? "?";
  const nodeCount = (route.route_nodes || []).length;
  const obsCount = (route.route_observers || []).length;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs opacity-60 mt-1">
      <span
        className="inline-flex items-center gap-1 tooltip tooltip-top"
        data-tip={t("routes.stats_matched_tip")}
      >
        <IconPackets className="h-3.5 w-3.5" />
        <span>
          {matched}/{threshold}
          {"-"}
          {degraded}
        </span>
      </span>
      <span
        className="inline-flex items-center gap-1 tooltip tooltip-top"
        data-tip={t("routes.stats_window_tip")}
      >
        <IconClock className="h-3.5 w-3.5" />
        <span>{route.window_hours}h</span>
      </span>
      <span
        className="inline-flex items-center gap-1 tooltip tooltip-top"
        data-tip={t("routes.stats_width_tip")}
      >
        <IconRuler className="h-3.5 w-3.5" />
        <span>{route.match_width}B</span>
      </span>
      <span
        className="inline-flex items-center gap-1 tooltip tooltip-top"
        data-tip={t("routes.stats_nodes_tip")}
      >
        <IconNodes className="h-3.5 w-3.5" />
        <span>{nodeCount}</span>
      </span>
      <span
        className="inline-flex items-center gap-1 tooltip tooltip-top"
        data-tip={t("routes.stats_span_tip")}
      >
        <IconPath className="h-3.5 w-3.5" />
        <span>{route.max_hop_span || "\u221E"}</span>
      </span>
      <span
        className="inline-flex items-center gap-1 tooltip tooltip-top"
        data-tip={t("routes.stats_length_tip")}
      >
        <IconRuler className="h-3.5 w-3.5" />
        <span>{route.max_path_length || "\u221E"}</span>
      </span>
      <span
        className="inline-flex items-center gap-1 tooltip tooltip-top"
        data-tip={t("routes.stats_observers_tip")}
      >
        <IconSatelliteDish className="h-3.5 w-3.5" />
        <span>{obsCount || "\u221E"}</span>
      </span>
    </div>
  );
}

function MatchRow({
  match,
  route,
}: {
  match: RouteMatch;
  route: RouteItem;
}) {
  const { t } = useTranslation();
  const { formatDateTime } = useFormatDateTime();
  const prefixLen = 2 * (route.match_width || 1);
  const pathLookup = new Map(
    (route.route_nodes || []).map((rn) => [
      (rn.expected_hash || "").toLowerCase(),
      rn,
    ]),
  );
  const hops = match.hops || [];
  const entries: MatchEntry[] = [];
  if (hops.length > PATH_MAX) {
    const hidden = hops.length - PATH_HEAD - PATH_TAIL;
    for (const h of hops.slice(0, PATH_HEAD)) entries.push({ kind: "hop", hop: h });
    entries.push({ kind: "ellipsis", hidden });
    for (const h of hops.slice(-PATH_TAIL)) entries.push({ kind: "hop", hop: h });
  } else {
    for (const h of hops) entries.push({ kind: "hop", hop: h });
  }

  return (
    <div className="flex flex-wrap items-center gap-0.5 text-xs pb-1 border-b border-base-300 last:border-0">
      {entries.map((entry, i) => {
        if (entry.kind === "ellipsis") {
          return (
            <Fragment key={i}>
              {i > 0 && <span className="opacity-30 mx-0.5">{"\u2192"}</span>}
              <span
                className="badge badge-ghost badge-sm cursor-help"
                title={t("packets.hops_hidden", { count: entry.hidden })}
              >
                {"\u2026"}
              </span>
            </Fragment>
          );
        }
        const hash = (entry.hop.node_hash || "").toLowerCase();
        const inPath = pathLookup.has(hash.slice(0, prefixLen));
        return (
          <Fragment key={i}>
            {i > 0 && <span className="opacity-30 mx-0.5">{"\u2192"}</span>}
            <PathHop
              hash={hash}
              className={inPath ? "badge-primary" : "badge-ghost opacity-50"}
            />
          </Fragment>
        );
      })}
      {match.received_at && (
        <span className="ml-auto opacity-70 whitespace-nowrap">
          <PacketRef hash={match.packet_hash}>
            {formatDateTime(match.received_at)}
          </PacketRef>
        </span>
      )}
    </div>
  );
}

/** Quality history bar. Its height is reserved even without data so the bar
 * lines up across cards and nothing shifts while history loads. */
export function HistoryStrip({ history }: { history: RouteHistory | undefined }) {
  const { t } = useTranslation();
  const historyData = history?.data ?? [];

  return (
    <div className="mt-2 min-w-0 min-h-[3.625rem]" data-testid="route-history">
      {history && <RouteDetailStrip data={history} />}
      {historyData.length > 0 && (
        <div className="flex text-xs opacity-70 mt-0.5 min-w-0">
          {historyData.map((d, i) => (
            <span key={d.date} className="flex-1 text-center min-w-0 truncate">
              {i === historyData.length - 1
                ? t("common.now")
                : new Date(`${d.date}T00:00:00Z`).toLocaleDateString(
                    undefined,
                    { day: "2-digit", month: "2-digit", timeZone: "UTC" },
                  )}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function RecentMatches({
  route,
  detail,
}: {
  route: RouteItem;
  detail: RouteDetail;
}) {
  const { t } = useTranslation();
  const matches = detail.recent_matches || [];
  if (matches.length === 0) return null;

  return (
    <div className="mt-2 text-sm">
      <strong className="opacity-70">{t("routes.recent_packets")}</strong>
      <div className="mt-2 space-y-2 overflow-hidden">
        {matches.map((m, i) => (
          <MatchRow
            key={`${m.packet_hash || "match"}-${i}`}
            match={m}
            route={route}
          />
        ))}
      </div>
    </div>
  );
}

export function QualityBadge({ route }: { route: RouteItem }) {
  const { t } = useTranslation();
  const quality = qualityOf(route);
  const tip = diagnosisText(route, t);
  return (
    <span
      className={`badge ${qualityBadgeClass(quality, route.enabled)} badge-sm ${
        tip ? "tooltip tooltip-left" : ""
      }`}
      data-tip={tip || undefined}
    >
      {qualityDot(quality, route.enabled)}{" "}
      {qualityLabel(quality, route.enabled, t)}
    </span>
  );
}

export function RouteOwner({ route }: { route: RouteItem }) {
  if (!route.created_by) return null;
  return (
    <div className="text-xs opacity-60 flex items-center gap-1 mt-1">
      <IconUser className="h-3 w-3" />
      <MemberRef profileId={route.owner?.profile_id}>
        {route.owner ? route.owner.name || route.owner.user_id : route.created_by}
      </MemberRef>
    </div>
  );
}

export function RouteActions({
  onEdit,
  onDelete,
}: {
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex gap-2 mt-auto pt-2">
      <button
        className="btn btn-xs btn-outline"
        data-testid="edit-route"
        onClick={onEdit}
      >
        <IconEdit className="h-3 w-3" /> {t("common.edit")}
      </button>
      <button
        className="btn btn-xs btn-outline btn-error"
        data-testid="delete-route"
        onClick={onDelete}
      >
        <IconTrash className="h-3 w-3" /> {t("common.delete")}
      </button>
    </div>
  );
}

export function useRouteHistory(id: string, days: number) {
  return useQuery({
    queryKey: qk.routes.history(id, days),
    queryFn: ({ signal }) =>
      apiGet<RouteHistory>(`/api/v1/routes/${id}/history`, { days }, { signal }),
  }).data;
}

export function RouteCard({
  route,
  canEdit,
  onEdit,
  onDelete,
}: {
  route: RouteItem;
  canEdit: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { data: detail } = useQuery({
    queryKey: qk.routes.detail(route.id),
    queryFn: ({ signal }) =>
      apiGet<RouteDetail>(`/api/v1/routes/${route.id}`, {}, { signal }),
  });
  const history = useRouteHistory(route.id, 6);

  return (
    <div
      className="card surface h-full min-w-0"
      data-testid="route-card"
      data-route-label={`${route.from_label} → ${route.to_label}`}
    >
      <div className="card-body overflow-hidden">
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <h2 className="card-title">
              <Link
                to={routeUrl(route.id)}
                className="link link-hover grid grid-cols-[auto_1fr] gap-x-2 items-center min-w-0"
              >
                <span className="flex items-center text-base-content/60">
                  <IconRouteFrom className="h-5 w-5" />
                </span>
                <span className="truncate" title={route.from_label || ""}>
                  {route.from_label}
                </span>
                <span className="flex items-center text-base-content/60">
                  <IconRouteTo className="h-5 w-5" />
                </span>
                <span className="truncate" title={route.to_label || ""}>
                  {route.to_label}
                </span>
              </Link>
            </h2>
          </div>
          <div className="flex-shrink-0">
            <QualityBadge route={route} />
          </div>
        </div>
        <HistoryStrip history={history} />
        {route.description && (
          <p className="grow-0 text-sm opacity-70 mt-1">{route.description}</p>
        )}
        <div className="mt-2">
          <PathChips route={route} />
        </div>
        <StatsRow route={route} />
        <RouteOwner route={route} />
        {detail ? (
          <RecentMatches route={route} detail={detail} />
        ) : (
          <div className="mt-4 pt-4 border-t border-base-300 flex justify-center">
            <span className="loading loading-spinner loading-sm opacity-50"></span>
          </div>
        )}
        {canEdit && <RouteActions onEdit={onEdit} onDelete={onDelete} />}
      </div>
    </div>
  );
}
