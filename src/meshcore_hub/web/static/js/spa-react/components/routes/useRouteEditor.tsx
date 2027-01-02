import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { DeleteRouteModal, RouteModal } from "@/components/routes/RouteModal";
import type {
  NodeListResponse,
  NodeSearchResult,
  RouteFormValues,
  RouteItem,
  SelectedNode,
} from "@/components/routes/types";
import { hasRole, useAppConfig } from "@/context/AppConfigContext";
import { apiDelete, apiGet, apiPost, apiPut } from "@/utils/api";
import { invalidate } from "@/utils/queryKeys";

interface ModalState {
  type: "add" | "edit" | "delete";
  route: RouteItem | null;
  pathNodes: SelectedNode[];
  observerNodes: SelectedNode[];
  pathResults: NodeSearchResult[];
  obsResults: NodeSearchResult[];
  saving: boolean;
}

/** Add, edit and delete routes. Render `dialogs` somewhere on the page. */
export function useRouteEditor({ onDeleted }: { onDeleted?: () => void } = {}) {
  const { t } = useTranslation();
  const config = useAppConfig();
  const queryClient = useQueryClient();

  const [modal, setModal] = useState<ModalState | null>(null);

  const pathTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const obsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pathSearchIdRef = useRef(0);
  const obsSearchIdRef = useRef(0);

  const saveMutation = useMutation({
    mutationFn: async ({
      id,
      body,
    }: {
      id?: string;
      body: Record<string, unknown>;
    }) => {
      if (id) {
        await apiPut(`/api/v1/routes/${id}`, body);
      } else {
        await apiPost("/api/v1/routes", body);
      }
    },
    onSuccess: () => invalidate.routes(queryClient),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiDelete(`/api/v1/routes/${id}`),
    onSuccess: () => invalidate.routes(queryClient),
  });

  useEffect(() => {
    return () => {
      if (pathTimerRef.current) clearTimeout(pathTimerRef.current);
      if (obsTimerRef.current) clearTimeout(obsTimerRef.current);
    };
  }, []);

  const openAddModal = () => {
    setModal({
      type: "add",
      route: null,
      pathNodes: [],
      observerNodes: [],
      pathResults: [],
      obsResults: [],
      saving: false,
    });
  };

  const openEditModal = (route: RouteItem) => {
    setModal({
      type: "edit",
      route,
      pathNodes: (route.route_nodes || []).map((rn) => ({
        public_key: rn.public_key ?? "",
        name: rn.name,
      })),
      observerNodes: (route.route_observers || []).map((ro) => ({
        public_key: ro.public_key ?? "",
        name: ro.name,
      })),
      pathResults: [],
      obsResults: [],
      saving: false,
    });
  };

  const openDeleteModal = (route: RouteItem) => {
    setModal({
      type: "delete",
      route,
      pathNodes: [],
      observerNodes: [],
      pathResults: [],
      obsResults: [],
      saving: false,
    });
  };

  const handlePathSearch = (query: string) => {
    if (pathTimerRef.current) clearTimeout(pathTimerRef.current);
    const q = query.trim();
    if (q.length < 2) {
      setModal((m) => (m ? { ...m, pathResults: [] } : m));
      return;
    }
    pathTimerRef.current = setTimeout(async () => {
      const myId = ++pathSearchIdRef.current;
      try {
        const data = await apiGet<NodeListResponse>("/api/v1/nodes", {
          search: q,
          limit: 10,
        });
        if (myId !== pathSearchIdRef.current) return;
        setModal((m) => (m ? { ...m, pathResults: data.items || [] } : m));
      } catch (_) {}
    }, 300);
  };

  const handlePathSelect = (node: NodeSearchResult) => {
    setModal((m) => {
      if (!m) return m;
      if (m.pathNodes.some((n) => n.public_key === node.public_key)) return m;
      return {
        ...m,
        pathNodes: [
          ...m.pathNodes,
          { public_key: node.public_key, name: node.name },
        ],
        pathResults: [],
      };
    });
  };

  const handlePathRemove = (index: number) => {
    setModal((m) => {
      if (!m) return m;
      const next = [...m.pathNodes];
      next.splice(index, 1);
      return { ...m, pathNodes: next };
    });
  };

  const handlePathMove = (index: number, dir: number) => {
    setModal((m) => {
      if (!m) return m;
      const newIndex = index + dir;
      if (newIndex < 0 || newIndex >= m.pathNodes.length) return m;
      const next = [...m.pathNodes];
      [next[index], next[newIndex]] = [next[newIndex], next[index]];
      return { ...m, pathNodes: next };
    });
  };

  const handlePathEnter = async (query: string) => {
    const q = query.trim();
    if (q.length < 2) return;
    if (pathTimerRef.current) clearTimeout(pathTimerRef.current);
    const myId = ++pathSearchIdRef.current;
    try {
      const data = await apiGet<NodeListResponse>("/api/v1/nodes", {
        search: q,
        limit: 10,
      });
      if (myId !== pathSearchIdRef.current) return;
      const items = data.items || [];
      const selectedKeys = new Set(
        (modal?.pathNodes ?? []).map((n) => n.public_key),
      );
      setModal((m) => (m ? { ...m, pathResults: items } : m));
      const first = items.find((n) => !selectedKeys.has(n.public_key));
      if (first) handlePathSelect(first);
    } catch (_) {}
  };

  const handleObsSearch = (query: string) => {
    if (obsTimerRef.current) clearTimeout(obsTimerRef.current);
    const q = query.trim();
    if (q.length < 2) {
      setModal((m) => (m ? { ...m, obsResults: [] } : m));
      return;
    }
    obsTimerRef.current = setTimeout(async () => {
      const myId = ++obsSearchIdRef.current;
      try {
        const data = await apiGet<NodeListResponse>("/api/v1/nodes", {
          search: q,
          limit: 10,
          observer: true,
        });
        if (myId !== obsSearchIdRef.current) return;
        setModal((m) => (m ? { ...m, obsResults: data.items || [] } : m));
      } catch (_) {}
    }, 300);
  };

  const handleObsSelect = (node: NodeSearchResult) => {
    setModal((m) => {
      if (!m) return m;
      if (m.observerNodes.some((n) => n.public_key === node.public_key))
        return m;
      return {
        ...m,
        observerNodes: [
          ...m.observerNodes,
          { public_key: node.public_key, name: node.name },
        ],
        obsResults: [],
      };
    });
  };

  const handleObsRemove = (index: number) => {
    setModal((m) => {
      if (!m) return m;
      const next = [...m.observerNodes];
      next.splice(index, 1);
      return { ...m, observerNodes: next };
    });
  };

  const handleObsEnter = async (query: string) => {
    const q = query.trim();
    if (q.length < 2) return;
    if (obsTimerRef.current) clearTimeout(obsTimerRef.current);
    const myId = ++obsSearchIdRef.current;
    try {
      const data = await apiGet<NodeListResponse>("/api/v1/nodes", {
        search: q,
        limit: 10,
        observer: true,
      });
      if (myId !== obsSearchIdRef.current) return;
      const items = data.items || [];
      const selectedKeys = new Set(
        (modal?.observerNodes ?? []).map((n) => n.public_key),
      );
      setModal((m) => (m ? { ...m, obsResults: items } : m));
      const first = items.find((n) => !selectedKeys.has(n.public_key));
      if (first) handleObsSelect(first);
    } catch (_) {}
  };

  const handleSave = async (values: RouteFormValues) => {
    if (!modal || modal.type === "delete") return;
    if (modal.pathNodes.length < 2) {
      alert(t("routes.min_nodes_error"));
      return;
    }
    const isEdit = modal.type === "edit" && modal.route !== null;
    const body: Record<string, unknown> = {
      from_label: values.from_label.trim(),
      to_label: values.to_label.trim(),
      description: values.description.trim() || null,
      visibility: values.visibility,
      match_width: values.match_width || 1,
      window_hours: parseInt(values.window_hours, 10) || 6,
      packet_count_threshold: parseInt(values.packet_count_threshold, 10) || 5,
      max_hop_span: values.max_hop_span
        ? parseInt(values.max_hop_span, 10)
        : null,
      max_path_length: values.max_path_length
        ? parseInt(values.max_path_length, 10)
        : null,
      enabled: values.enabled,
      reversible: values.reversible,
      node_public_keys: modal.pathNodes.map((n) => n.public_key),
      observer_public_keys: modal.observerNodes.map((n) => n.public_key),
    };
    if (values.clear_threshold.trim()) {
      body.clear_threshold = parseInt(values.clear_threshold, 10);
    }
    setModal((m) => (m ? { ...m, saving: true } : m));
    try {
      await saveMutation.mutateAsync({
        id: isEdit && modal.route ? modal.route.id : undefined,
        body,
      });
      setModal(null);
    } catch (e) {
      setModal((m) => (m ? { ...m, saving: false } : m));
      alert((e as Error).message || "Failed to save route");
    }
  };

  const handleDeleteConfirm = async () => {
    if (!modal || modal.type !== "delete" || !modal.route) return;
    setModal((m) => (m ? { ...m, saving: true } : m));
    try {
      await deleteMutation.mutateAsync(modal.route.id);
      setModal(null);
      onDeleted?.();
    } catch (e) {
      setModal((m) => (m ? { ...m, saving: false } : m));
      alert((e as Error).message || "Failed to delete route");
    }
  };

  return {
    /** Admins may change every route, others only their own. */
    canEdit: (route: RouteItem) =>
      hasRole("admin") ||
      (!!route.created_by && route.created_by === config.user?.sub),
    openAdd: openAddModal,
    openEdit: openEditModal,
    openDelete: openDeleteModal,
    dialogs: (
      <>
        {modal && (modal.type === "add" || modal.type === "edit") && (
          <RouteModal
            key={modal.type === "edit" && modal.route ? `edit-${modal.route.id}` : "add"}
            route={modal.route}
            isEdit={modal.type === "edit"}
            pathNodes={modal.pathNodes}
            observerNodes={modal.observerNodes}
            pathResults={modal.pathResults}
            obsResults={modal.obsResults}
            saving={modal.saving}
            onPathSearch={handlePathSearch}
            onPathSelect={handlePathSelect}
            onPathRemove={handlePathRemove}
            onPathMove={handlePathMove}
            onPathEnter={handlePathEnter}
            onObsSearch={handleObsSearch}
            onObsSelect={handleObsSelect}
            onObsRemove={handleObsRemove}
            onObsEnter={handleObsEnter}
            onSubmit={handleSave}
            onCancel={() => setModal(null)}
          />
        )}

        {modal?.type === "delete" && modal.route && (
          <DeleteRouteModal
            route={modal.route}
            saving={modal.saving}
            onConfirm={handleDeleteConfirm}
            onCancel={() => setModal(null)}
          />
        )}
      </>
    ),
  };
}
