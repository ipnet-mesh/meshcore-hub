import { act, render } from "@testing-library/react";
import { divIcon, marker, type Layer } from "leaflet";
import { MapContainer, Marker } from "react-leaflet";
import { describe, expect, it, vi } from "vitest";

import {
  batchedContainer,
  MarkerClusterGroup,
} from "@/components/MarkerClusterGroup";

function fakeGroup() {
  const layers = new Set<Layer>();
  const group = {
    hasLayer: (l: Layer) => layers.has(l),
    addLayers: vi.fn((ls: Layer[]) => ls.forEach((l) => layers.add(l))),
    removeLayers: vi.fn((ls: Layer[]) => ls.forEach((l) => layers.delete(l))),
  };
  const container = batchedContainer(
    group as unknown as Parameters<typeof batchedContainer>[0],
  );
  return { container, group, layers };
}

describe("batchedContainer", () => {
  it("applies the changes of one commit together, last one winning", async () => {
    const { container, group, layers } = fakeGroup();
    const [a, b, c] = [marker([0, 0]), marker([1, 1]), marker([2, 2])];
    container.addLayer(a);
    container.addLayer(b);
    container.addLayer(c);
    container.removeLayer(c);
    await Promise.resolve();
    expect(group.addLayers).toHaveBeenCalledExactlyOnceWith([a, b]);
    expect(group.removeLayers).not.toHaveBeenCalled();

    container.removeLayer(a);
    container.removeLayer(b);
    container.addLayer(b);
    await Promise.resolve();
    expect(group.removeLayers).toHaveBeenCalledExactlyOnceWith([a]);
    expect(group.addLayers).toHaveBeenCalledTimes(1);
    expect([...layers]).toEqual([b]);
  });
});

describe("MarkerClusterGroup", () => {
  it("clusters nearby markers as they are added, removed and moved", async () => {
    const counts: number[] = [];
    const tree = (longitudes: number[]) => (
      <MapContainer center={[0, 0]} zoom={5} maxZoom={18}>
        <MarkerClusterGroup
          iconCreateFunction={(cluster) => {
            counts.push(cluster.getChildCount());
            return divIcon();
          }}
        >
          {longitudes.map((lon, i) => (
            <Marker key={i} position={[0, lon]} />
          ))}
        </MarkerClusterGroup>
      </MapContainer>
    );
    const { rerender } = render(tree([0, 0.001, 0.002]));
    await act(async () => {});
    expect(counts.at(-1)).toBe(3);

    const steps: [number[], number][] = [
      [[0, 0.001, 0.002, 0.003, 0.004], 5],
      [[0, 0.001, 0.002, 0.003], 4],
      [[0, 0.001, 0.002, 90], 3],
    ];
    for (const [longitudes, clustered] of steps) {
      rerender(tree(longitudes));
      await act(async () => {});
      expect(counts.at(-1)).toBe(clustered);
    }
  });
});
