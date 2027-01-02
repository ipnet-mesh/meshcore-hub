import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { useAppConfig } from "@/context/AppConfigContext";
import { apiGet } from "@/utils/api";
import { qk } from "@/utils/queryKeys";
import { useFormatDateTime } from "@/utils/format";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useObserverFilter } from "@/hooks/useObserverFilter";
import { useAutoRefresh } from "@/hooks/useAutoRefresh";
import { useDateRange } from "@/hooks/useDateRange";
import { useFilterPanel } from "@/hooks/useFilterPanel";
import { IconAdvertisements } from "@/components/icons";
import { Pagination } from "@/components/Pagination";
import {
  FilterForm,
  FilterField,
  FilterSelect,
  OperatorSelect,
  autoSubmit,
  submitOnEnter,
} from "@/components/FilterForm";
import { MobileSortSelect, SortableTableHeader } from "@/components/SortableTable";
import { NodeDisplay } from "@/components/NodeDisplay";
import { CopyableValue } from "@/components/CopyableValue";
import {
  ObserverFilter,
  ObserverList,
} from "@/components/ObserverBadges";
import { RouteTypeBadge } from "@/components/RouteTypeBadge";
import { Loading } from "@/components/Alerts";
import { NodeKeyRef } from "@/components/EntityLinks";
import { ActiveFilters } from "@/components/ActiveFilters";
import { DateRangeField } from "@/components/DateRangeField";
import { NoMatches } from "@/components/NoMatches";
import { LinkRow } from "@/components/LinkRow";
import { ListResults } from "@/components/ListResults";
import { ListToolbar } from "@/components/ListToolbar";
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

interface Advertisement {
  public_key: string;
  name?: string | null;
  node_name?: string | null;
  node_tag_name?: string | null;
  node_tag_description?: string | null;
  adv_type?: string | null;
  route_type?: string | null;
  received_at: string;
  packet_hash?: string | null;
  observed_by?: string | null;
  observers?: ObserverInfo[];
}

interface OperatorProfile {
  id: string;
  user_id: string;
  name?: string | null;
  callsign?: string | null;
  roles: string[];
}

interface ListResponse<T> {
  items?: T[];
  total?: number;
}

/** What the page shows until asked otherwise. */
const DEFAULT_ROUTE_TYPE = "flood,transport_flood";

