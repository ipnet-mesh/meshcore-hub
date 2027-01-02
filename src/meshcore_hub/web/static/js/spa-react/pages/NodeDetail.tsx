import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { MapContainer, Marker, TileLayer, useMap } from "react-leaflet";
import { divIcon, point as leafletPoint } from "leaflet";
import "leaflet/dist/leaflet.css";
import { ErrorAlert, Loading, SuccessAlert } from "@/components/Alerts";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { FeatureLink, PacketRef } from "@/components/EntityLinks";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { CopyableValue } from "@/components/CopyableValue";
import { IconEdit, IconNodes, IconPlus, IconTrash } from "@/components/icons";
import { MeshQrCode } from "@/components/MeshQrCode";
import { RelayActivity } from "@/components/RelayActivity";
import { NodeLinks, NodeMessages, NodeRoutes } from "@/components/NodeRelated";
import { Modal } from "@/components/Modal";
import { NotFoundState } from "@/components/NotFoundState";
import { hasRole, useAppConfig } from "@/context/AppConfigContext";
import { usePageTitle } from "@/hooks/usePageTitle";
import { apiDelete, apiGet, apiPost, apiPut, isAbortError } from "@/utils/api";
import { mapUrl } from "@/utils/links";
import { qk, invalidate } from "@/utils/queryKeys";
import { typeEmoji, truncateKey, useFormatDateTime } from "@/utils/format";

interface NodeTag {
  key: string;
  value: string | null;
  value_type: string | null;
}

interface AdoptionInfo {
  user_id: string;
  name: string | null;
  profile_id: string;
}

interface NodeDetailData {
  public_key: string;
  name: string | null;
  adv_type: string | null;
  lat: number | null;
  lon: number | null;
  first_seen: string | null;
  last_seen: string | null;
  tags: NodeTag[] | null;
  adopted_by: AdoptionInfo | null;
  is_observer?: boolean;
}

interface AdvertisementItem {
  received_at: string | null;
  adv_type: string | null;
  observed_by: string | null;
  observer_name: string | null;
  observer_tag_name: string | null;
  packet_hash?: string | null;
}

interface AdvertisementListResponse {
  items: AdvertisementItem[];
}

interface PrefixMatches {
  items: { public_key: string }[];
  total: number;
}

