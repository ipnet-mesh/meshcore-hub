"""Repeater insights and topology links, derived from daily path summaries."""

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, HTTPException, Query, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from meshcore_hub.api.auth import RequireRead
from meshcore_hub.api.cache import cached, sorted_query_string
from meshcore_hub.api.dependencies import DbSession
from meshcore_hub.collector.path_stats import packet_identity, travelled_path_clauses
from meshcore_hub.common.config import get_collector_settings
from meshcore_hub.common.geo import effective_location
from meshcore_hub.common.models import (
    Node,
    NodeTag,
    ObserverLinkDaily,
    PacketPathHop,
    PathHopDaily,
    PathLinkDaily,
    RawPacket,
)
from meshcore_hub.common.models.path_stats import TOTAL_HASH
from meshcore_hub.common.path_resolver import PathNode, PathResolver, PathStatus
from meshcore_hub.common.schemas.topology import (
    NodeRelayStats,
    RelayDailyPoint,
    RelayNeighbour,
    RepeaterList,
    RepeaterStats,
    TopologyLink,
    TopologyLinks,
    TopologyNode,
)

router = APIRouter()

_MAX_DAYS = 90
_MAX_LINKS = 2000
_LOCATION_AND_NAME_TAGS = ("lat", "lon", "name")


def _node_key_builder(request: Request) -> str:
    """Include the path: the public key is not part of the query string."""
    return f"topology:{request.url.path}:{sorted_query_string(request)}"


def _load_resolver(session: Session) -> PathResolver:
    tags: dict[str, dict[str, Optional[str]]] = defaultdict(dict)
    for tag in session.execute(
        select(NodeTag.node_id, NodeTag.key, NodeTag.value).where(
            NodeTag.key.in_(_LOCATION_AND_NAME_TAGS)
        )
    ):
        tags[tag.node_id][tag.key] = tag.value

    rows = session.execute(
        select(
            Node.id, Node.public_key, Node.name, Node.adv_type, Node.lat, Node.lon
        ).order_by(Node.public_key)
    )
    return PathResolver(
        [
            PathNode(
                id=row.id,
                public_key=row.public_key,
                name=tags[row.id].get("name") or row.name,
                adv_type=row.adv_type,
                location=effective_location(tags[row.id], row.lat, row.lon),
            )
            for row in rows
        ],
        max_link_km=get_collector_settings().path_link_max_km,
    )


def _to_schema(node: PathNode) -> TopologyNode:
    return TopologyNode(
        public_key=node.public_key, name=node.name, adv_type=node.adv_type
    )


def _since(days: int) -> date:
    """First UTC day of a *days*-long period that includes today."""
    return datetime.now(timezone.utc).date() - timedelta(days=days - 1)


@dataclass
class _Link:
    """Traffic between two resolved nodes, ordered by public key."""

    a: PathNode
    b: PathNode
    status: PathStatus
    last_seen: datetime
    # Direction -> packets. Relay and observer sightings of the same direction
    # can be the same packets, so they are kept apart and the larger is used.
    relayed: dict[bool, int] = field(default_factory=lambda: {True: 0, False: 0})
    observed: dict[bool, int] = field(default_factory=lambda: {True: 0, False: 0})
    snr_sum: float = 0.0
    snr_count: int = 0

    def count(self, forward: bool) -> int:
        return max(self.relayed[forward], self.observed[forward])

    @property
    def snr_avg(self) -> Optional[float]:
        return self.snr_sum / self.snr_count if self.snr_count else None


