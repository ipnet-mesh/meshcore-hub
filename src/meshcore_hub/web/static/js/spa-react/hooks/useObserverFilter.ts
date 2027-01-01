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

  const observers = useMemo<MultiSelectOption[]>(
    () =>
      (data?.items ?? [])
        .map((node) => ({
          id: node.public_key,
          name:
            node.tags?.find((tag) => tag.key === "name")?.value ||
            node.name ||
            truncateKey(node.public_key, 12),
        }))
        .sort((a, b) =>
          a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
        ),
    [data],
  );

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

  // An observer or code that no longer exists cannot be deselected.
  const options = [...areas, ...observers];
  const selected = stored.filter((id) => options.some((o) => o.id === id));
  const observedBy = (data?.items ?? [])
    .filter(
      (node) =>
        selected.includes(node.public_key) ||
        (node.iata && selected.includes(IATA_PREFIX + node.iata)),
    )
    .map((node) => node.public_key)
    .sort();

  const onChange = (next: string[]) => {
    saveSelection(next);
    setStored(next);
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
