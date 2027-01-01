import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router";

import type { MultiSelectOption } from "@/components/MultiSelect";
import { apiGet } from "@/utils/api";
import { truncateKey } from "@/utils/format";
import { qk } from "@/utils/queryKeys";

const STORAGE_KEY = "meshcore-observers-selected";
// Codes are stored beside public keys, so observers that join later count too.
const IATA_PREFIX = "iata:";

interface ObserverNode {
  public_key: string;
  name?: string | null;
  iata?: string | null;
  tags?: { key: string; value: string | null }[];
}

function loadSelection(): string[] {
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "[]",
    );
    return Array.isArray(stored)
      ? stored.filter((key) => typeof key === "string")
      : [];
  } catch {
    return [];
  }
}

function saveSelection(selected: string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(selected));
  } catch {
    // Storage may be unavailable; the filter still works for this visit.
  }
}

/** Observer selection shared by every list page and remembered per browser. */
export function useObserverFilter(basePath: string) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [stored, setStored] = useState(loadSelection);

  const params = { limit: 500, observer: true };
  const { data, isPending } = useQuery({
    queryKey: qk.nodes.list(params),
    queryFn: ({ signal }) =>
      apiGet<{ items?: ObserverNode[] }>("/api/v1/nodes", params, { signal }),
  });

  const areas = useMemo<MultiSelectOption[]>(() => {
    const codes = new Set(
      (data?.items ?? []).flatMap((node) => (node.iata ? [node.iata] : [])),
    );
    // A single code cannot narrow anything down in a useful way.
    if (codes.size < 2) return [];
    return [...codes].sort().map((code) => ({
      id: IATA_PREFIX + code,
      name: code,
    }));
  }, [data]);

  // A selected code limits the observers on offer to those reporting under it.
  const regions = stored.filter((id) => areas.some((area) => area.id === id));
  const inRegion = (data?.items ?? []).filter(
    (node) =>
      regions.length === 0 ||
      (node.iata && regions.includes(IATA_PREFIX + node.iata)),
  );
  const observers: MultiSelectOption[] = inRegion
    .map((node) => ({
      id: node.public_key,
      name:
        node.tags?.find((tag) => tag.key === "name")?.value ||
        node.name ||
        truncateKey(node.public_key, 12),
    }))
    .sort((a, b) =>
      a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
    );

  // Only what is on offer counts: anything else could not be deselected. This
  // also drops observers outside a newly selected region.
  const picked = stored.filter((id) => observers.some((o) => o.id === id));
  const selected = [...regions, ...picked];
  // Observers narrow a region; a region alone means everyone in it.
  const observedBy =
    picked.length > 0
      ? [...picked].sort()
      : regions.length > 0
        ? inRegion.map((node) => node.public_key).sort()
        : [];

  const onChange = (next: string[]) => {
    // Choosing a region drops observers outside it rather than hiding them.
    const codes = next.filter((id) => id.startsWith(IATA_PREFIX));
    const outside = new Set(
      (data?.items ?? [])
        .filter((node) => !codes.includes(IATA_PREFIX + node.iata))
        .map((node) => node.public_key),
    );
    const kept =
      codes.length > 0 ? next.filter((id) => !outside.has(id)) : next;
    saveSelection(kept);
    setStored(kept);
    if (searchParams.has("page")) {
      const sp = new URLSearchParams(searchParams);
      sp.delete("page");
      const qs = sp.toString();
      navigate(qs ? `${basePath}?${qs}` : basePath);
    }
  };

  return {
    /** Props for `ObserverFilter`. */
    filter: { areas, observers, selected, onChange },
    /** Public keys to filter by; undefined means every observer. */
    observedBy: observedBy.length > 0 ? observedBy : undefined,
    /** False until a remembered selection has been checked. */
    ready: stored.length === 0 || !isPending,
  };
}
