import { Fragment, useState } from "react";
import { useTranslation } from "react-i18next";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Modal } from "@/components/Modal";
import {
  VISIBILITY_ORDER,
  type NodeSearchResult,
  type RouteFormValues,
  type RouteItem,
  type SelectedNode,
} from "@/components/routes/types";
import { hasRole } from "@/context/AppConfigContext";

/** Max route-visibility tier the current user may set or modify. Mirrors the
 * backend caller cap so a user can never scope a route above their own role
 * (which would make it invisible/unmodifiable to them). */
function maxVisibilityLevel(): number {
  if (hasRole("admin")) return 3;
  if (hasRole("operator")) return 2;
  if (hasRole("member")) return 1;
  return 0;
}

function NodeSearchResultRow({
  node,
  onSelect,
}: {
  node: NodeSearchResult;
  onSelect: () => void;
}) {
  const name = node.name || `${node.public_key.slice(0, 12)}\u2026`;
  return (
    <li>
      <button
        type="button"
        className="w-full text-left flex items-center gap-2"
        data-testid="node-search-result"
        onClick={onSelect}
      >
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-medium truncate">{name}</span>
          <span className="block text-xs opacity-70 font-mono truncate">
            {node.public_key}
          </span>
        </span>
        {node.adv_type && (
          <span className="badge badge-ghost badge-xs">{node.adv_type}</span>
        )}
      </button>
    </li>
  );
}

interface RouteModalProps {
  route: RouteItem | null;
  isEdit: boolean;
  pathNodes: SelectedNode[];
  observerNodes: SelectedNode[];
  pathResults: NodeSearchResult[];
  obsResults: NodeSearchResult[];
  saving: boolean;
  onPathSearch: (query: string) => void;
  onPathSelect: (node: NodeSearchResult) => void;
  onPathRemove: (index: number) => void;
  onPathMove: (index: number, dir: number) => void;
  onPathEnter: (query: string) => void;
  onObsSearch: (query: string) => void;
  onObsSelect: (node: NodeSearchResult) => void;
  onObsRemove: (index: number) => void;
  onObsEnter: (query: string) => void;
  onSubmit: (values: RouteFormValues) => void;
  onCancel: () => void;
}

