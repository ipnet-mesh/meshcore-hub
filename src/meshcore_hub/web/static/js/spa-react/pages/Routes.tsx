import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";

import { ErrorAlert, Loading } from "@/components/Alerts";
import { EmptyState } from "@/components/EmptyState";
import {
  FilterField,
  FilterForm,
  FilterToggle,
  autoSubmit,
} from "@/components/FilterForm";
import { IconPath, IconPlus } from "@/components/icons";
import { InstantSearch, useInstantSearch } from "@/components/InstantSearch";
import { NoMatches } from "@/components/NoMatches";
import { PageHeader } from "@/components/PageHeader";
import { RouteCard, SummaryStrip } from "@/components/routes/RouteCard";
import {
  VISIBILITY_ORDER,
  type RouteItem,
  type RouteListResponse,
} from "@/components/routes/types";
import { useRouteEditor } from "@/components/routes/useRouteEditor";
import { SectionGroup } from "@/components/SectionGroup";
import { hasRole } from "@/context/AppConfigContext";
import { useFilterPanel } from "@/hooks/useFilterPanel";
import { usePageTitle } from "@/hooks/usePageTitle";
import { apiGet } from "@/utils/api";
import { qk } from "@/utils/queryKeys";
import { qualityLabel, qualityOf } from "@/utils/routesHelpers";

/** Routes that are switched off have no health of their own. */
const DISABLED = "disabled";
const HEALTH = [
  "clear",
  "marginal",
  "failing",
  "no_coverage",
  "unknown",
  DISABLED,
];

export function RoutesPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const canManage = hasRole("admin") || hasRole("operator");
  const editor = useRouteEditor();
  const mine = searchParams.get("mine") === "true";
  const filterPanel = useFilterPanel(mine);
  const { search, setSearch, matches } = useInstantSearch();
  const health = searchParams.get("health") ?? "";
  usePageTitle("entities.routes");

  const {
    data: routesData,
    isLoading: loading,
    error: queryError,
  } = useQuery({
    queryKey: qk.routes.list({ mine }),
    queryFn: async ({ signal }) => {
      const data = await apiGet<RouteListResponse>(
        "/api/v1/routes",
        mine ? { mine: "true" } : {},
        { signal },
      );
      return data.items || [];
    },
  });
  const all = routesData ?? [];
  const routes = all.filter(
    (route) =>
      (!health || (route.enabled ? qualityOf(route) : DISABLED) === health) &&
      matches(
        route.from_label,
        route.to_label,
        route.description,
        ...(route.route_nodes ?? []).map((node) => node.name),
      ),
  );
  const setHealth = (value: string) =>
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set("health", value);
        else next.delete("health");
        return next;
      },
      { replace: true },
    );
  const error = queryError ? queryError.message : null;

  if (loading) return <Loading />;

  const groups = new Map<string, RouteItem[]>();
  for (const vis of VISIBILITY_ORDER) groups.set(vis, []);
  for (const r of routes) {
    const vis = r.visibility || "community";
    if (!groups.has(vis)) groups.set(vis, []);
    groups.get(vis)!.push(r);
  }

  return (
    <div className="overflow-x-hidden">
      <PageHeader title={t("entities.routes")} icon={IconPath} />

      <SummaryStrip routes={all} />

      {error && <ErrorAlert message={error} />}

      <div className="flex flex-wrap items-center mb-4 gap-2">
        {(all.length > 0 || mine) && (
          <>
            <InstantSearch value={search} onChange={setSearch} />
            <select
              className="select select-sm w-auto"
              aria-label={t("dashboard.route_health")}
              data-testid="route-health"
              value={health}
              onChange={(e) => setHealth(e.currentTarget.value)}
            >
              <option value="">{t("routes.all_health")}</option>
              {HEALTH.map((quality) => (
                <option key={quality} value={quality}>
                  {qualityLabel(quality, quality !== DISABLED, t)}
                </option>
              ))}
            </select>
          </>
        )}
        {canManage && (
          <div className="ml-auto flex items-center gap-2">
            <FilterToggle {...filterPanel} />
            <button
              className="btn btn-primary btn-sm"
              data-testid="add-route"
              onClick={editor.openAdd}
            >
              <IconPlus className="h-4 w-4" /> {t("routes.add_route")}
            </button>
          </div>
        )}
      </div>

      {filterPanel.open && canManage && (
        <div className="mb-4">
          <FilterForm basePath="/routes" keep={["search", "health"]}>
            <FilterField label={t("routes.filter_mine")}>
              <label className="label cursor-pointer justify-start gap-2 py-1">
                <input
                  type="checkbox"
                  name="mine"
                  value="true"
                  data-testid="routes-mine-toggle"
                  className="checkbox checkbox-sm"
                  key={`mine-${mine}`}
                  defaultChecked={mine}
                  onChange={autoSubmit}
                />
                <span className="text-sm">{t("routes.filter_mine")}</span>
              </label>
            </FilterField>
          </FilterForm>
        </div>
      )}

      {routes.length === 0 && (
        <EmptyState>
          <NoMatches basePath="/routes">
            {t("common.no_entity_found", {
              entity: t("entities.routes").toLowerCase(),
            })}
          </NoMatches>
        </EmptyState>
      )}

      {VISIBILITY_ORDER.map((vis) => {
        const group = (groups.get(vis) || []).slice().sort((a, b) => {
          const cmp = (a.from_label || "").localeCompare(b.from_label || "");
          return cmp !== 0
            ? cmp
            : (a.to_label || "").localeCompare(b.to_label || "");
        });
        if (group.length === 0) return null;
        return (
          <div key={vis}>
            <SectionGroup title={t(`routes.visibility_${vis}`)}>
              {group.map((r) => (
                <RouteCard
                  key={r.id}
                  route={r}
                  canEdit={editor.canEdit(r)}
                  onEdit={() => editor.openEdit(r)}
                  onDelete={() => editor.openDelete(r)}
                />
              ))}
            </SectionGroup>
          </div>
        );
      })}

      {editor.dialogs}
    </div>
  );
}
