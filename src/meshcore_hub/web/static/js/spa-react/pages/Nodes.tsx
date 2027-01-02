import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";

import { useAppConfig } from "@/context/AppConfigContext";
import { apiGet } from "@/utils/api";
import { qk } from "@/utils/queryKeys";
import { useFormatDateTime } from "@/utils/format";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useAutoRefresh } from "@/hooks/useAutoRefresh";
import { useFilterPanel } from "@/hooks/useFilterPanel";
import { Pagination } from "@/components/Pagination";
import { IconNodes } from "@/components/icons";
import {
  FilterForm,
  FilterField,
  FilterSearch,
  FilterSelect,
  OperatorSelect,
  autoSubmit,
} from "@/components/FilterForm";
import {
  SortableTableHeader,
  MobileSortSelect,
} from "@/components/SortableTable";
import { NodeDisplay, NodeLink } from "@/components/NodeDisplay";
import { CopyableValue } from "@/components/CopyableValue";
import { Loading } from "@/components/Alerts";
import { ActiveFilters } from "@/components/ActiveFilters";
import { NoMatches } from "@/components/NoMatches";
import { ListResults } from "@/components/ListResults";
import { ListToolbar } from "@/components/ListToolbar";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState, EmptyRow } from "@/components/EmptyState";

interface NodeTag {
  key: string;
  value: string | null;
}

interface NodeItem {
  public_key: string;
  name: string | null;
  adv_type: string | null;
  last_seen: string | null;
  iata?: string | null;
  tags: NodeTag[];
}

interface NodeListResponse {
  items: NodeItem[];
  total: number;
  limit: number;
  offset: number;
}

interface Profile {
  id: string;
  name: string | null;
  callsign: string | null;
  roles: string[];
  user_id?: string;
}

interface ProfileListResponse {
  items: Profile[];
  total: number;
}

function tagValue(tags: NodeTag[] | undefined, key: string): string | null {
  return tags?.find((tag) => tag.key === key)?.value ?? null;
}

const NODE_TYPES = ["chat", "repeater", "companion", "room", "sensor"];

