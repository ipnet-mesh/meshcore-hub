import type { ReactNode } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { formatNumber, resolveNodeName } from "@/utils/format";
import { Loading, ErrorAlert } from "@/components/Alerts";
import { CallsignBadge, RoleBadge } from "@/components/Badges";
import { EmptyState } from "@/components/EmptyState";
import { InstantSearch, useInstantSearch } from "@/components/InstantSearch";
import { LinkRow } from "@/components/LinkRow";
import { NoMatches } from "@/components/NoMatches";
import { PageHeader } from "@/components/PageHeader";
import { IconAntenna, IconMembers, IconUsers } from "@/components/icons";
import { useProfiles, type MemberProfile } from "@/hooks/useProfiles";
import { usePageTitle } from "@/hooks/usePageTitle";

function ProfileTile({ profile }: { profile: MemberProfile }) {
  const { t } = useTranslation();
  const profileUrl = `/profile/${profile.id}`;

  return (
    <LinkRow
      as="div"
      to={profileUrl}
      data-testid="member-card"
      data-profile-name={profile.name || ""}
      className="card surface"
    >
      <div className="card-body">
        <h2 className="card-title">
          <Link to={profileUrl} className="link link-hover">
            {profile.name || t("common.unnamed")}
          </Link>
          {profile.callsign && <CallsignBadge callsign={profile.callsign} />}
        </h2>
        {profile.roles && profile.roles.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1">
            {profile.roles.map((role) => (
              <RoleBadge key={role} role={role} />
            ))}
          </div>
        )}
        {profile.description && (
          <p className="text-sm opacity-70 mt-1 truncate">
            {profile.description}
          </p>
        )}
        {profile.url && (
          <a
            href={profile.url}
            target="_blank"
            rel="noopener noreferrer"
            className="link link-accent text-xs mt-1 inline-block truncate"
          >
            {profile.url}
          </a>
        )}
        {(profile.node_count ?? 0) > 0 && (
          <span className="text-sm opacity-70">
            {t("members_page.node_count", {
              count: formatNumber(profile.node_count),
            })}
          </span>
        )}
        {profile.adopted_nodes && profile.adopted_nodes.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-2">
            {profile.adopted_nodes.map((node) => {
              const label = resolveNodeName(node);
              return (
                <Link
                  key={node.public_key}
                  to={`/nodes/${node.public_key}`}
                  className="badge badge-secondary badge-sm"
                  data-testid="member-node-badge"
                  data-node-key={node.public_key}
                >
                  {label}
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </LinkRow>
  );
}

function ProfileGroup({
  title,
  icon,
  profiles,
}: {
  title: string;
  icon: ReactNode;
  profiles: MemberProfile[];
}) {
  if (profiles.length === 0) return null;
  return (
    <>
      <h2 className="text-2xl font-bold mt-8 mb-4 flex items-center gap-2">
        {icon}
        {title}
      </h2>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {profiles.map((profile) => (
          <ProfileTile key={profile.id} profile={profile} />
        ))}
      </div>
    </>
  );
}

export function Members() {
  const { t } = useTranslation();
  usePageTitle("entities.members");
  const { search, setSearch, matches } = useInstantSearch();
  const { loaded, error, visible, operators, members } = useProfiles();

  if (error) return <ErrorAlert message={error.message} />;
  if (!loaded) return <Loading />;

  if (visible.length === 0) {
    return (
      <>
        <PageHeader title={t("entities.members")} icon={IconMembers} />
        <EmptyState>
          <p className="text-lg">{t("members_page.empty_state")}</p>
          <p className="text-sm mt-2">{t("members_page.empty_description")}</p>
        </EmptyState>
      </>
    );
  }

  const found = (profiles: MemberProfile[]) =>
    profiles.filter((profile) =>
      matches(
        profile.name,
        profile.callsign,
        profile.description,
        ...(profile.adopted_nodes ?? []).map((node) => node.name),
      ),
    );
  const foundOperators = found(operators);
  const foundMembers = found(members);

  return (
    <>
      <PageHeader title={t("entities.members")} icon={IconMembers}>
        <span className="badge badge-lg">
          {t("common.count_entity", {
            count: formatNumber(operators.length + members.length),
            entity: t("entities.members").toLowerCase(),
          })}
        </span>
        <InstantSearch value={search} onChange={setSearch} />
      </PageHeader>

      {foundOperators.length + foundMembers.length === 0 && (
        <EmptyState>
          <NoMatches basePath="/members">
            {t("common.no_entity_found", {
              entity: t("entities.members").toLowerCase(),
            })}
          </NoMatches>
        </EmptyState>
      )}

      <ProfileGroup
        title={t("members_page.operators")}
        icon={
          <span className="text-primary">
            <IconAntenna className="h-6 w-6" />
          </span>
        }
        profiles={foundOperators}
      />
      <ProfileGroup
        title={t("members_page.members")}
        icon={
          <span className="text-secondary">
            <IconUsers className="h-6 w-6" />
          </span>
        }
        profiles={foundMembers}
      />
    </>
  );
}
