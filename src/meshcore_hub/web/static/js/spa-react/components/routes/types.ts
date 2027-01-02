export interface RouteResultInfo {
  quality?: string | null;
  state?: string | null;
  matched_count?: number | null;
  threshold?: number | null;
  effective_clear?: number | null;
}

export interface RouteNodeInfo {
  node_id?: string | null;
  public_key?: string | null;
  name?: string | null;
  expected_hash?: string | null;
}

export interface RouteObserverInfo {
  public_key?: string | null;
  name?: string | null;
}

export interface RouteOwnerInfo {
  user_id: string;
  name?: string | null;
  callsign?: string | null;
  profile_id: string;
}

export interface RouteItem {
  id: string;
  from_label?: string | null;
  to_label?: string | null;
  description?: string | null;
  visibility?: string | null;
  enabled: boolean;
  reversible?: boolean | null;
  match_width?: number | null;
  window_hours?: number | null;
  packet_count_threshold?: number | null;
  clear_threshold?: number | null;
  max_hop_span?: number | null;
  max_path_length?: number | null;
  quality_avg?: string | null;
  route_result?: RouteResultInfo | null;
  route_nodes?: RouteNodeInfo[];
  route_observers?: RouteObserverInfo[];
  created_by?: string | null;
  owner?: RouteOwnerInfo | null;
}

export interface RouteListResponse {
  items: RouteItem[];
}

export interface MatchHop {
  node_hash?: string | null;
}

export interface RouteMatch {
  packet_hash?: string | null;
  received_at?: string | null;
  hops?: MatchHop[];
}

export interface RouteObserverCount extends RouteObserverInfo {
  node_id: string;
  match_count: number;
}

/** A route with its latest evaluation. */
export interface RouteDetail extends RouteItem {
  contributing_observers?: RouteObserverCount[];
  recent_matches?: RouteMatch[];
}

export interface HistoryDay {
  date: string;
  quality?: string | null;
  matched_count?: number | null;
}

export interface RouteHistory {
  data?: HistoryDay[];
}

export interface NodeSearchResult {
  public_key: string;
  name?: string | null;
  adv_type?: string | null;
}

export interface NodeListResponse {
  items: NodeSearchResult[];
}

export interface SelectedNode {
  public_key: string;
  name?: string | null;
}

export interface RouteFormValues {
  from_label: string;
  to_label: string;
  description: string;
  visibility: string;
  match_width: number;
  window_hours: string;
  packet_count_threshold: string;
  clear_threshold: string;
  max_hop_span: string;
  max_path_length: string;
  enabled: boolean;
  reversible: boolean;
}

export const VISIBILITY_ORDER = ["community", "member", "operator", "admin"];