export function Advertisements() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const config = useAppConfig();
  const { formatDateTime, formatDateTimeShort } = useFormatDateTime();
  usePageTitle("entities.advertisements");

  const search = searchParams.get("search") ?? "";
  const adoptedBy = searchParams.get("adopted_by") ?? "";
  const publicKey = searchParams.get("public_key") ?? "";
  const packetHash = searchParams.get("packet_hash") ?? "";
  const dateRange = useDateRange();
  const routeType = searchParams.get("route_type") ?? DEFAULT_ROUTE_TYPE;
  const page = parseInt(searchParams.get("page") ?? "", 10) || 1;
  const limit = parseInt(searchParams.get("limit") ?? "", 10) || 20;
  const sort = searchParams.get("sort") ?? "time";
  const order = searchParams.get("order") ?? "desc";
  const offset = (page - 1) * limit;

  const features = config.features ?? {};
  const packetsEnabled = features.packets !== false;

  const observerFilter = useObserverFilter("/advertisements");
  const { observedBy } = observerFilter;
  const filterPanel = useFilterPanel(
    search !== "" ||
      (config.oidc_enabled && adoptedBy !== "") ||
      routeType !== DEFAULT_ROUTE_TYPE ||
      dateRange.active,
  );

  const { paused, toggle, intervalSeconds, refetchInterval } =
    useAutoRefresh();

  const { data, error: queryError, isPlaceholderData } = useQuery({
    placeholderData: keepPreviousData,
    queryKey: qk.advertisements.list({
      limit,
      offset,
      range: dateRange.range,
      search,
      sort,
      order,
      routeType,
      adoptedBy,
      publicKey,
      packetHash,
      oidcEnabled: config.oidc_enabled,
      operatorRole: config.role_names?.operator || "operator",
      observedBy,
    }),
    enabled: observerFilter.ready,
    refetchInterval,
    queryFn: async ({ signal }) => {
      const profilesData = config.oidc_enabled
        ? await apiGet<ListResponse<OperatorProfile>>(
            "/api/v1/user/profiles",
            { limit: 500 },
            { signal },
          )
        : null;

      const operatorRole = config.role_names?.operator || "operator";
      const operators = (profilesData?.items ?? [])
        .filter((p) => p.roles?.includes(operatorRole))
        .sort((a, b) =>
          (a.name || a.callsign || "").localeCompare(
            b.name || b.callsign || "",
          ),
        );

      const apiParams: Record<string, unknown> = {
        limit,
        offset,
        ...dateRange.toApi(),
        search,
        sort,
        order,
        route_type: routeType,
      };
      if (observedBy) apiParams.observed_by = observedBy;
      if (adoptedBy) apiParams.adopted_by = adoptedBy;
      if (publicKey) apiParams.public_key = publicKey;
      if (packetHash) apiParams.packet_hash = packetHash;

      const adData = await apiGet<ListResponse<Advertisement>>(
        "/api/v1/advertisements",
        apiParams,
        { signal },
      );
      return {
        items: adData.items ?? [],
        total: adData.total ?? 0,
        operators,
      };
    },
  });
  const error = queryError ? queryError.message : null;

  const items = data?.items ?? null;
  const total = data?.total ?? null;
  const operators = data?.operators ?? [];

  const totalPages = total !== null ? Math.ceil(total / limit) : 0;
  const headerParams = {
    search,
    adopted_by: adoptedBy,
    route_type: routeType,
    ...dateRange.params,
    public_key: publicKey,
    packet_hash: packetHash,
    observed_by: observerFilter.param,
    limit: String(limit),
  };
  const paginationParams = { ...headerParams, sort, order };
  const emptyMessage = t("common.no_entity_found", {
    entity: t("entities.advertisements").toLowerCase(),
  });

  const renderReceivers = (ad: Advertisement, variant: "mobile" | "desktop") => {
    if (ad.observers && ad.observers.length >= 1) {
      return <ObserverList observers={ad.observers} />;
    }
    if (ad.observed_by) {
      return (
        <span className={`opacity-50 ${variant === "mobile" ? "text-xs" : ""}`}>
          {"\u{1F4E1}"}
        </span>
      );
    }
    return variant === "desktop" ? <span className="opacity-50">-</span> : null;
  };

  const routeTypeOptions = [
    {
      value: DEFAULT_ROUTE_TYPE,
      label: t("advertisements.route_type_flood"),
    },
    { value: "all", label: t("advertisements.route_type_all") },
    { value: "direct", label: t("advertisements.route_type_direct") },
  ];
  const operator = operators.find(({ id }) => id === adoptedBy);

  return (
    <>
      <PageHeader title={t("entities.advertisements")} icon={IconAdvertisements} />

      <ListToolbar
        total={total}
        error={error}
        autoRefresh={{ paused, onToggle: toggle, intervalSeconds }}
        filterToggle={filterPanel}
        feedHref={features.feeds !== false ? "/feeds/adverts.xml" : undefined}
      />

      {filterPanel.open && (
        <div className="mb-4">
          <FilterForm
            basePath="/advertisements"
            keep={["public_key", "packet_hash"]}
          >
            <FilterField label={t("common.search")}>
              <input
                type="text"
                name="search"
                key={`search-${search}`}
                defaultValue={search}
                placeholder={t("common.search_placeholder")}
                className="input input-sm w-80"
                onKeyDown={submitOnEnter}
              />
            </FilterField>
            <FilterField
              label={t("advertisements.filter_route_type_label")}
              className="max-w-48"
            >
              <FilterSelect
                name="route_type"
                key={`route_type-${routeType}`}
                defaultValue={routeType}
                onChange={autoSubmit}
                options={routeTypeOptions}
              />
            </FilterField>
            <DateRangeField range={dateRange.range} />
            {config.oidc_enabled && operators.length > 0 && (
              <FilterField
                label={t("common.filter_operator_label")}
                className="max-w-56"
              >
                <OperatorSelect
                  name="adopted_by"
                  key={`adopted_by-${adoptedBy}`}
                  defaultValue={adoptedBy}
                  onChange={autoSubmit}
                  profiles={operators}
                />
              </FilterField>
            )}
          </FilterForm>
        </div>
      )}

      <ObserverFilter {...observerFilter.filter} />
      <ActiveFilters
        basePath="/advertisements"
        filters={[
          { param: "search", label: t("common.search"), value: search },
          {
            param: "route_type",
            label: t("advertisements.filter_route_type_label"),
            value:
              routeType !== DEFAULT_ROUTE_TYPE &&
              (routeTypeOptions.find(({ value }) => value === routeType)
                ?.label ??
                routeType),
          },
          dateRange.filter,
          {
            param: "adopted_by",
            label: t("common.filter_operator_label"),
            value: operator?.name || operator?.callsign || adoptedBy,
          },
          {
            param: "public_key",
            label: t("entities.node"),
            value: <NodeKeyRef publicKey={publicKey} />,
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
            basePath="/advertisements"
            params={headerParams}
            options={[
              { value: "time:desc", label: t("advertisements.sort.newest") },
              { value: "time:asc", label: t("advertisements.sort.oldest") },
              {
                value: "node_name:asc",
                label: t("advertisements.sort.node_az"),
              },
              {
                value: "node_name:desc",
                label: t("advertisements.sort.node_za"),
              },
              {
                value: "public_key:asc",
                label: t("advertisements.sort.key_asc"),
              },
              {
                value: "public_key:desc",
                label: t("advertisements.sort.key_desc"),
              },
            ]}
          />

          <div className="lg:hidden space-y-3">
            {items.length === 0 ? (
              <EmptyState>
                <NoMatches basePath="/advertisements">
                  {emptyMessage}
                </NoMatches>
              </EmptyState>
            ) : (
              items.map((ad, idx) => {
                const adName =
                  ad.node_tag_name || ad.node_name || ad.name || null;
                const detailUrl =
                  packetsEnabled && ad.packet_hash
                    ? `/packets/hash/${ad.packet_hash}`
                    : null;
                return (
                  <LinkRow
                    as="div"
                    key={`${ad.public_key}-${ad.received_at}-${idx}`}
                    className="card surface"
                    to={detailUrl}
                  >
                    <div className="card-body p-3">
                      <div className="flex items-center justify-between gap-2">
                        <Link
                          to={`/nodes/${ad.public_key}`}
                          className="min-w-0"
                        >
                          <NodeDisplay
                            name={adName}
                            description={ad.node_tag_description ?? null}
                            publicKey={ad.public_key}
                            advType={ad.adv_type ?? null}
                            size="sm"
                          />
                        </Link>
                        <div className="text-right flex-shrink-0">
                          <div className="text-xs opacity-60">
                            <PacketTime to={detailUrl}>
                              {formatDateTimeShort(ad.received_at)}
                            </PacketTime>
                          </div>
                          <div className="flex items-center justify-end gap-1">
                            <RouteTypeBadge
                              routeType={ad.route_type ?? null}
                            />
                            {renderReceivers(ad, "mobile")}
                          </div>
                        </div>
                      </div>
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
                    label={t("entities.node")}
                    sortKey="node_name"
                    currentSort={sort}
                    currentOrder={order}
                    basePath="/advertisements"
                    params={headerParams}
                  />
                  <SortableTableHeader
                    label={t("common.public_key")}
                    sortKey="public_key"
                    currentSort={sort}
                    currentOrder={order}
                    basePath="/advertisements"
                    params={headerParams}
                  />
                  <th>{t("advertisements.col_route_type")}</th>
                  <SortableTableHeader
                    label={t("common.time")}
                    sortKey="time"
                    currentSort={sort}
                    currentOrder={order}
                    basePath="/advertisements"
                    params={headerParams}
                  />
                  <th>{t("common.observers")}</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <EmptyRow colSpan={5}>
                    <NoMatches basePath="/advertisements">
                      {emptyMessage}
                    </NoMatches>
                  </EmptyRow>
                ) : (
                  items.map((ad, idx) => {
                    const adName =
                      ad.node_tag_name || ad.node_name || ad.name || null;
                    const detailUrl =
                      packetsEnabled && ad.packet_hash
                        ? `/packets/hash/${ad.packet_hash}`
                        : null;
                    return (
                      <LinkRow
                        key={`${ad.public_key}-${ad.received_at}-${idx}`}
                        data-testid="list-row"
                        to={detailUrl}
                      >
                        <td>
                          <Link
                            to={`/nodes/${ad.public_key}`}
                            className="link link-hover"
                          >
                            <NodeDisplay
                              name={adName}
                              description={ad.node_tag_description ?? null}
                              publicKey={ad.public_key}
                              advType={ad.adv_type ?? null}
                              size="base"
                            />
                          </Link>
                        </td>
                        <td>
                          <CopyableValue value={ad.public_key} />
                        </td>
                        <td>
                          <RouteTypeBadge routeType={ad.route_type ?? null} />
                        </td>
                        <td className="text-sm whitespace-nowrap">
                          <PacketTime to={detailUrl}>
                            {formatDateTime(ad.received_at)}
                          </PacketTime>
                        </td>
                        <td>{renderReceivers(ad, "desktop")}</td>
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
            basePath="/advertisements"
            params={paginationParams}
          />
        </ListResults>
      )}
    </>
  );
}