def _collect_links(
    session: Session, resolver: PathResolver, since: date
) -> tuple[list[_Link], list[int]]:
    """Resolve and merge links; also returns packet counts of unresolved ones."""
    links: dict[tuple[str, str], _Link] = {}
    unresolved: list[int] = []

    def add(
        from_nodes: list[PathNode],
        to_nodes: list[PathNode],
        packets: int,
        last_seen: datetime,
    ) -> Optional[tuple[_Link, bool]]:
        status, pair = resolver.resolve_link(from_nodes, to_nodes)
        if pair is None:
            unresolved.append(packets)
            return None
        forward = pair[0].public_key < pair[1].public_key
        a, b = pair if forward else (pair[1], pair[0])
        key = (a.public_key, b.public_key)
        link = links.get(key)
        if link is None:
            link = links[key] = _Link(a, b, status, last_seen)
        elif status is PathStatus.UNIQUE:
            link.status = status
        link.last_seen = max(link.last_seen, last_seen)
        return link, forward

    for row in session.execute(
        select(
            PathLinkDaily.from_hash,
            PathLinkDaily.to_hash,
            func.sum(PathLinkDaily.packet_count).label("packets"),
            func.max(PathLinkDaily.last_seen).label("last_seen"),
        )
        .where(PathLinkDaily.date >= since)
        .group_by(PathLinkDaily.from_hash, PathLinkDaily.to_hash)
    ):
        added = add(
            resolver.candidates(row.from_hash),
            resolver.candidates(row.to_hash),
            row.packets,
            row.last_seen,
        )
        if added:
            link, forward = added
            link.relayed[forward] += row.packets

    snr_total = ObserverLinkDaily.snr_avg * ObserverLinkDaily.snr_count
    for seen in session.execute(
        select(
            ObserverLinkDaily.from_hash,
            Node.public_key,
            func.sum(ObserverLinkDaily.packet_count).label("packets"),
            func.sum(snr_total).label("snr_sum"),
            func.sum(ObserverLinkDaily.snr_count).label("snr_count"),
            func.max(ObserverLinkDaily.last_seen).label("last_seen"),
        )
        .join(Node, Node.id == ObserverLinkDaily.observer_node_id)
        .where(ObserverLinkDaily.date >= since)
        .group_by(ObserverLinkDaily.from_hash, Node.public_key)
    ):
        observer = resolver.by_public_key(seen.public_key)
        added = add(
            resolver.candidates(seen.from_hash),
            [observer] if observer else [],
            seen.packets,
            seen.last_seen,
        )
        if added:
            link, forward = added
            link.observed[forward] += seen.packets
            link.snr_sum += seen.snr_sum or 0.0
            link.snr_count += seen.snr_count

    return list(links.values()), unresolved


@router.get("/repeaters", response_model=RepeaterList)
@cached("topology/repeaters")
def list_repeaters(
    _: RequireRead,
    session: DbSession,
    request: Request,
    days: int = Query(7, ge=1, le=_MAX_DAYS),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    include_unknown: bool = Query(
        False, description="Also list hashes that match no known node"
    ),
) -> RepeaterList:
    """Rank repeaters by the distinct flood packets they relayed.

    Hashes matching several nodes are listed as such, never credited to one.
    """
    since = _since(days)
    rows = session.execute(
        select(
            PathHopDaily.node_hash,
            func.sum(PathHopDaily.packet_count).label("packets"),
            func.max(PathHopDaily.last_seen).label("last_seen"),
        )
        .where(PathHopDaily.date >= since)
        .group_by(PathHopDaily.node_hash)
    ).all()
    total_packets = next((r.packets for r in rows if r.node_hash == TOTAL_HASH), 0)
    days_with_data = (
        session.scalar(
            select(func.count(PathHopDaily.date.distinct())).where(
                PathHopDaily.date >= since
            )
        )
        or 1
    )

    resolver = _load_resolver(session)
    entries: dict[str, RepeaterStats] = {}
    for row in rows:
        if row.node_hash == TOTAL_HASH:
            continue
        status = resolver.status(row.node_hash)
        candidates = resolver.candidates(row.node_hash)
        unique = candidates[0] if status is PathStatus.UNIQUE else None
        key = unique.public_key if unique else row.node_hash
        entry = entries.get(key)
        if entry is None:
            entries[key] = RepeaterStats(
                node=_to_schema(unique) if unique else None,
                hashes=[row.node_hash],
                status=status,
                candidates=[] if unique else [_to_schema(n) for n in candidates],
                packet_count=row.packets,
                share=0.0,
                daily_average=0.0,
                last_seen=row.last_seen,
            )
        else:
            entry.hashes.append(row.node_hash)
            entry.packet_count += row.packets
            entry.last_seen = max(entry.last_seen, row.last_seen)

    unknown_count = sum(e.status is PathStatus.UNKNOWN for e in entries.values())
    ranked = sorted(
        (
            e
            for e in entries.values()
            if include_unknown or e.status is not PathStatus.UNKNOWN
        ),
        key=lambda e: (-e.packet_count, e.hashes[0]),
    )
    for entry in ranked:
        entry.hashes.sort(key=len)
        entry.share = entry.packet_count / total_packets if total_packets else 0.0
        entry.daily_average = entry.packet_count / days_with_data
    return RepeaterList(
        days=days,
        total_packets=total_packets,
        total=len(ranked),
        unknown_count=unknown_count,
        items=ranked[offset : offset + limit],
    )


def _hourly_activity(session: Session, hashes: list[str], days: int) -> list[int]:
    """Distinct packets relayed per UTC hour of day, from live hops."""
    hourly = [0] * 24
    if not hashes:
        return hourly
    hour = func.extract("hour", func.timezone("UTC", PacketPathHop.received_at))
    for row in session.execute(
        select(
            hour.label("hour"), func.count(packet_identity().distinct()).label("count")
        )
        .join(RawPacket, RawPacket.id == PacketPathHop.raw_packet_id)
        .where(
            PacketPathHop.node_hash.in_(hashes),
            PacketPathHop.received_at
            >= datetime.now(timezone.utc) - timedelta(days=days),
            *travelled_path_clauses(),
        )
        .group_by(hour)
    ).mappings():
        hourly[int(row["hour"])] = row["count"]
    return hourly


