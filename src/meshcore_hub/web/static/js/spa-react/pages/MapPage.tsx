import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import type { TFunction } from "i18next";
import { MapContainer, Marker, Popup, TileLayer, useMap } from "react-leaflet";
import type { MarkerCluster } from "leaflet.markercluster";
import {
  divIcon,
  latLngBounds,
  type DivIcon,
  type LayerGroup,
  type Map as LeafletMap,
  type Marker as LeafletMarker,
} from "leaflet";
import "leaflet/dist/leaflet.css";

import { useAppConfig } from "@/context/AppConfigContext";
import { useFilterPanel } from "@/hooks/useFilterPanel";
import { usePageTitle } from "@/hooks/usePageTitle";
import { apiGet } from "@/utils/api";
import { qk } from "@/utils/queryKeys";
import { formatNumber, formatRelativeTime, typeEmoji } from "@/utils/format";
import {
  getDistanceKm,
  getNodesWithinRadius,
  getAnchorPoint,
  normalizeType,
  type LatLng,
} from "@/utils/mapMath";
import { FilterToggle, OperatorSelect } from "@/components/FilterForm";
import { ErrorAlert, Loading } from "@/components/Alerts";
import { MemberRef } from "@/components/EntityLinks";
import { MarkerClusterGroup } from "@/components/MarkerClusterGroup";
import { TopologyLayer } from "@/components/TopologyLayer";
import { PageHeader } from "@/components/PageHeader";
import {
  SNR_BAND_COLORS,
  type SnrBand,
  type TopologyLinks,
} from "@/utils/topology";
import { IconMap } from "@/components/icons";

const MAX_BOUNDS_RADIUS_KM = 20;
/** Zoom level from which every node has its own marker. */
const UNCLUSTERED_ZOOM = 15;
const LINK_PERIODS = [1, 7, 30];
const LINK_MIN_PACKETS = [1, 3, 10, 50];
const DEFAULT_LINK_DAYS = 7;
const DEFAULT_LINK_MIN_PACKETS = 3;
const SNR_BANDS: SnrBand[] = ["strong", "fair", "weak", "unknown"];

// The plugin's types target Leaflet 2; see MarkerClusterGroup.
type ClusterGroup = LayerGroup & {
  zoomToShowLayer(layer: LeafletMarker, callback: () => void): void;
};

interface MapNodeOwner {
  name: string;
  callsign: string | null;
  profile_id?: string | null;
}

interface MapNode {
  public_key: string;
  name: string | null;
  adv_type: string | null;
  lat: number;
  lon: number;
  last_seen: string | null;
  is_adopted?: boolean;
  role: string | null;
  owner: MapNodeOwner | null;
}

interface Profile {
  id: string;
  name: string | null;
  callsign: string | null;
  roles: string[] | null;
}

interface MapDebug {
  total_nodes: number;
  nodes_with_coords: number;
  error: string | null;
}

interface MapData {
  nodes: MapNode[];
  center: LatLng | null;
  adopted_center: LatLng | null;
  debug: MapDebug | null;
  profiles: Profile[];
}

