import {
  createElementObject,
  createLayerComponent,
  extendContext,
  type LayerProps,
} from "@react-leaflet/core";
import type { Layer, LayerGroup } from "leaflet";
import {
  MarkerClusterGroup as LeafletMarkerClusterGroup,
  type MarkerClusterGroupOptions,
} from "leaflet.markercluster";
import type { ReactNode } from "react";

type MarkerClusterGroupProps = MarkerClusterGroupOptions &
  LayerProps & { children?: ReactNode };

// The plugin supports Leaflet 1.9 but its types target 2.0, where they lose
// the LayerGroup base class against @types/leaflet 1.9.
type ClusterLayer = LayerGroup & {
  addLayers(layers: Layer[]): unknown;
  removeLayers(layers: Layer[]): unknown;
};

/**
 * React adds and removes markers one at a time, and each change re-clusters the
 * map. Collect the changes made in one commit and apply them together.
 *
 * This is a separate container because the plugin calls its own addLayer and
 * removeLayer when a marker moves, and those must take effect immediately.
 */
export function batchedContainer(group: ClusterLayer) {
  const pending = new Map<Layer, boolean>();

  const flush = () => {
    const changes = [...pending];
    pending.clear();
    const removed = changes.filter(([l, add]) => !add && group.hasLayer(l));
    const added = changes.filter(([l, add]) => add && !group.hasLayer(l));
    if (removed.length > 0) group.removeLayers(removed.map(([l]) => l));
    if (added.length > 0) group.addLayers(added.map(([l]) => l));
  };
  const queue = (layer: Layer, add: boolean) => {
    if (pending.size === 0) queueMicrotask(flush);
    pending.set(layer, add);
  };

  return {
    addLayer: (layer: Layer) => queue(layer, true),
    removeLayer: (layer: Layer) => queue(layer, false),
  };
}

/**
 * Clusters the react-leaflet markers rendered inside it.
 *
 * Options are read once, when the group is created. This replaces
 * react-leaflet-cluster, which only supports leaflet.markercluster 1.x.
 */
export const MarkerClusterGroup = createLayerComponent<
  LayerGroup,
  MarkerClusterGroupProps
>(({ children: _children, eventHandlers: _handlers, ...options }, context) => {
  const group = new LeafletMarkerClusterGroup(
    options,
  ) as unknown as ClusterLayer;
  return createElementObject(
    group,
    extendContext(context, { layerContainer: batchedContainer(group) }),
  );
});