export function Nodes() {
  const { t } = useTranslation();
  const config = useAppConfig();
  const [searchParams] = useSearchParams();
  const { formatDateTime, formatDateTimeShort } = useFormatDateTime();
  usePageTitle("entities.nodes");

  const search = searchParams.get("search") || "";
  const advType = searchParams.get("adv_type") || "";
  const adoptedBy = searchParams.get("adopted_by") || "";
  const pubkeyPrefix = searchParams.get("pubkey_prefix") || "";
  const observersOnly = searchParams.get("observer") === "true";
  const page = parseInt(searchParams.get("page") || "", 10) || 1;
  const limit = parseInt(searchParams.get("limit") || "", 10) || 20;
  const offset = (page - 1) * limit;
  const sort = searchParams.get("sort") || "last_seen";
  const order = searchParams.get("order") || "desc";

  const hasActiveFilters =
    search !== "" ||
    advType !== "" ||
    pubkeyPrefix !== "" ||
    observersOnly ||
    (config.oidc_enabled && adoptedBy !== "");

  const filterPanel = useFilterPanel(hasActiveFilters);

  const oidcEnabled = config.oidc_enabled;
  const operatorRole = config.role_names?.operator || "operator";

  const { paused, toggle, intervalSeconds, refetchInterval } =
    useAutoRefresh();

  const {
    data,
    isPlaceholderData,
    error: queryError,
  } = useQuery({
    placeholderData: keepPreviousData,
    queryKey: qk.nodes.list({
      limit,
      offset,
      search,
      advType,
      sort,
      order,
      adoptedBy,
      pubkeyPrefix,
      observersOnly,
      oidcEnabled,
      operatorRole,
    }),
    refetchInterval,
    queryFn: async ({ signal }) => {
      const apiParams: Record<string, unknown> = {
        limit,
        offset,
        search,
        adv_type: advType,
        sort,
        order,
      };
      if (adoptedBy) apiParams.adopted_by = adoptedBy;
      if (observersOnly) apiParams.observer = true;
      if (pubkeyPrefix) apiParams.pubkey_prefix = pubkeyPrefix;

      const fetches: Promise<unknown>[] = [
        apiGet<NodeListResponse>("/api/v1/nodes", apiParams, { signal }),
      ];
      if (oidcEnabled) {
        fetches.push(
          apiGet<ProfileListResponse>(
            "/api/v1/user/profiles",
            { limit: 500 },
            { signal },
          ),
        );
      }
      const results = await Promise.all(fetches);
      const nodeData = results[0] as NodeListResponse;
      const profs = oidcEnabled
        ? ((results[1] as ProfileListResponse)?.items || []).filter(
            (p) => p.roles && p.roles.includes(operatorRole),
          )
        : [];

      return {
        nodes: nodeData.items || [],
        total: nodeData.total || 0,
        profiles: profs,
      };
    },
  });
  const error = queryError ? queryError.message : null;

  const nodes = data?.nodes ?? [];
  const total = data?.total ?? null;
  const profiles = data?.profiles ?? [];

  const sortedProfiles = useMemo(
    () =>
      [...profiles].sort((a, b) => {
        const na = a.name || a.callsign || "";
        const nb = b.name || b.callsign || "";
        return na.localeCompare(nb);
      }),
    [profiles],
  );

  const operator = profiles.find(({ id }) => id === adoptedBy);

  const totalPages = total !== null ? Math.ceil(total / limit) : 0;
  const headerParams: Record<string, string> = {
    search,
    adv_type: advType,
    adopted_by: adoptedBy,
    pubkey_prefix: pubkeyPrefix,
    observer: observersOnly ? "true" : "",
    limit: String(limit),
  };

  const noEntity = t("common.no_entity_found", {
    entity: t("entities.nodes").toLowerCase(),
  });

  const mobileCards =
    nodes.length === 0 ? (
      <EmptyState>
        <NoMatches basePath="/nodes">{noEntity}</NoMatches>
      </EmptyState>
    ) : (
      nodes.map((node) => {
        const displayName = tagValue(node.tags, "name") || node.name;
        const tagDescription = tagValue(node.tags, "description");
        const lastSeen = node.last_seen
          ? formatDateTimeShort(node.last_seen)
          : "-";
        return (
          <Link
            key={node.public_key}
            to={`/nodes/${node.public_key}`}
            className="card surface surface-interactive block"
          >
            <div className="card-body p-3">
              <div className="flex items-center justify-between gap-2">
                <NodeDisplay
                  name={displayName}
                  description={tagDescription}
                  publicKey={node.public_key}
                  advType={node.adv_type}
                  iata={node.iata}
                  size="sm"
                />
                <div className="text-right flex-shrink-0">
                  <div className="text-xs opacity-60">{lastSeen}</div>
                </div>
              </div>
            </div>
          </Link>
        );
      })
    );

  const tableRows =
    nodes.length === 0 ? (
      <EmptyRow colSpan={3}>
        <NoMatches basePath="/nodes">{noEntity}</NoMatches>
      </EmptyRow>
    ) : (
      nodes.map((node) => {
        const displayName = tagValue(node.tags, "name") || node.name;
        const tagDescription = tagValue(node.tags, "description");
        const lastSeen = node.last_seen ? formatDateTime(node.last_seen) : "-";
        return (
          <tr key={node.public_key} className="hover" data-testid="list-row">
            <td>
              <NodeLink
                name={displayName}
                description={tagDescription}
                publicKey={node.public_key}
                advType={node.adv_type}
                iata={node.iata}
                size="base"
              />
            </td>
            <td>
              <CopyableValue value={node.public_key} />
            </td>
            <td className="text-sm whitespace-nowrap">{lastSeen}</td>
          </tr>
        );
      })
    );

  return (
    <div>
      <PageHeader title={t("entities.nodes")} icon={IconNodes} />

      <ListToolbar
        total={total}
        error={error}
        autoRefresh={{ paused, onToggle: toggle, intervalSeconds }}
        filterToggle={filterPanel}
        feedHref={
          (config.features ?? {}).feeds !== false ? "/feeds/nodes.xml" : undefined
        }
      />

      {filterPanel.open && (
        <div className="mb-4">
          <FilterForm basePath="/nodes">
            <FilterSearch value={search} />
            <FilterField label={t("common.type")}>
              <FilterSelect
                name="adv_type"
                defaultValue={advType}
                onChange={autoSubmit}
                options={[
                  { value: "", label: t("common.all_types") },
                  ...NODE_TYPES.map((type) => ({
                    value: type,
                    label: t(`node_types.${type}`),
                  })),
                ]}
              />
            </FilterField>
            <FilterField label={t("nodes.filter_key_prefix")}>
              <input
                type="text"
                name="pubkey_prefix"
                defaultValue={pubkeyPrefix}
                placeholder="A1FA"
                pattern="[0-9A-Fa-f]{1,64}"
                className="input input-sm w-32 font-mono"
              />
            </FilterField>
            <FilterField label={t("common.filter_observer_label")}>
              <label className="label cursor-pointer justify-start gap-2 py-1">
                <input
                  type="checkbox"
                  name="observer"
                  value="true"
                  className="checkbox checkbox-sm"
                  data-testid="observers-only"
                  defaultChecked={observersOnly}
                  onChange={autoSubmit}
                />
                <span className="text-sm">{t("nodes.observers_only")}</span>
              </label>
            </FilterField>
            {oidcEnabled && sortedProfiles.length > 0 && (
              <FilterField
                label={t("common.filter_operator_label")}
                className="max-w-56"
              >
                <OperatorSelect
                  name="adopted_by"
                  defaultValue={adoptedBy}
                  onChange={autoSubmit}
                  profiles={sortedProfiles}
                />
              </FilterField>
            )}
          </FilterForm>
        </div>
      )}

      <ActiveFilters
        basePath="/nodes"
        filters={[
          { param: "search", label: t("common.search"), value: search },
          {
            param: "adv_type",
            label: t("common.type"),
            value: NODE_TYPES.includes(advType)
              ? t(`node_types.${advType}`)
              : advType,
          },
          {
            param: "pubkey_prefix",
            label: t("nodes.filter_key_prefix"),
            value: pubkeyPrefix,
          },
          {
            param: "observer",
            label: t("common.filter_observer_label"),
            value: observersOnly && t("nodes.observers_only"),
          },
          {
            param: "adopted_by",
            label: t("common.filter_operator_label"),
            value: operator?.name || operator?.callsign || adoptedBy,
          },
        ]}
      />

      {!data ? (
        !error && <Loading />
      ) : (
        <ListResults stale={isPlaceholderData}>
          <MobileSortSelect
            currentSort={sort}
            currentOrder={order}
            basePath="/nodes"
            params={headerParams}
            options={[
              { value: "last_seen:desc", label: t("nodes.sort.last_seen_newest") },
              { value: "last_seen:asc", label: t("nodes.sort.last_seen_oldest") },
              { value: "name:asc", label: t("nodes.sort.name_az") },
              { value: "name:desc", label: t("nodes.sort.name_za") },
              { value: "public_key:asc", label: t("nodes.sort.key_asc") },
              { value: "public_key:desc", label: t("nodes.sort.key_desc") },
            ]}
          />

          <div className="lg:hidden space-y-3">{mobileCards}</div>

          <div className="hidden lg:block overflow-x-auto surface">
            <table className="table">
              <thead>
                <tr>
                  <SortableTableHeader
                    label={t("entities.node")}
                    sortKey="name"
                    currentSort={sort}
                    currentOrder={order}
                    basePath="/nodes"
                    params={headerParams}
                  />
                  <SortableTableHeader
                    label={t("common.public_key")}
                    sortKey="public_key"
                    currentSort={sort}
                    currentOrder={order}
                    basePath="/nodes"
                    params={headerParams}
                  />
                  <SortableTableHeader
                    label={t("common.last_seen")}
                    sortKey="last_seen"
                    currentSort={sort}
                    currentOrder={order}
                    basePath="/nodes"
                    params={headerParams}
                  />
                </tr>
              </thead>
              <tbody>{tableRows}</tbody>
            </table>
          </div>

          <Pagination
            page={page}
            totalPages={totalPages}
            total={total}
            basePath="/nodes"
            params={{
              search,
              adv_type: advType,
              adopted_by: adoptedBy,
              pubkey_prefix: pubkeyPrefix,
              observer: observersOnly ? "true" : "",
              limit: String(limit),
              sort,
              order,
            }}
          />
        </ListResults>
      )}
    </div>
  );
}
