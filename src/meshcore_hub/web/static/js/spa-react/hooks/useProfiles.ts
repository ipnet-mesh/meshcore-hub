import { useQuery } from "@tanstack/react-query";

import { useAppConfig } from "@/context/AppConfigContext";
import { apiGet } from "@/utils/api";
import { qk } from "@/utils/queryKeys";

export interface MemberNode {
  public_key: string;
  name?: string | null;
}

export interface MemberProfile {
  id: string;
  name?: string | null;
  callsign?: string | null;
  description?: string | null;
  url?: string | null;
  roles?: string[] | null;
  node_count?: number | null;
  adopted_nodes?: MemberNode[] | null;
}

interface ProfilesResponse {
  items?: MemberProfile[] | null;
}

/** Operators and other members, by name and without test accounts. */
export function useProfiles({ enabled = true } = {}) {
  const { role_names: roleNames = {} } = useAppConfig();
  const { data, error } = useQuery({
    queryKey: qk.profiles.list({ limit: 500 }),
    queryFn: async ({ signal }) => {
      const resp = await apiGet<ProfilesResponse>(
        "/api/v1/user/profiles",
        { limit: 500 },
        { signal },
      );
      return resp.items || [];
    },
    enabled,
  });

  const has = (profile: MemberProfile, role: string) =>
    profile.roles?.includes(roleNames[role] || role) ?? false;
  const visible = (data ?? [])
    .filter((profile) => !has(profile, "test"))
    .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  const operators = visible.filter((profile) => has(profile, "operator"));
  const members = visible.filter(
    (profile) => has(profile, "member") && !has(profile, "operator"),
  );
  return { loaded: data !== undefined, error, visible, operators, members };
}