interface FlashState {
  type: "success" | "error";
  message: string;
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function OffsetCenter({ lat, lon }: { lat: number; lon: number }) {
  const map = useMap();
  useEffect(() => {
    map.setView([lat, lon], 14);
    const point = map.latLngToContainerPoint([lat, lon]);
    const size = map.getSize();
    const newPoint = leafletPoint(point.x + size.x * 0.17, point.y);
    const newLatLng = map.containerPointToLatLng(newPoint);
    map.setView(newLatLng, 14, { animate: false });
  }, [map, lat, lon]);
  return null;
}

export function NodeDetailPage() {
  const { t } = useTranslation();
  const config = useAppConfig();
  const navigate = useNavigate();
  const { publicKey: publicKeyParam } = useParams();
  const [searchParams] = useSearchParams();
  const { formatDateTime } = useFormatDateTime();
  usePageTitle("entities.node_detail");

  const publicKey = publicKeyParam ?? "";
  const isFullKey = publicKey.length === 64;
  const flashMessage = searchParams.get("message") || "";
  const flashError = searchParams.get("error") || "";

  const queryClient = useQueryClient();
  const [flash, setFlash] = useState<FlashState | null>(null);
  const [prefixNotFound, setPrefixNotFound] = useState(false);
  const [prefixError, setPrefixError] = useState<string | null>(null);

  const [addKey, setAddKey] = useState("");
  const [addValue, setAddValue] = useState("");
  const [addType, setAddType] = useState("string");
  const [addError, setAddError] = useState("");

  const [editTag, setEditTag] = useState<NodeTag | null>(null);
  const [editValue, setEditValue] = useState("");
  const [editType, setEditType] = useState("string");
  const [editError, setEditError] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  const [deleteKey, setDeleteKey] = useState<string | null>(null);
  const [deleteSaving, setDeleteSaving] = useState(false);
  const [confirmRelease, setConfirmRelease] = useState(false);

  useEffect(() => {
    if (!publicKey || isFullKey) return;
    const ac = new AbortController();
    (async () => {
      try {
        const { items, total } = await apiGet<PrefixMatches>(
          "/api/v1/nodes",
          { pubkey_prefix: publicKey, limit: 1 },
          { signal: ac.signal },
        );
        if (total === 0) {
          setPrefixNotFound(true);
          return;
        }
        navigate(
          total === 1
            ? `/nodes/${items[0].public_key}`
            : `/nodes?pubkey_prefix=${encodeURIComponent(publicKey)}`,
          { replace: true },
        );
      } catch (e) {
        if (isAbortError(e)) return;
        setPrefixError(errorMessage(e));
      }
    })();
    return () => ac.abort();
  }, [publicKey, isFullKey, navigate]);

  const nodeQuery = useQuery({
    queryKey: qk.nodes.detail(publicKey),
    queryFn: ({ signal }) =>
      apiGet<NodeDetailData | null>(
        `/api/v1/nodes/${publicKey}`,
        {},
        { signal },
      ),
    enabled: isFullKey,
  });
  const advertisementsQuery = useQuery({
    queryKey: qk.advertisements.list({ public_key: publicKey, limit: 10 }),
    queryFn: ({ signal }) =>
      apiGet<AdvertisementListResponse>(
        "/api/v1/advertisements",
        { public_key: publicKey, limit: 10 },
        { signal },
      ),
    enabled: isFullKey,
  });

  const node = nodeQuery.data ?? null;
  const advertisements = advertisementsQuery.data?.items ?? [];
  const nodeErrorMsg = nodeQuery.error ? errorMessage(nodeQuery.error) : null;
  const notFound =
    prefixNotFound ||
    (nodeErrorMsg?.includes("404") ?? false) ||
    (isFullKey && !nodeQuery.isPending && nodeQuery.data === null);
  const error =
    prefixError ||
    (nodeErrorMsg && !nodeErrorMsg.includes("404") ? nodeErrorMsg : null);
  const loading = isFullKey ? nodeQuery.isLoading : !prefixNotFound && !prefixError;

  const adoptMutation = useMutation({
    mutationFn: (key: string) =>
      apiPost("/api/v1/adoptions", { public_key: key }),
    onSuccess: () => invalidate.adoptions(queryClient),
  });
  const releaseMutation = useMutation({
    mutationFn: (key: string) => apiDelete(`/api/v1/adoptions/${key}`),
    onSuccess: () => invalidate.adoptions(queryClient),
  });

  let lat: number | null = node?.lat ?? null;
  let lon: number | null = node?.lon ?? null;
  if (node) {
    for (const tag of node.tags || []) {
      if (tag.key === "lat" && !lat) lat = parseFloat(tag.value ?? "");
      if (tag.key === "lon" && !lon) lon = parseFloat(tag.value ?? "");
    }
  }
  const hasCoords =
    lat != null &&
    lon != null &&
    !Number.isNaN(lat) &&
    !Number.isNaN(lon) &&
    !(lat === 0 && lon === 0);

  const tagName = node?.tags?.find((tag) => tag.key === "name")?.value ?? null;
  const tagDescription =
    node?.tags?.find((tag) => tag.key === "description")?.value ?? null;
  const displayName = tagName || node?.name || t("common.unnamed_node");
  const emoji = typeEmoji(node?.adv_type ?? null);

  const nodeMapIcon = useMemo(
    () =>
      divIcon({
        html:
          '<span style="font-size: 32px; text-shadow: 0 0 3px #1a237e, 0 0 6px #1a237e, 0 1px 2px rgba(0,0,0,0.7);">' +
          emoji +
          "</span>",
        className: "",
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      }),
    [emoji],
  );

  const qrUrl = useMemo(() => {
    if (!node) return "";
    const typeMap: Record<string, number> = {
      chat: 1,
      repeater: 2,
      room: 3,
      companion: 1,
      sensor: 4,
    };
    const typeNum = typeMap[(node.adv_type || "").toLowerCase()] || 1;
    return (
      "meshcore://contact/add?name=" +
      encodeURIComponent(displayName) +
      "&public_key=" +
      node.public_key +
      "&type=" +
      typeNum
    );
  }, [node, displayName]);

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), 3000);
    return () => clearTimeout(timer);
  }, [flash]);

  const showFlash = (type: "success" | "error", message: string) => {
    setFlash({ type, message });
  };

  const invalidateNodeData = () => {
    invalidate.nodeTags(queryClient);
  };

  const validateTagValue = (value: string, type: string): string | null => {
    if (!value || !type) return null;
    if (type === "number" && isNaN(Number(value))) {
      return t("common.validation_invalid_number");
    }
    if (type === "boolean") {
      const normalized = value.toLowerCase().trim();
      if (!["true", "false", "yes", "no", "1", "0"].includes(normalized)) {
        return t("common.validation_invalid_boolean");
      }
    }
    return null;
  };

  const handleAdopt = async () => {
    if (!node) return;
    try {
      await adoptMutation.mutateAsync(node.public_key);
      navigate(
        `/nodes/${node.public_key}?message=${encodeURIComponent(t("nodes.adopt_success"))}`,
        { replace: true },
      );
    } catch (e) {
      navigate(
        `/nodes/${node.public_key}?error=${encodeURIComponent(errorMessage(e))}`,
        { replace: true },
      );
    }
  };

  const handleRelease = async () => {
    if (!node) return;
    setConfirmRelease(false);
    try {
      await releaseMutation.mutateAsync(node.public_key);
      navigate(
        `/nodes/${node.public_key}?message=${encodeURIComponent(t("nodes.release_success"))}`,
        { replace: true },
      );
    } catch (e) {
      navigate(
        `/nodes/${node.public_key}?error=${encodeURIComponent(errorMessage(e))}`,
        { replace: true },
      );
    }
  };

  const handleAddTag = async (e: FormEvent) => {
    e.preventDefault();
    if (!node) return;
    const validationError = validateTagValue(addValue, addType);
    if (validationError) {
      setAddError(validationError);
      return;
    }
    setAddError("");
    try {
      await apiPost(`/api/v1/nodes/${node.public_key}/tags`, {
        key: addKey,
        value: addValue,
        value_type: addType,
      });
      setAddKey("");
      setAddValue("");
      setAddType("string");
      showFlash(
        "success",
        t("common.entity_added_success", { entity: t("entities.tag") }),
      );
      invalidateNodeData();
    } catch (e) {
      showFlash("error", errorMessage(e));
    }
  };

  const openEditTag = (tag: NodeTag) => {
    setEditTag(tag);
    setEditValue(tag.value ?? "");
    setEditType(tag.value_type || "string");
    setEditError("");
  };

  const handleEditTag = async (e: FormEvent) => {
    e.preventDefault();
    if (!node || !editTag) return;
    const validationError = validateTagValue(editValue, editType);
    if (validationError) {
      setEditError(validationError);
      return;
    }
    setEditError("");
    setEditSaving(true);
    try {
      await apiPut(
        `/api/v1/nodes/${node.public_key}/tags/${encodeURIComponent(editTag.key)}`,
        { value: editValue, value_type: editType },
      );
      setEditTag(null);
      showFlash(
        "success",
        t("common.entity_updated_success", { entity: t("entities.tag") }),
      );
      invalidateNodeData();
    } catch (e) {
      setEditError(errorMessage(e));
    } finally {
      setEditSaving(false);
    }
  };

  const handleDeleteTag = async () => {
    if (!node || deleteKey === null) return;
    setDeleteSaving(true);
    try {
      await apiDelete(
        `/api/v1/nodes/${node.public_key}/tags/${encodeURIComponent(deleteKey)}`,
      );
      setDeleteKey(null);
      showFlash(
        "success",
        t("common.entity_deleted_success", { entity: t("entities.tag") }),
      );
      invalidateNodeData();
    } catch (e) {
      setDeleteKey(null);
      showFlash("error", errorMessage(e));
    } finally {
      setDeleteSaving(false);
    }
  };

  if (!node) {
    if (notFound) {
      return (
        <>
          <Breadcrumbs
            items={[
              { label: t("entities.home"), to: "/" },
              { label: t("entities.nodes"), to: "/nodes" },
              { label: t("common.page_not_found") },
            ]}
          />
          <NotFoundState
            message={t("common.entity_not_found_details", {
              entity: t("entities.node"),
              details: publicKey,
            })}
          />
          <Link to="/nodes" className="btn btn-primary mt-4">
            {t("common.view_entity", { entity: t("entities.nodes") })}
          </Link>
        </>
      );
    }
    if (error) {
      return <ErrorAlert message={error} />;
    }
    return <Loading />;
  }

  const canEditTags =
    config.oidc_enabled &&
    !!config.user &&
    (hasRole("admin") ||
      (hasRole("operator") && node.adopted_by?.user_id === config.user.sub));

  const isOperator = hasRole("operator");
  const isAdmin = hasRole("admin");

  let adoptionCard: ReactNode = null;
  if (config.oidc_enabled && config.user) {
    if (node.adopted_by) {
      const adoptedBy = node.adopted_by;
      const ownerName = adoptedBy.name || adoptedBy.user_id;
      const canRelease =
        (isOperator || isAdmin) &&
        (adoptedBy.user_id === config.user.sub || isAdmin);
      adoptionCard = (
        <div className="card surface h-full" data-testid="adoption-card">
          <div className="card-body">
            <h2 className="card-title">{t("nodes.ownership")}</h2>
            <div className="flex items-center justify-between">
              <p className="text-sm opacity-70">
                {t("nodes.adopted_by_prefix")}{" "}
                <Link
                  to={`/profile/${adoptedBy.profile_id}`}
                  data-testid="adoption-owner"
                  className="link link-hover text-primary"
                >
                  {ownerName}
                </Link>
              </p>
              {canRelease && (
                <button
                  data-testid="release-button"
                  className="btn btn-sm btn-outline btn-error"
                  onClick={() => setConfirmRelease(true)}
                >
                  {t("nodes.release")}
                </button>
              )}
            </div>
          </div>
        </div>
      );
    } else if (isOperator || isAdmin) {
      adoptionCard = (
        <div className="card surface h-full" data-testid="adoption-card">
          <div className="card-body">
            <h2 className="card-title">{t("nodes.ownership")}</h2>
            <p className="text-sm opacity-70">{t("nodes.not_adopted")}</p>
            <div className="mt-2">
              <button
                data-testid="adopt-button"
                className="btn btn-sm btn-primary"
                onClick={handleAdopt}
              >
                {t("nodes.adopt")}
              </button>
            </div>
          </div>
        </div>
      );
    }
  }

  const publicKeyCard = (
    <div className="card surface">
      <div className="card-body">
        <div>
          <h3 className="font-semibold opacity-70 mb-2">
            {t("common.public_key")}
          </h3>
          <CopyableValue value={node.public_key} variant="block" />
        </div>
        <div className="flex flex-wrap gap-x-8 gap-y-2 mt-4 text-sm">
          <div>
            <span className="opacity-70">{t("common.first_seen_label")}</span>{" "}
            {formatDateTime(node.first_seen)}
          </div>
          <div>
            <span className="opacity-70">{t("common.last_seen_label")}</span>{" "}
            {formatDateTime(node.last_seen)}
          </div>
          {hasCoords && (
            <div>
              <span className="opacity-70">{t("common.location")}:</span>{" "}
              <FeatureLink
                feature="map"
                to={mapUrl({ node: node.public_key })}
                title={t("nodes.show_on_map")}
              >
                {lat}, {lon}
              </FeatureLink>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  const tags = node.tags || [];

  const tagsTable = canEditTags ? (
    tags.length > 0 ? (
      <div className="overflow-x-auto">
        <table className="table table-sm w-full">
          <thead>
            <tr>
              <th>{t("common.key")}</th>
              <th>{t("common.value")}</th>
              <th className="hidden sm:table-cell">{t("common.type")}</th>
              <th className="w-16">{t("common.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {tags.map((tag) => (
              <tr key={tag.key} data-testid="tag-row" data-tag-key={tag.key}>
                <td className="font-mono min-w-0 truncate max-w-[8rem]">
                  {tag.key}
                </td>
                <td className="min-w-0 truncate max-w-[12rem]">
                  {tag.value || ""}
                </td>
                <td className="hidden sm:table-cell opacity-70">
                  {tag.value_type || "string"}
                </td>
                <td>
                  <div className="flex gap-1">
                    <button
                      data-testid="tag-edit"
                      className="btn btn-xs btn-ghost"
                      onClick={() => openEditTag(tag)}
                    >
                      <IconEdit className="h-4 w-4" />
                    </button>
                    <button
                      data-testid="tag-delete"
                      className="btn btn-xs btn-ghost"
                      onClick={() => setDeleteKey(tag.key)}
                    >
                      <IconTrash className="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : (
      <p className="opacity-70">
        {t("common.no_entity_defined", {
          entity: t("entities.tags").toLowerCase(),
        })}
      </p>
    )
  ) : tags.length > 0 ? (
    <div className="overflow-x-auto">
      <table className="table table-sm w-full">
        <thead>
          <tr>
            <th>{t("common.key")}</th>
            <th>{t("common.value")}</th>
            <th>{t("common.type")}</th>
          </tr>
        </thead>
        <tbody>
          {tags.map((tag) => (
            <tr key={tag.key}>
              <td className="font-mono">{tag.key}</td>
              <td>{tag.value || ""}</td>
              <td className="opacity-70">{tag.value_type || "string"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p className="opacity-70">
      {t("common.no_entity_defined", {
        entity: t("entities.tags").toLowerCase(),
      })}
    </p>
  );

  return (
    <>
      <Breadcrumbs
        items={[
          { label: t("entities.home"), to: "/" },
          { label: t("entities.nodes"), to: "/nodes" },
          { label: tagName || node.name || truncateKey(node.public_key) },
        ]}
      />

      <div className="flex items-start gap-4 mb-6">
        <span
          className="text-6xl flex-shrink-0"
          title={node.adv_type || t("node_types.unknown")}
        >
          {emoji}
        </span>
        <div className="flex-1 min-w-0">
          <h1 className="text-3xl font-bold flex items-center gap-2">
            <IconNodes className="h-8 w-8" />
            {displayName}
          </h1>
          {tagDescription && (
            <p className="opacity-70 mt-2">{tagDescription}</p>
          )}
        </div>
      </div>

      {flashMessage ? (
        <SuccessAlert message={flashMessage} />
      ) : flashError ? (
        <ErrorAlert message={flashError} />
      ) : null}

      {flash &&
        (flash.type === "success" ? (
          <SuccessAlert message={flash.message} />
        ) : (
          <ErrorAlert message={flash.message} />
        ))}

      {hasCoords && lat != null && lon != null ? (
        <div
          className="relative isolate rounded-box overflow-hidden mb-6 border border-hairline"
          style={{ height: 180 }}
          data-testid="node-mini-map"
        >
          <div className="absolute inset-0 z-0">
            <MapContainer
              center={[lat, lon]}
              zoom={14}
              zoomControl={false}
              dragging={false}
              scrollWheelZoom={false}
              doubleClickZoom={false}
              boxZoom={false}
              keyboard={false}
              attributionControl={false}
              style={{ height: "100%", width: "100%" }}
            >
              <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              <Marker position={[lat, lon]} icon={nodeMapIcon} />
              <OffsetCenter lat={lat} lon={lon} />
            </MapContainer>
          </div>
          <div className="relative z-20 h-full p-3 flex items-center justify-end">
            <MeshQrCode
              value={qrUrl}
              className="bg-white p-2 rounded-box shadow-lg"
              data-testid="contact-qr"
            />
          </div>
        </div>
      ) : (
        <div className="card surface mb-6">
          <div className="card-body flex-row items-center gap-4">
            <MeshQrCode value={qrUrl} data-testid="contact-qr" />
            <p className="text-sm opacity-70">{t("nodes.scan_to_add")}</p>
          </div>
        </div>
      )}

      {adoptionCard ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
          {publicKeyCard}
          {adoptionCard}
        </div>
      ) : (
        <div className="mb-6">{publicKeyCard}</div>
      )}

      <NodeLinks
        publicKey={node.public_key}
        isObserver={node.is_observer === true}
        onMap={hasCoords}
      />

      {config.features?.topology !== false && (
        <RelayActivity publicKey={node.public_key} />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card surface">
          <div className="card-body">
            <h2 className="card-title">
              {t("common.recent_entity", {
                entity: t("entities.advertisements"),
              })}
            </h2>
            {advertisements.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="table table-sm w-full">
                  <thead>
                    <tr>
                      <th>{t("common.time")}</th>
                      <th>{t("common.type")}</th>
                      <th>{t("common.received_by")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {advertisements.map((adv, idx) => {
                      const recvName = adv.observed_by
                        ? (adv.observer_tag_name || adv.observer_name)
                        : null;
                      return (
                        <tr key={adv.observed_by ? `${adv.observed_by}-${adv.received_at}` : idx}>
                          <td className="text-xs whitespace-nowrap">
                            <PacketRef hash={adv.packet_hash}>
                              {formatDateTime(adv.received_at)}
                            </PacketRef>
                          </td>
                          <td>
                            {adv.adv_type ? (
                              <span
                                title={
                                  adv.adv_type.charAt(0).toUpperCase() +
                                  adv.adv_type.slice(1)
                                }
                              >
                                {typeEmoji(adv.adv_type)}
                              </span>
                            ) : (
                              <span className="opacity-50">-</span>
                            )}
                          </td>
                          <td>
                            {!adv.observed_by ? (
                              <span className="opacity-50">-</span>
                            ) : recvName ? (
                              <Link
                                to={`/nodes/${adv.observed_by}`}
                                className="link link-hover"
                              >
                                <div className="font-medium text-sm truncate max-w-[8rem]">
                                  {recvName}
                                </div>
                                <div className="text-xs font-mono opacity-70 hidden sm:block">
                                  {adv.observed_by.slice(0, 16)}...
                                </div>
                              </Link>
                            ) : (
                              <Link
                                to={`/nodes/${adv.observed_by}`}
                                className="link link-hover"
                              >
                                <span className="font-mono text-xs">
                                  {adv.observed_by.slice(0, 12)}...
                                </span>
                              </Link>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="opacity-70">
                {t("common.no_entity_recorded", {
                  entity: t("entities.advertisements").toLowerCase(),
                })}
              </p>
            )}
          </div>
        </div>

        <NodeMessages publicKey={node.public_key} />
        <NodeRoutes publicKey={node.public_key} />

        <div className="card surface">
          <div className="card-body">
            <h2 className="card-title">{t("entities.tags")}</h2>
            {tagsTable}
            {canEditTags && (
              <form className="mt-4" data-testid="tag-form" onSubmit={handleAddTag}>
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto_auto] gap-2 items-end">
                  <div className="fieldset">
                    <input
                      type="text"
                      data-testid="tag-key"
                      className="input input-sm w-full"
                      placeholder={t("common.key")}
                      required
                      value={addKey}
                      onChange={(e) => setAddKey(e.target.value)}
                    />
                  </div>
                  <div className="fieldset">
                    <input
                      type="text"
                      data-testid="tag-value"
                      className="input input-sm w-full"
                      placeholder={t("common.value")}
                      value={addValue}
                      onChange={(e) => setAddValue(e.target.value)}
                    />
                    {addError && (
                      <div className="text-xs text-error">{addError}</div>
                    )}
                  </div>
                  <select
                    data-testid="tag-type"
                    className="select select-sm w-28"
                    value={addType}
                    onChange={(e) => setAddType(e.target.value)}
                  >
                    <option value="string">string</option>
                    <option value="number">number</option>
                    <option value="boolean">boolean</option>
                  </select>
                  <button
                    type="submit"
                    data-testid="tag-add"
                    className="btn btn-sm btn-primary"
                  >
                    <IconPlus className="h-4 w-4" /> {t("common.add")}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>

      {canEditTags && editTag && (
        <Modal
          title={
            <>
              {t("common.edit_entity", { entity: t("entities.tag") })}:{" "}
              <span className="font-mono text-base font-normal">
                {editTag.key}
              </span>
            </>
          }
          onClose={() => {
            if (!editSaving) setEditTag(null);
          }}
        >
          <form className="py-4" data-testid="tag-edit-modal" onSubmit={handleEditTag}>
              <div className="fieldset mb-4">
                <label className="fieldset-label">{t("common.value")}</label>
                <input
                  type="text"
                  data-testid="tag-edit-value"
                  className="input w-full"
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                />
                {editError && (
                  <div className="text-xs text-error">{editError}</div>
                )}
              </div>
              <div className="fieldset mb-4">
                <label className="fieldset-label">{t("common.type")}</label>
                <select
                  data-testid="tag-edit-type"
                  className="select w-full"
                  value={editType}
                  onChange={(e) => setEditType(e.target.value)}
                >
                  <option value="string">string</option>
                  <option value="number">number</option>
                  <option value="boolean">boolean</option>
                </select>
              </div>
              <div className="modal-action">
                <button
                  type="button"
                  data-testid="tag-edit-cancel"
                  className="btn"
                  onClick={() => setEditTag(null)}
                  disabled={editSaving}
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="submit"
                  data-testid="tag-edit-save"
                  className="btn btn-primary"
                  disabled={editSaving}
                >
                  {editSaving && (
                    <span className="loading loading-spinner loading-sm" />
                  )}
                  {t("common.save_changes")}
                </button>
              </div>
            </form>
        </Modal>
      )}

      {canEditTags && deleteKey !== null && (
        <ConfirmDialog
          title={t("common.delete_entity", { entity: t("entities.tag") })}
          message={
            <>
              <p
                className="py-4"
                dangerouslySetInnerHTML={{
                  __html: t("common.delete_entity_confirm", {
                    entity: t("entities.tag"),
                    name: deleteKey,
                  }),
                }}
              />
              <div className="alert alert-error mb-4">
                <span>{t("common.cannot_be_undone")}</span>
              </div>
            </>
          }
          confirmLabel={t("common.delete")}
          cancelLabel={t("common.cancel")}
          saving={deleteSaving}
          onConfirm={handleDeleteTag}
          onCancel={() => {
            if (!deleteSaving) setDeleteKey(null);
          }}
        />
      )}

      {confirmRelease && (
        <ConfirmDialog
          title={t("nodes.release")}
          message={t("nodes.release_confirm")}
          confirmLabel={t("nodes.release")}
          cancelLabel={t("common.cancel")}
          onConfirm={handleRelease}
          onCancel={() => setConfirmRelease(false)}
        />
      )}
    </>
  );
}
