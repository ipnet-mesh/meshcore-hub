import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router";

import { ErrorAlert, Loading } from "@/components/Alerts";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { NodeRef } from "@/components/EntityLinks";
import { IconPath } from "@/components/icons";
import { NotFoundState } from "@/components/NotFoundState";
import { PageHeader } from "@/components/PageHeader";
import {
  HistoryStrip,
  PathChips,
  QualityBadge,
  RecentMatches,
  RouteActions,
  RouteOwner,
  StatsRow,
  useRouteHistory,
} from "@/components/routes/RouteCard";
import type { RouteDetail } from "@/components/routes/types";
import { useRouteEditor } from "@/components/routes/useRouteEditor";
import { usePageTitle } from "@/hooks/usePageTitle";
import { apiGet } from "@/utils/api";
import { formatNumber } from "@/utils/format";
import { isNotFoundError } from "@/utils/packets";
import { qk } from "@/utils/queryKeys";
import { diagnosisText } from "@/utils/routesHelpers";

const HISTORY_DAYS = 7;

function RouteView({ route }: { route: RouteDetail }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const editor = useRouteEditor({
    onDeleted: () => navigate("/routes", { replace: true }),
  });
  const history = useRouteHistory(route.id, HISTORY_DAYS);
  const diagnosis = diagnosisText(route, t);
  const observers = route.route_observers ?? [];
  const contributors = route.contributing_observers ?? [];

  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card surface min-w-0">
          <div className="card-body">
            <div className="flex items-center justify-between gap-2">
              <h2 className="card-title">{t("dashboard.route_health")}</h2>
              <QualityBadge route={route} />
            </div>
            <HistoryStrip history={history} />
            {diagnosis && <p className="text-sm opacity-70">{diagnosis}</p>}
            <StatsRow route={route} />
            <RouteOwner route={route} />
            {editor.canEdit(route) && (
              <RouteActions
                onEdit={() => editor.openEdit(route)}
                onDelete={() => editor.openDelete(route)}
              />
            )}
          </div>
        </div>

        <div className="card surface min-w-0">
          <div className="card-body">
            <h2 className="card-title">{t("routes.path_label")}</h2>
            <div>
              <PathChips route={route} />
            </div>
            <h2 className="card-title mt-4">{t("common.observers")}</h2>
            {observers.length > 0 ? (
              <ul className="text-sm space-y-1">
                {observers.map((observer) =>
                  observer.public_key ? (
                    <li key={observer.public_key}>
                      <NodeRef
                        publicKey={observer.public_key}
                        name={observer.name}
                      />
                    </li>
                  ) : null,
                )}
              </ul>
            ) : (
              <p className="text-sm opacity-70">{t("routes.observers_all")}</p>
            )}
            {contributors.length > 0 && (
              <>
                <h3 className="text-sm font-semibold mt-2">
                  {t("routes.heard_by")}
                </h3>
                <ul className="text-sm space-y-1">
                  {contributors.map((observer) => (
                    <li key={observer.node_id}>
                      {observer.public_key ? (
                        <NodeRef
                          publicKey={observer.public_key}
                          name={observer.name}
                        />
                      ) : (
                        observer.name
                      )}{" "}
                      <span className="opacity-70">
                        ({formatNumber(observer.match_count)})
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      </div>

      {(route.recent_matches ?? []).length > 0 && (
        <div className="card surface mt-6">
          <div className="card-body">
            <RecentMatches route={route} detail={route} />
          </div>
        </div>
      )}
      {editor.dialogs}
    </>
  );
}

export function RouteDetailPage() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  usePageTitle("routes.detail_title");
  const { data: route, error } = useQuery({
    queryKey: qk.routes.detail(id),
    queryFn: ({ signal }) =>
      apiGet<RouteDetail>(`/api/v1/routes/${id}`, {}, { signal }),
  });
  const title = route
    ? `${route.from_label} ${route.reversible === false ? "→" : "↔"} ${route.to_label}`
    : t("routes.detail_title");

  return (
    <div data-testid="route-detail">
      <Breadcrumbs
        items={[
          { label: t("entities.home"), to: "/" },
          { label: t("entities.routes"), to: "/routes" },
          { label: title },
        ]}
      />
      <PageHeader title={title} icon={IconPath} />
      {route?.description && (
        <p className="opacity-70 mb-6">{route.description}</p>
      )}
      {route ? (
        <RouteView route={route} />
      ) : !error ? (
        <Loading />
      ) : isNotFoundError(error) ? (
        <NotFoundState message={t("routes.not_found")} />
      ) : (
        <ErrorAlert message={error.message} />
      )}
    </div>
  );
}