export function RouteModal({
  route,
  isEdit,
  pathNodes,
  observerNodes,
  pathResults,
  obsResults,
  saving,
  onPathSearch,
  onPathSelect,
  onPathRemove,
  onPathMove,
  onPathEnter,
  onObsSearch,
  onObsSelect,
  onObsRemove,
  onObsEnter,
  onSubmit,
  onCancel,
}: RouteModalProps) {
  const { t } = useTranslation();
  const [fromLabel, setFromLabel] = useState(route?.from_label ?? "");
  const [toLabel, setToLabel] = useState(route?.to_label ?? "");
  const [description, setDescription] = useState(route?.description ?? "");
  const [visibility, setVisibility] = useState(
    route?.visibility || "community",
  );
  const [matchWidth, setMatchWidth] = useState(route?.match_width || 1);
  const [pathQuery, setPathQuery] = useState("");
  const [obsQuery, setObsQuery] = useState("");
  const [windowHours, setWindowHours] = useState(
    String(route?.window_hours || 6),
  );
  const [threshold, setThreshold] = useState(
    String(route?.packet_count_threshold || 5),
  );
  const [clearThreshold, setClearThreshold] = useState(
    route?.clear_threshold ? String(route.clear_threshold) : "",
  );
  const [hopSpan, setHopSpan] = useState(
    route ? (route.max_hop_span ? String(route.max_hop_span) : "") : "8",
  );
  const [pathLength, setPathLength] = useState(
    route?.max_path_length ? String(route.max_path_length) : "",
  );
  const [enabled, setEnabled] = useState(route?.enabled !== false);
  const [reversible, setReversible] = useState(route?.reversible !== false);

  const selectedPathKeys = new Set(pathNodes.map((n) => n.public_key));
  const selectedObsKeys = new Set(observerNodes.map((n) => n.public_key));
  const availPathResults = pathResults.filter(
    (n) => !selectedPathKeys.has(n.public_key),
  );
  const availObsResults = obsResults.filter(
    (n) => !selectedObsKeys.has(n.public_key),
  );

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    onSubmit({
      from_label: fromLabel,
      to_label: toLabel,
      description,
      visibility,
      match_width: matchWidth,
      window_hours: windowHours,
      packet_count_threshold: threshold,
      clear_threshold: clearThreshold,
      max_hop_span: hopSpan,
      max_path_length: pathLength,
      enabled,
      reversible,
    });
  };

  const handlePathKeydown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const first = availPathResults[0];
    if (first) {
      onPathSelect(first);
      setPathQuery("");
      return;
    }
    onPathEnter(pathQuery);
    setPathQuery("");
  };

  const handleObsKeydown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const first = availObsResults[0];
    if (first) {
      onObsSelect(first);
      setObsQuery("");
      return;
    }
    onObsEnter(obsQuery);
    setObsQuery("");
  };

  return (
    <Modal
      size="lg"
      title={isEdit ? t("routes.edit_route") : t("routes.add_route")}
      onClose={onCancel}
    >
        <form onSubmit={handleSubmit} data-testid="route-modal">
          <div className="grid grid-cols-1 gap-3 mb-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="text-sm opacity-70">
                  {t("routes.from_label")}
                </label>
                <input
                  type="text"
                  className="input input-sm w-full"
                  data-testid="route-from"
                  value={fromLabel}
                  onChange={(e) => setFromLabel(e.target.value)}
                  placeholder={t("routes.from_label")}
                  required
                  maxLength={255}
                />
              </div>
              <div>
                <label className="text-sm opacity-70">
                  {t("routes.to_label")}
                </label>
                <input
                  type="text"
                  className="input input-sm w-full"
                  data-testid="route-to"
                  value={toLabel}
                  onChange={(e) => setToLabel(e.target.value)}
                  placeholder={t("routes.to_label")}
                  required
                  maxLength={255}
                />
              </div>
            </div>
            <div>
              <label className="text-sm opacity-70">
                {t("routes.description_label")}
              </label>
              <input
                type="text"
                className="input input-sm w-full"
                data-testid="route-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t("routes.description_label")}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-sm opacity-70">
                  {t("routes.visibility_label")}
                </label>
                <select
                  className="select select-sm w-full"
                  data-testid="route-visibility"
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value)}
                >
                  {VISIBILITY_ORDER.map((vis) =>
                    VISIBILITY_ORDER.indexOf(vis) <= maxVisibilityLevel() ? (
                      <option key={vis} value={vis}>
                        {vis}
                      </option>
                    ) : null,
                  )}
                </select>
              </div>
              <div>
                <label className="text-sm opacity-70">
                  {t("routes.width_label")}
                </label>
                <div className="flex gap-1 mt-1">
                  {[1, 2, 3].map((w) => (
                    <button
                      key={w}
                      type="button"
                      data-testid="route-width"
                      data-width={w}
                      className={`btn btn-xs ${
                        matchWidth === w ? "btn-primary" : "btn-outline"
                      }`}
                      onClick={() => setMatchWidth(w)}
                    >
                      {w}B
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div>
              <label className="text-sm opacity-70">
                {t("routes.path_label")}
              </label>
              <div className="relative">
                <input
                  type="text"
                  className="input input-sm w-full"
                  data-testid="route-path-search"
                  value={pathQuery}
                  onChange={(e) => {
                    setPathQuery(e.target.value);
                    onPathSearch(e.target.value);
                  }}
                  onKeyDown={handlePathKeydown}
                  placeholder={t("routes.search_nodes_placeholder")}
                  autoComplete="off"
                />
                {availPathResults.length > 0 && (
                  <ul className="menu surface-floating absolute z-50 left-0 right-0 top-full mt-1 p-2 max-h-60 overflow-auto">
                    {availPathResults.map((n) => (
                      <NodeSearchResultRow
                        key={n.public_key}
                        node={n}
                        onSelect={() => {
                          onPathSelect(n);
                          setPathQuery("");
                        }}
                      />
                    ))}
                  </ul>
                )}
              </div>
              <p className="text-xs opacity-70 mt-1">{t("routes.path_help")}</p>
              <div className="flex flex-wrap items-center gap-1 mt-2 min-h-[2.5rem] p-2 bg-base-200 rounded-box">
                {pathNodes.length === 0 ? (
                  <span className="text-sm opacity-40">
                    {t("routes.path_empty")}
                  </span>
                ) : (
                  pathNodes.map((n, i) => (
                    <Fragment key={n.public_key}>
                      {i > 0 && (
                        <span className="text-primary text-sm px-0.5">
                          {"\u2192"}
                        </span>
                      )}
                      <span
                        className="inline-flex items-center gap-0.5 bg-primary text-primary-content rounded-full px-2 py-1 text-sm"
                        data-testid="route-path-chip"
                      >
                        {i > 0 && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs btn-circle text-primary-content opacity-60 hover:opacity-100"
                            onClick={() => onPathMove(i, -1)}
                          >
                            {"\u25C4"}
                          </button>
                        )}
                        <span>{n.name || n.public_key.slice(0, 8)}</span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs btn-circle text-primary-content opacity-60 hover:opacity-100"
                          onClick={() => onPathRemove(i)}
                        >
                          {"\u2715"}
                        </button>
                        {i < pathNodes.length - 1 && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs btn-circle text-primary-content opacity-60 hover:opacity-100"
                            onClick={() => onPathMove(i, 1)}
                          >
                            {"\u25BA"}
                          </button>
                        )}
                      </span>
                    </Fragment>
                  ))
                )}
              </div>
            </div>
            <div>
              <label className="text-sm opacity-70">
                {t("routes.observers_label")}
              </label>
              <div className="relative">
                <input
                  type="text"
                  className="input input-sm w-full"
                  data-testid="route-observer-search"
                  value={obsQuery}
                  onChange={(e) => {
                    setObsQuery(e.target.value);
                    onObsSearch(e.target.value);
                  }}
                  onKeyDown={handleObsKeydown}
                  placeholder={t("routes.search_nodes_placeholder")}
                  autoComplete="off"
                />
                {availObsResults.length > 0 && (
                  <ul className="menu surface-floating absolute z-50 left-0 right-0 top-full mt-1 p-2 max-h-60 overflow-auto">
                    {availObsResults.map((n) => (
                      <NodeSearchResultRow
                        key={n.public_key}
                        node={n}
                        onSelect={() => {
                          onObsSelect(n);
                          setObsQuery("");
                        }}
                      />
                    ))}
                  </ul>
                )}
              </div>
              <p className="text-xs opacity-70 mt-1">
                {t("routes.observers_help")}
              </p>
              <div className="flex flex-wrap items-center gap-1 mt-2 min-h-[2.5rem] p-2 bg-base-200 rounded-box">
                {observerNodes.length === 0 ? (
                  <span className="text-sm opacity-40">
                    {t("routes.observers_empty")}
                  </span>
                ) : (
                  observerNodes.map((n, i) => (
                    <span
                      key={n.public_key}
                      className="inline-flex items-center gap-0.5 bg-base-300 rounded-full px-2 py-1 text-sm"
                    >
                      <span>{n.name || n.public_key.slice(0, 8)}</span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs btn-circle opacity-60 hover:opacity-100"
                        onClick={() => onObsRemove(i)}
                      >
                        {"\u2715"}
                      </button>
                    </span>
                  ))
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <label className="text-sm opacity-70">
                  {t("routes.window_label")}
                </label>
                <input
                  type="number"
                  className="input input-sm w-full"
                  data-testid="route-window"
                  value={windowHours}
                  onChange={(e) => setWindowHours(e.target.value)}
                  min={1}
                  max={12}
                />
              </div>
              <div>
                <label className="text-sm opacity-70">
                  {t("routes.threshold_label")}
                </label>
                <input
                  type="number"
                  className="input input-sm w-full"
                  data-testid="route-threshold"
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                  min={1}
                  max={10000}
                />
              </div>
              <div>
                <label className="text-sm opacity-70">
                  {t("routes.clear_label")}
                </label>
                <input
                  type="number"
                  className="input input-sm w-full"
                  data-testid="route-clear-threshold"
                  value={clearThreshold}
                  onChange={(e) => setClearThreshold(e.target.value)}
                  placeholder={String(3 * (parseInt(threshold, 10) || 5))}
                  min={1}
                />
              </div>
              <div>
                <label className="text-sm opacity-70">
                  {t("routes.span_label")}
                </label>
                <input
                  type="number"
                  className="input input-sm w-full"
                  data-testid="route-max-span"
                  value={hopSpan}
                  onChange={(e) => setHopSpan(e.target.value)}
                  placeholder={"\u221E"}
                  min={1}
                />
              </div>
              <div>
                <label className="text-sm opacity-70">
                  {t("routes.path_length_label")}
                </label>
                <input
                  type="number"
                  className="input input-sm w-full"
                  data-testid="route-max-path-length"
                  value={pathLength}
                  onChange={(e) => setPathLength(e.target.value)}
                  placeholder={"\u221E"}
                  min={1}
                />
              </div>
            </div>
            <div className="flex gap-6">
              <label className="label cursor-pointer justify-start gap-3">
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  data-testid="route-enabled"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
                <span className="text-sm">{t("routes.enabled_label")}</span>
              </label>
              <label className="label cursor-pointer justify-start gap-3">
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  data-testid="route-reversible"
                  checked={reversible}
                  onChange={(e) => setReversible(e.target.checked)}
                />
                <span className="text-sm">{t("routes.reversible_label")}</span>
              </label>
            </div>
          </div>
          <div className="modal-action">
            <button
              type="button"
              className="btn btn-ghost"
              data-testid="route-cancel"
              onClick={onCancel}
              disabled={saving}
            >
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              data-testid="route-save"
              disabled={saving}
            >
              {saving && (
                <span className="loading loading-spinner loading-sm"></span>
              )}
              {t("common.save")}
            </button>
          </div>
        </form>
    </Modal>
  );
}

export function DeleteRouteModal({
  route,
  saving,
  onConfirm,
  onCancel,
}: {
  route: RouteItem;
  saving: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const arrow = route.reversible !== false ? "\u2194" : "\u2192";
  const label = `${route.from_label} ${arrow} ${route.to_label}`;

  return (
    <ConfirmDialog
      title={t("routes.delete_route")}
      message={<p>{t("routes.delete_confirm", { label })}</p>}
      confirmLabel={t("common.delete")}
      cancelLabel={t("common.cancel")}
      saving={saving}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