function escapeHtml(str: string | null | undefined): string {
  if (!str) return "";
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function getBoundsPadding(): [number, number] {
  if (window.innerWidth < 480) return [50, 50];
  if (window.innerWidth < 768) return [75, 75];
  return [100, 100];
}

function getTypeDisplay(node: MapNode, t: TFunction): string {
  const type = normalizeType(node.adv_type);
  if (type === "chat") return t("node_types.chat");
  if (type === "repeater") return t("node_types.repeater");
  if (type === "room") return t("node_types.room");
  return type
    ? type.charAt(0).toUpperCase() + type.slice(1)
    : t("node_types.unknown");
}

function createNodeIcon(
  node: MapNode,
  oidcEnabled: boolean,
  showLabels: boolean,
): DivIcon {
  const displayName = node.name || "";
  const relativeTime = formatRelativeTime(node.last_seen);
  const timeDisplay = relativeTime ? " (" + relativeTime + ")" : "";

  const iconHtml =
    oidcEnabled && node.is_adopted
      ? '<div style="width: 12px; height: 12px; background: var(--color-marker-infra); border: 2px solid var(--color-marker-infra-border); border-radius: 50%; box-shadow: 0 0 4px rgba(59,130,246,0.6), 0 1px 2px rgba(0,0,0,0.5);"></div>'
      : '<div style="width: 12px; height: 12px; background: var(--color-marker-public); border: 2px solid var(--color-marker-public-border); border-radius: 50%; box-shadow: 0 0 4px rgba(34,197,94,0.6), 0 1px 2px rgba(0,0,0,0.5);"></div>';

  if (!showLabels) {
    return divIcon({
      className: "custom-div-icon",
      html: '<div class="map-marker">' + iconHtml + "</div>",
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    });
  }

  return divIcon({
    className: "custom-div-icon",
    html:
      '<div class="map-marker" style="display: flex; flex-direction: column; align-items: center; gap: 2px;">' +
      iconHtml +
      '<span class="map-label" style="font-size: 10px; font-weight: bold; color: #fff; background: rgba(0,0,0,0.5); padding: 1px 4px; border-radius: 3px; white-space: nowrap; text-align: center;">' +
      escapeHtml(displayName) +
      escapeHtml(timeDisplay) +
      "</span>" +
      "</div>",
    iconSize: [120, 50],
    iconAnchor: [60, 12],
  });
}

function createClusterIcon(cluster: MarkerCluster): DivIcon {
  const count = cluster.getChildCount();
  const size = count >= 1000 ? 48 : count >= 100 ? 42 : count >= 10 ? 36 : 30;
  return divIcon({
    className: "custom-div-icon",
    html:
      '<div class="map-cluster" style="width: ' +
      size +
      "px; height: " +
      size +
      'px;"><span data-testid="cluster-count">' +
      formatNumber(count) +
      "</span></div>",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function NodePopup({
  node,
  oidcEnabled,
}: {
  node: MapNode;
  oidcEnabled: boolean;
}) {
  const { t } = useTranslation();
  const typeDisplay = getTypeDisplay(node, t);
  const nodeTypeEmoji = typeEmoji(node.adv_type);
  const unknownLabel = t("node_types.unknown");
  const showInfra = oidcEnabled && typeof node.is_adopted !== "undefined";

  return (
    <div className="p-2">
      <h3 className="font-bold text-lg mb-2">
        {nodeTypeEmoji} {node.name || unknownLabel}
        {showInfra && (
          <span
            style={{
              display: "inline-block",
              width: "10px",
              height: "10px",
              background: node.is_adopted
                ? "var(--color-marker-infra)"
                : "var(--color-marker-public)",
              border: `2px solid ${
                node.is_adopted
                  ? "var(--color-marker-infra-border)"
                  : "var(--color-marker-public-border)"
              }`,
              borderRadius: "50%",
              verticalAlign: "middle",
            }}
            title={node.is_adopted ? t("map.infrastructure") : t("map.public")}
          />
        )}
      </h3>
      <div className="text-sm grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        <div className="opacity-70">{t("common.type")}</div>
        <div>{typeDisplay}</div>
        {node.role && (
          <>
            <div className="opacity-70">{t("map.role")}</div>
            <div>
              <span className="badge badge-xs badge-ghost">{node.role}</span>
            </div>
          </>
        )}
        {node.owner && (
          <>
            <div className="opacity-70">{t("map.owner")}</div>
            <div>
              <MemberRef profileId={node.owner.profile_id}>
                {node.owner.callsign
                  ? `${node.owner.name} (${node.owner.callsign})`
                  : node.owner.name}
              </MemberRef>
            </div>
          </>
        )}
        <div className="opacity-70">{t("common.key")}</div>
        <div>
          <code className="text-xs">{node.public_key.substring(0, 16)}...</code>
        </div>
        <div className="opacity-70">{t("common.location")}</div>
        <div>
          {node.lat.toFixed(4)}, {node.lon.toFixed(4)}
        </div>
        {node.last_seen && (
          <>
            <div className="opacity-70">{t("common.last_seen_label")}</div>
            <div>{node.last_seen.substring(0, 19).replace("T", " ")}</div>
          </>
        )}
      </div>
      <Link
        to={`/nodes/${encodeURIComponent(node.public_key)}`}
        className="btn btn-outline btn-xs mt-3"
      >
        {t("common.view_details")}
      </Link>
    </div>
  );
}

function fitInitialBounds(
  map: LeafletMap,
  data: MapData,
  oidcEnabled: boolean,
): void {
  const allNodes = data.nodes || [];
  const padding = getBoundsPadding();
  if (oidcEnabled) {
    const adoptedNodes = allNodes.filter((n) => n.is_adopted);
    if (adoptedNodes.length > 0) {
      map.fitBounds(
        latLngBounds(adoptedNodes.map((n) => [n.lat, n.lon])),
        { padding },
      );
      return;
    }
  }
  if (allNodes.length === 0) return;
  const anchor = getAnchorPoint(
    allNodes,
    oidcEnabled ? data.adopted_center : null,
  );
  const nearbyNodes = getNodesWithinRadius(
    allNodes,
    anchor.lat,
    anchor.lon,
    MAX_BOUNDS_RADIUS_KM,
  );
  const nodesToFit = nearbyNodes.length > 0 ? nearbyNodes : allNodes;
  map.fitBounds(
    latLngBounds(nodesToFit.map((n) => [n.lat, n.lon])),
    { padding },
  );
}

function MapController({
  mapData,
  filteredNodes,
  category,
  oidcEnabled,
  hasFocus,
}: {
  mapData: MapData;
  filteredNodes: MapNode[];
  category: string;
  oidcEnabled: boolean;
  /** A single node is being shown, so leave the view to `NodeFocus`. */
  hasFocus: boolean;
}) {
  const map = useMap();
  const initialFitRef = useRef(false);

  useEffect(() => {
    if (!mapData) return;
    if (hasFocus) {
      initialFitRef.current = true;
      return;
    }
    if (!initialFitRef.current) {
      initialFitRef.current = true;
      fitInitialBounds(map, mapData, oidcEnabled);
      return;
    }
    if (filteredNodes.length > 0) {
      let nodesToFit = filteredNodes;
      if (category !== "infra") {
        const anchor = getAnchorPoint(filteredNodes, mapData.adopted_center);
        const nearbyNodes = getNodesWithinRadius(
          filteredNodes,
          anchor.lat,
          anchor.lon,
          MAX_BOUNDS_RADIUS_KM,
        );
        if (nearbyNodes.length > 0) nodesToFit = nearbyNodes;
      }
      map.fitBounds(
        latLngBounds(nodesToFit.map((n) => [n.lat, n.lon])),
        { padding: getBoundsPadding() },
      );
    } else {
      const center = mapData.center;
      if (center && (center.lat !== 0 || center.lon !== 0)) {
        map.setView([center.lat, center.lon], 10);
      }
    }
  }, [map, mapData, filteredNodes, category, oidcEnabled, hasFocus]);

  return null;
}

/** Centre on one node and open its popup. */
function NodeFocus({
  node,
  markers,
  clusters,
}: {
  node: MapNode;
  markers: RefObject<Map<string, LeafletMarker>>;
  clusters: RefObject<LayerGroup | null>;
}) {
  const map = useMap();
  const { public_key: publicKey, lat, lon } = node;

  useEffect(() => {
    map.setView([lat, lon], UNCLUSTERED_ZOOM, { animate: false });
    // Markers join the cluster group just after they are rendered.
    const timer = setTimeout(() => {
      const marker = markers.current.get(publicKey);
      const group = clusters.current as ClusterGroup | null;
      if (!marker || !group?.hasLayer(marker)) return;
      group.zoomToShowLayer(marker, () => marker.openPopup());
    });
    return () => clearTimeout(timer);
  }, [map, publicKey, lat, lon, markers, clusters]);

  return null;
}

/** Map settings live in the address, so that a view can be shared. */
function useMapParams() {
  const [searchParams, setSearchParams] = useSearchParams();
  const update = (name: string, value: string) =>
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(name, value);
        else next.delete(name);
        // Changing what is shown ends the focus on one node.
        next.delete("node");
        return next;
      },
      { replace: true },
    );
  const oneOf = (name: string, allowed: number[], fallback: number) => {
    const value = Number(searchParams.get(name));
    return allowed.includes(value) ? value : fallback;
  };
  return {
    focusKey: searchParams.get("node")?.toLowerCase() ?? "",
    category: searchParams.get("show") ?? "",
    typeFilter: searchParams.get("type") ?? "",
    operatorFilter: searchParams.get("adopted_by") ?? "",
    showLabels: searchParams.get("labels") === "true",
    showLinks: searchParams.get("links") === "true",
    linkDays: oneOf("days", LINK_PERIODS, DEFAULT_LINK_DAYS),
    linkMinPackets: oneOf(
      "min_packets",
      LINK_MIN_PACKETS,
      DEFAULT_LINK_MIN_PACKETS,
    ),
    update,
    clear: () => setSearchParams({}, { replace: true }),
  };
}

export function MapPage() {
  const { t } = useTranslation();
  const config = useAppConfig();
  usePageTitle("entities.map");

  const oidcEnabled = config.oidc_enabled;
  const operatorRole = config.role_names?.operator || "operator";

  const {
    focusKey,
    category,
    typeFilter,
    operatorFilter,
    showLabels,
    showLinks: linksRequested,
    linkDays,
    linkMinPackets,
    update,
    clear: clearFilters,
  } = useMapParams();
  const topologyEnabled = config.features?.topology !== false;
  const showLinks = topologyEnabled && linksRequested;
  const filterPanel = useFilterPanel(
    category !== "" ||
      typeFilter !== "" ||
      operatorFilter !== "" ||
      showLabels ||
      showLinks,
  );
  const markerRefs = useRef(new Map<string, LeafletMarker>());
  const clusterRef = useRef<LayerGroup | null>(null);

  const mapQuery = useQuery({
    queryKey: qk.map.data({ adopted_by: operatorFilter || undefined }),
    queryFn: ({ signal }) => {
      const params: Record<string, unknown> = {};
      if (operatorFilter) params.adopted_by = operatorFilter;
      return apiGet<MapData>("/map/data", params, { signal });
    },
  });
  const linkParams = { days: linkDays, min_packets: linkMinPackets };
  const linksQuery = useQuery({
    queryKey: qk.topology.links(linkParams),
    queryFn: ({ signal }) =>
      apiGet<TopologyLinks>("/api/v1/topology/links", linkParams, { signal }),
    enabled: showLinks,
  });
  const links = showLinks ? linksQuery.data : undefined;
  const mapData = mapQuery.data ?? null;
  const loading = mapQuery.isLoading;
  const error = mapQuery.error
    ? mapQuery.error.message || t("common.failed_to_load_page")
    : null;

  const operatorProfiles = useMemo(
    () =>
      (mapData?.profiles || [])
        .filter((p) => p.roles && p.roles.includes(operatorRole))
        .sort((a, b) => {
          const na = a.name || a.callsign || "";
          const nb = b.name || b.callsign || "";
          return na.localeCompare(nb);
        }),
    [mapData, operatorRole],
  );

  const allNodes = useMemo(() => mapData?.nodes ?? [], [mapData]);

  const filteredNodes = useMemo(
    () =>
      allNodes.filter((node) => {
        if (category === "infra" && !node.is_adopted) return false;
        if (typeFilter && normalizeType(node.adv_type) !== typeFilter)
          return false;
        return true;
      }),
    [allNodes, category, typeFilter],
  );

  const focusNode = filteredNodes.find((n) => n.public_key === focusKey);

  const markers = useMemo(
    () =>
      filteredNodes.map((node) => (
        <Marker
          key={node.public_key}
          ref={(marker) => {
            if (marker) markerRefs.current.set(node.public_key, marker);
            else markerRefs.current.delete(node.public_key);
          }}
          position={[node.lat, node.lon]}
          icon={createNodeIcon(node, oidcEnabled, showLabels)}
        >
          <Popup>
            <NodePopup node={node} oidcEnabled={oidcEnabled} />
          </Popup>
        </Marker>
      )),
    [filteredNodes, oidcEnabled, showLabels],
  );

  const debug = mapData?.debug ?? null;
  const nodeCount = allNodes.length;
  const filteredCount = filteredNodes.length;
  let countBadgeText: string;
  if (debug?.error) {
    countBadgeText = "Error: " + debug.error;
  } else if (debug && debug.total_nodes === 0) {
    countBadgeText = t("common.no_entity_in_database", {
      entity: t("entities.nodes").toLowerCase(),
    });
  } else if (debug && debug.nodes_with_coords === 0) {
    countBadgeText = t("map.nodes_none_have_coordinates", {
      count: formatNumber(debug.total_nodes),
    });
  } else if (filteredCount === nodeCount) {
    countBadgeText = t("map.nodes_on_map", {
      count: formatNumber(nodeCount),
    });
  } else {
    countBadgeText = t("common.total", { count: formatNumber(nodeCount) });
  }
  const showFilteredBadge = filteredCount !== nodeCount;

  if (loading) return <Loading />;
  if (error) return <ErrorAlert message={error} />;

  return (
    <div>
      <PageHeader title={t("entities.map")} icon={IconMap}>
        <span className="badge badge-lg">{countBadgeText}</span>
        {showFilteredBadge && (
          <span className="badge badge-lg badge-ghost">
            {t("common.shown", { count: formatNumber(filteredCount) })}
          </span>
        )}
        <FilterToggle {...filterPanel} />
      </PageHeader>

      {focusKey && !focusNode && (
        <div className="alert alert-warning mb-4">
          {t("map.node_not_on_map")}
        </div>
      )}

      {filterPanel.open && (
        <div className="flex gap-4 flex-wrap items-end mb-6">
          <div className="fieldset">
            <label className="fieldset-label">{t("common.show")}</label>
            <select
              className="select select-sm"
              value={category}
              onChange={(e) => update("show", e.currentTarget.value)}
            >
              <option value="">
                {t("common.all_entity", { entity: t("entities.nodes") })}
              </option>
              {oidcEnabled && (
                <option value="infra">{t("map.infrastructure_only")}</option>
              )}
            </select>
          </div>
          <div className="fieldset">
            <label className="fieldset-label">{t("common.node_type")}</label>
            <select
              className="select select-sm"
              value={typeFilter}
              onChange={(e) => update("type", e.currentTarget.value)}
            >
              <option value="">{t("common.all_types")}</option>
              <option value="chat">{t("node_types.chat")}</option>
              <option value="repeater">{t("node_types.repeater")}</option>
              <option value="companion">{t("node_types.companion")}</option>
              <option value="room">{t("node_types.room")}</option>
              <option value="sensor">{t("node_types.sensor")}</option>
            </select>
          </div>
          {oidcEnabled && operatorProfiles.length > 0 && (
            <div className="fieldset">
              <label className="fieldset-label">
                {t("common.filter_operator_label")}
              </label>
              <OperatorSelect
                value={operatorFilter}
                onChange={(e) => update("adopted_by", e.currentTarget.value)}
                profiles={operatorProfiles}
              />
            </div>
          )}
          <div className="fieldset">
            <label className="fieldset-label cursor-pointer gap-2">
              <span>{t("map.show_labels")}</span>
              <input
                type="checkbox"
                className="checkbox checkbox-sm"
                checked={showLabels}
                onChange={(e) =>
                  update("labels", e.currentTarget.checked ? "true" : "")
                }
              />
            </label>
          </div>
          {topologyEnabled && (
            <div className="fieldset">
              <label className="fieldset-label cursor-pointer gap-2">
                <span>{t("map.show_links")}</span>
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  data-testid="show-links"
                  checked={showLinks}
                  onChange={(e) =>
                    update("links", e.currentTarget.checked ? "true" : "")
                  }
                />
              </label>
            </div>
          )}
          {topologyEnabled && showLinks && (
            <>
              <div className="fieldset">
                <label className="fieldset-label" htmlFor="link-days">
                  {t("topology.period")}
                </label>
                <select
                  id="link-days"
                  className="select select-sm"
                  value={linkDays}
                  onChange={(e) => update("days", e.currentTarget.value)}
                >
                  {LINK_PERIODS.map((days) => (
                    <option key={days} value={days}>
                      {t("topology.days_short", { count: days })}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fieldset">
                <label className="fieldset-label" htmlFor="link-min-packets">
                  {t("map.min_packets")}
                </label>
                <select
                  id="link-min-packets"
                  className="select select-sm"
                  value={linkMinPackets}
                  onChange={(e) =>
                    update("min_packets", e.currentTarget.value)
                  }
                >
                  {LINK_MIN_PACKETS.map((count) => (
                    <option key={count} value={count}>
                      {count}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
          <button className="btn btn-ghost btn-sm" onClick={clearFilters}>
            {t("common.clear_filters")}
          </button>
        </div>
      )}

      {showLinks && linksQuery.error && (
        <ErrorAlert message={linksQuery.error.message} />
      )}

      <div className="card surface">
        <div className="card-body p-2">
          <div
            className={`isolate rounded-field overflow-hidden ${showLabels ? "show-labels" : ""}`}
            style={{ height: "calc(100vh - 300px)", minHeight: "400px" }}
          >
            <MapContainer
              center={[0, 0]}
              zoom={2}
              style={{ height: "100%", width: "100%" }}
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              <MarkerClusterGroup
                ref={clusterRef}
                showCoverageOnHover={false}
                spiderfyOnMaxZoom
                zoomToBoundsOnClick
                disableClusteringAtZoom={UNCLUSTERED_ZOOM}
                maxClusterRadius={60}
                iconCreateFunction={createClusterIcon}
              >
                {markers}
              </MarkerClusterGroup>
              {links && (
                <TopologyLayer links={links.items} nodes={filteredNodes} />
              )}
              {mapData && (
                <MapController
                  mapData={mapData}
                  filteredNodes={filteredNodes}
                  category={category}
                  oidcEnabled={oidcEnabled}
                  hasFocus={focusNode !== undefined}
                />
              )}
              {focusNode && (
                <NodeFocus
                  node={focusNode}
                  markers={markerRefs}
                  clusters={clusterRef}
                />
              )}
            </MapContainer>
          </div>
        </div>
      </div>

      {oidcEnabled && (
        <div className="mt-4 flex flex-wrap gap-4 items-center text-sm">
          <span className="opacity-70">{t("map.legend")}</span>
          <div className="flex items-center gap-1">
            <div
              style={{
                width: "10px",
                height: "10px",
                background: "var(--color-marker-infra)",
                border: "2px solid var(--color-marker-infra-border)",
                borderRadius: "50%",
              }}
            />
            <span>{t("map.infrastructure")}</span>
          </div>
          <div className="flex items-center gap-1">
            <div
              style={{
                width: "10px",
                height: "10px",
                background: "var(--color-marker-public)",
                border: "2px solid var(--color-marker-public-border)",
                borderRadius: "50%",
              }}
            />
            <span>{t("map.public")}</span>
          </div>
        </div>
      )}

      {links && (
        <div
          className="mt-4 flex flex-wrap gap-4 items-center text-sm"
          data-testid="links-legend"
        >
          <span className="opacity-70">{t("map.links_legend")}</span>
          {SNR_BANDS.map((band) => (
            <div key={band} className="flex items-center gap-1">
              <div
                style={{
                  width: "18px",
                  height: "4px",
                  background: SNR_BAND_COLORS[band],
                }}
              />
              <span>{t(`map.snr_${band}`)}</span>
            </div>
          ))}
          <span className="opacity-70">{t("map.links_dashed")}</span>
          {links.hidden_count > 0 && (
            <span data-testid="links-hidden">
              {t("map.links_hidden", {
                count: formatNumber(links.hidden_count),
              })}
            </span>
          )}
        </div>
      )}

      <div className="mt-2 text-sm opacity-70">
        <p>{t("map.gps_description")}</p>
      </div>
    </div>
  );
}