@router.get("/nodes/{public_key}", response_model=NodeRelayStats)
@cached(
    "topology/nodes",
    key_builder=_node_key_builder,
)
def get_node_relay_stats(
    _: RequireRead,
    session: DbSession,
    request: Request,
    public_key: str,
    days: int = Query(7, ge=1, le=_MAX_DAYS),
) -> NodeRelayStats:
    """Relay activity and direct neighbours for one node.

    Counts use only hashes that identify this node alone. Hashes it shares
    with other nodes are reported in ``shared_hashes`` instead.
    """
    resolver = _load_resolver(session)
    node = resolver.by_public_key(public_key)
    if node is None:
        raise HTTPException(status_code=404, detail="Node not found")

    own: list[str] = []
    shared: list[str] = []
    for chars in (2, 4, 6):
        node_hash = node.public_key[:chars].upper()
        if node not in resolver.candidates(node_hash):
            continue
        is_unique = resolver.status(node_hash) is PathStatus.UNIQUE
        (own if is_unique else shared).append(node_hash)

    since = _since(days)
    rows = session.execute(
        select(PathHopDaily).where(
            PathHopDaily.node_hash.in_([*own, *shared]), PathHopDaily.date >= since
        )
    ).scalars()
    by_day: dict[date, int] = defaultdict(int)
    observed: set[str] = set()
    packets = first_hops = last_hops = 0
    last_seen: Optional[datetime] = None
    for row in rows:
        observed.add(row.node_hash)
        if row.node_hash in shared:
            continue
        by_day[row.date] += row.packet_count
        packets += row.packet_count
        first_hops += row.first_hop_count
        last_hops += row.last_hop_count
        last_seen = max(last_seen, row.last_seen) if last_seen else row.last_seen

    neighbours = []
    for link in _collect_links(session, resolver, since)[0]:
        if node.public_key not in (link.a.public_key, link.b.public_key):
            continue
        is_a = link.a.public_key == node.public_key
        neighbours.append(
            RelayNeighbour(
                node=_to_schema(link.b if is_a else link.a),
                status=link.status,
                received_count=link.count(forward=not is_a),
                sent_count=link.count(forward=is_a),
                snr_avg=link.snr_avg,
                last_seen=link.last_seen,
            )
        )
    neighbours.sort(key=lambda n: -(n.received_count + n.sent_count))

    hourly_days = min(
        days, get_collector_settings().effective_raw_packet_retention_days
    )
    return NodeRelayStats(
        public_key=node.public_key,
        days=days,
        hashes=[h for h in own if h in observed],
        shared_hashes=[h for h in shared if h in observed],
        packet_count=packets,
        first_hop_share=first_hops / packets if packets else 0.0,
        last_hop_share=last_hops / packets if packets else 0.0,
        last_seen=last_seen,
        daily=[
            RelayDailyPoint(date=day, count=by_day.get(day, 0))
            for day in (since + timedelta(days=i) for i in range(days))
        ],
        hourly=_hourly_activity(session, own, hourly_days),
        hourly_days=hourly_days,
        neighbours=neighbours,
    )


@router.get("/links", response_model=TopologyLinks)
@cached("topology/links")
def list_links(
    _: RequireRead,
    session: DbSession,
    request: Request,
    days: int = Query(7, ge=1, le=_MAX_DAYS),
    min_packets: int = Query(3, ge=1),
) -> TopologyLinks:
    """Links that can be drawn on a map, busiest first.

    Both directions are merged. Links whose nodes cannot be identified or
    located are counted in ``hidden_count`` rather than drawn on a guess.
    """
    links, unresolved = _collect_links(session, _load_resolver(session), _since(days))
    hidden = sum(1 for packets in unresolved if packets >= min_packets)
    items = []
    for link in links:
        forward, reverse = link.count(True), link.count(False)
        if forward + reverse < min_packets:
            continue
        if link.a.location is None or link.b.location is None:
            hidden += 1
            continue
        items.append(
            TopologyLink(
                source=link.a.public_key,
                target=link.b.public_key,
                status=link.status,
                packet_count=forward + reverse,
                forward_count=forward,
                reverse_count=reverse,
                snr_avg=link.snr_avg,
                last_seen=link.last_seen,
            )
        )
    items.sort(key=lambda item: -item.packet_count)
    hidden += max(0, len(items) - _MAX_LINKS)
    return TopologyLinks(
        days=days,
        min_packets=min_packets,
        items=items[:_MAX_LINKS],
        hidden_count=hidden,
    )
