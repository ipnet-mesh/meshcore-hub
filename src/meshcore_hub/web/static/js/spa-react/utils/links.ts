/** The only place that builds addresses of entities and filtered lists. */

type Params = Record<string, string | number | null | undefined>;

/** Value of `observed_by` that shows everything, whatever choice is saved. */
export const ALL_OBSERVERS = "all";

function withQuery(path: string, params: Params): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== "") query.set(key, String(value));
  }
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

export const nodeUrl = (publicKey: string) => `/nodes/${publicKey}`;
export const packetHashUrl = (hash: string) => `/packets/hash/${hash}`;
export const routeUrl = (id: string) => `/routes/${id}`;
export const profileUrl = (id: string) => `/profile/${id}`;

export const nodesUrl = (params: Params = {}) => withQuery("/nodes", params);
export const mapUrl = (params: Params = {}) => withQuery("/map", params);

// These lists remember a choice of observers. A link names what it leads to, so
// it must not be narrowed by a choice made earlier on another page.
const observedUrl =
  (path: string) =>
  (params: Params = {}) =>
    withQuery(path, { ...params, observed_by: params.observed_by ?? ALL_OBSERVERS });

export const messagesUrl = observedUrl("/messages");
export const packetsUrl = observedUrl("/packets");

const observedAdvertsUrl = observedUrl("/advertisements");
/** Adverts of every route type; the page itself starts with flood only. */
export const advertsUrl = (params: Params = {}) =>
  observedAdvertsUrl({ route_type: "all", ...params });

/** A channel has no page; it leads to its messages, or its packets without those. */
export function channelUrl(
  idx: number,
  features: Record<string, boolean> = {},
): string | null {
  if (features.messages !== false) return messagesUrl({ channel_idx: idx });
  if (features.packets !== false) return packetsUrl({ channel_idx: idx });
  return null;
}
