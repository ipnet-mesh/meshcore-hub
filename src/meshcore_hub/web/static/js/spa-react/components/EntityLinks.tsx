import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { useAppConfig } from "@/context/AppConfigContext";
import { apiGet } from "@/utils/api";
import { resolveNodeName } from "@/utils/format";
import {
  messagesUrl,
  nodesUrl,
  nodeUrl,
  packetHashUrl,
  packetsUrl,
  profileUrl,
  routeUrl,
} from "@/utils/links";
import { qk } from "@/utils/queryKeys";

const LINK = "link link-hover";

/** A link that becomes plain text when the section it leads to is disabled. */
export function FeatureLink({
  feature,
  to,
  className = LINK,
  children,
  ...rest
}: {
  feature: string;
  to: string | null;
  className?: string;
  title?: string;
  children: ReactNode;
}) {
  const { features } = useAppConfig();
  if (!to || features?.[feature] === false) return <>{children}</>;
  return (
    <Link to={to} className={className} {...rest}>
      {children}
    </Link>
  );
}

export function NodeRef({
  publicKey,
  name,
}: {
  publicKey: string;
  name?: string | null;
}) {
  return (
    <FeatureLink feature="nodes" to={nodeUrl(publicKey)}>
      {name || (
        <span className="font-mono text-xs">{publicKey.slice(0, 12)}…</span>
      )}
    </FeatureLink>
  );
}

/** A node known only by its key, or by the start of it. */
export function NodeKeyRef({ publicKey }: { publicKey: string }) {
  const isFullKey = publicKey.length === 64;
  const { data } = useQuery({
    queryKey: qk.nodes.detail(publicKey),
    queryFn: ({ signal }) =>
      apiGet<{ public_key: string; name: string | null }>(
        `/api/v1/nodes/${publicKey}`,
        {},
        { signal },
      ),
    enabled: isFullKey,
  });
  if (isFullKey) {
    return (
      <NodeRef publicKey={publicKey} name={data && resolveNodeName(data)} />
    );
  }
  return (
    <FeatureLink feature="nodes" to={nodesUrl({ pubkey_prefix: publicKey })}>
      <span className="font-mono text-xs">{publicKey}</span>
    </FeatureLink>
  );
}

/** A name someone typed. It proves nothing, so it only leads to a search. */
export function SenderNameRef({ name }: { name: string }) {
  const { t } = useTranslation();
  return (
    <FeatureLink
      feature="nodes"
      to={nodesUrl({ search: name })}
      title={t("messages.find_sender", { name })}
    >
      {name}
    </FeatureLink>
  );
}

/** A channel, shown through its messages, or its packets without those. */
export function ChannelRef({
  idx,
  children,
}: {
  idx: number;
  children: ReactNode;
}) {
  const { features } = useAppConfig();
  const params = { channel_idx: idx };
  return features?.messages !== false ? (
    <FeatureLink feature="messages" to={messagesUrl(params)}>
      {children}
    </FeatureLink>
  ) : (
    <FeatureLink feature="packets" to={packetsUrl(params)}>
      {children}
    </FeatureLink>
  );
}

export function PacketRef({
  hash,
  children,
}: {
  hash: string | null | undefined;
  children: ReactNode;
}) {
  return (
    <FeatureLink feature="packets" to={hash ? packetHashUrl(hash) : null}>
      {children}
    </FeatureLink>
  );
}

export function RouteRef({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) {
  return (
    <FeatureLink feature="routes" to={routeUrl(id)}>
      {children}
    </FeatureLink>
  );
}

export function MemberRef({
  profileId,
  children,
}: {
  profileId: string | null | undefined;
  children: ReactNode;
}) {
  // Profiles exist only with sign-in, and have no feature switch of their own.
  const { oidc_enabled: signIn } = useAppConfig();
  if (!profileId || !signIn) return <>{children}</>;
  return (
    <Link to={profileUrl(profileId)} className={LINK}>
      {children}
    </Link>
  );
}
