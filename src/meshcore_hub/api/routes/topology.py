"""Repeater insights and topology links, derived from daily path summaries."""

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, HTTPException, Query, Request
from sqlalchemy import String, cast, func, select
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Session

from meshcore_hub.api.auth import RequireRead
from meshcore_hub.api.cache import cached, sorted_query_string
from meshcore_hub.api.dependencies import DbSession
from meshcore_hub.collector.path_stats import packet_identity, travelled_path_clauses
from meshcore_hub.common.config import get_collector_settings
from meshcore_hub.common.models import (
    Node,
    ObserverLinkDaily,
    PacketPathHop,
    PathHashObserverDaily,
    PathHopDaily,
    PathLinkDaily,
    PathNodeDaily,
    RawPacket,
)
from meshcore_hub.common.models.path_stats import TOTAL_HASH
from meshcore_hub.common.path_nodes import load_resolver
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


def _node_key_builder(request: Request) -> str:
    """Include the path: the public key is not part of the query string."""
    return f"topology:{request.url.path}:{sorted_query_string(request)}"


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


@dataclass
class _HashCounts:
    """Packets for one path hash, or for all of them under ``TOTAL_HASH``."""

    packets: int = 0
    unmatched: int = 0
    last_seen: Optional[datetime] = None


def _hash_counts(
    session: Session, since: date, observer_ids: Optional[list[str]]
) -> tuple[dict[str, _HashCounts], int]:
    """Counts per hash, and how many days they cover.

    With *observer_ids*, only packets those observers heard are counted, and
    hashes that were always matched to a node are left out.
    """
    counts: dict[str, _HashCounts] = defaultdict(_HashCounts)
    if observer_ids is None:
        days = 0
        for row in session.execute(
            select(
                PathHopDaily.node_hash,
                func.sum(PathHopDaily.packet_count).label("packets"),
                func.sum(PathHopDaily.unmatched_count).label("unmatched"),
                func.max(PathHopDaily.last_seen).label("last_seen"),
                func.count().label("days"),
            )
            .where(
                PathHopDaily.date >= since, PathHopDaily.unmatched_count.is_not(None)
            )
            .group_by(PathHopDaily.node_hash)
        ):
            counts[row.node_hash] = _HashCounts(
                row.packets, row.unmatched, row.last_seen
            )
            if row.node_hash == TOTAL_HASH:
                days = row.days
        return counts, days

    model = PathHashObserverDaily
    for heard in session.execute(
        select(
            model.node_hash,
            model.unmatched,
            func.sum(model.packet_count).label("packets"),
            func.max(model.last_seen).label("last_seen"),
        )
        .where(
            model.date >= since,
            model.observer_ids.bool_op("&&")(cast(observer_ids, ARRAY(String(36)))),
        )
        .group_by(model.node_hash, model.unmatched)
    ):
        entry = counts[heard.node_hash]
        if heard.unmatched:
            entry.unmatched = heard.packets
        else:
            entry.packets = heard.packets
        entry.last_seen = max(entry.last_seen or heard.last_seen, heard.last_seen)
    covered = session.scalar(
        select(func.count(model.date.distinct())).where(model.date >= since)
    )
    return counts, covered or 0


def _matches(entry: RepeaterStats, text: str) -> bool:
    """Whether a repeater, or a node that may own its hash, fits the search."""
    nodes = [entry.node] if entry.node else entry.candidates
    return any(
        text in (node.name or "").lower() or node.public_key.startswith(text)
        for node in nodes
    ) or any(node_hash.lower().startswith(text) for node_hash in entry.hashes)


def _sorted_repeaters(
    ranked: list[RepeaterStats], sort: Optional[str], order: Optional[str]
) -> list[RepeaterStats]:
    """Reorder a ranking, most packets first unless asked otherwise."""
    if sort == "name":
        # Unnamed entries go last either way.
        named = [e for e in ranked if e.node and e.node.name]
        named.sort(
            key=lambda e: (e.node.name or "").lower() if e.node else "",
            reverse=order == "desc",
        )
        return named + [e for e in ranked if not (e.node and e.node.name)]
    if sort == "last_seen":
        return sorted(ranked, key=lambda e: e.last_seen, reverse=order != "asc")
    return ranked[::-1] if order == "asc" else ranked


@router.get("/repeaters", response_model=RepeaterList)
@cached("topology/repeaters")
def list_repeaters(
    _: RequireRead,
    session: DbSession,
    request: Request,
    days: int = Query(7, ge=1, le=_MAX_DAYS),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    observed_by: Optional[list[str]] = Query(
        None, description="Only count packets heard by these observer public keys"
    ),
    include_ambiguous: bool = Query(
        False, description="Also list hashes that several nodes could own"
    ),
    include_unknown: bool = Query(
        False, description="Also list hashes that match no known node"
    ),
    search: Optional[str] = Query(
        None, description="Search in node names, or the start of keys and hashes"
    ),
    sort: Optional[str] = Query(
        None, description="Sort column: packets, name, last_seen"
    ),
    order: Optional[str] = Query(None, description="asc or desc"),
) -> RepeaterList:
    """Rank repeaters by the distinct flood packets they relayed.

    Packets are credited by exact hash, or by path inference where the path
    clearly favours one node. Only days summarised that way are included.
    """
    since = _since(days)
    observer_ids: Optional[list[str]] = None
    if observed_by:
        observer_ids = list(
            session.scalars(select(Node.id).where(Node.public_key.in_(observed_by)))
        )
    counts, covered_days = _hash_counts(session, since, observer_ids)
    total = counts.pop(TOTAL_HASH, _HashCounts())
    total_packets = total.packets
    days_with_data = covered_days or 1

    def entry(
        status: PathStatus,
        packets: int,
        last_seen: datetime,
        node: Optional[PathNode] = None,
        hashes: Sequence[str] = (),
        candidates: Sequence[PathNode] = (),
        inferred: int = 0,
    ) -> RepeaterStats:
        return RepeaterStats(
            rank=0,
            node=_to_schema(node) if node else None,
            hashes=sorted(hashes, key=len),
            status=status,
            candidates=[_to_schema(n) for n in candidates],
            packet_count=packets,
            inferred_count=inferred,
            share=packets / total_packets if total_packets else 0.0,
            daily_average=packets / days_with_data,
            last_seen=last_seen,
        )

    resolver = load_resolver(session)
    exact_hashes: dict[str, list[str]] = defaultdict(list)
    for node_hash in session.scalars(
        select(PathHopDaily.node_hash.distinct()).where(
            PathHopDaily.date >= since, PathHopDaily.node_hash != TOTAL_HASH
        )
    ):
        if resolver.status(node_hash) is PathStatus.UNIQUE:
            owner = resolver.candidates(node_hash)[0]
            exact_hashes[owner.public_key].append(node_hash)

    ambiguous: list[RepeaterStats] = []
    unknown: list[RepeaterStats] = []
    for node_hash, seen in counts.items():
        if seen.last_seen is None:
            continue
        status = resolver.status(node_hash)
        if status is PathStatus.UNKNOWN and seen.packets:
            unknown.append(
                entry(status, seen.packets, seen.last_seen, hashes=[node_hash])
            )
        elif status is PathStatus.AMBIGUOUS and seen.unmatched:
            ambiguous.append(
                entry(
                    status,
                    seen.unmatched,
                    seen.last_seen,
                    hashes=[node_hash],
                    candidates=resolver.candidates(node_hash),
                )
            )

    ranked: list[RepeaterStats] = []
    credits = (
        select(
            Node.public_key,
            func.sum(PathNodeDaily.packet_count).label("packets"),
            func.sum(PathNodeDaily.inferred_count).label("inferred"),
            func.max(PathNodeDaily.last_seen).label("last_seen"),
        )
        .join(Node, Node.id == PathNodeDaily.node_id)
        .where(PathNodeDaily.date >= since)
        .group_by(Node.public_key)
    )
    if observer_ids is not None:
        credits = credits.where(
            PathNodeDaily.observer_ids.bool_op("&&")(
                cast(observer_ids, ARRAY(String(36)))
            )
        )
    for credited in session.execute(credits):
        node = resolver.by_public_key(credited.public_key)
        if node is None:  # Added since the resolver was loaded.
            continue
        ranked.append(
            entry(
                PathStatus.INFERRED if credited.inferred else PathStatus.UNIQUE,
                credited.packets,
                credited.last_seen,
                node=node,
                hashes=exact_hashes[node.public_key],
                inferred=credited.inferred,
            )
        )
    if include_ambiguous:
        ranked += ambiguous
    if include_unknown:
        ranked += unknown
    ranked.sort(
        key=lambda e: (-e.packet_count, e.node.public_key if e.node else e.hashes[0])
    )
    for rank, ranked_entry in enumerate(ranked, start=1):
        ranked_entry.rank = rank
    if search:
        ranked = [e for e in ranked if _matches(e, search.strip().lower())]
    ranked = _sorted_repeaters(ranked, sort, order)
    return RepeaterList(
        days=days,
        total_packets=total_packets,
        unmatched_packets=total.unmatched,
        total=len(ranked),
        ambiguous_count=len(ambiguous),
        unknown_count=len(unknown),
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

    Packet counts match the repeater ranking. Hop shares and hourly activity
    use only hashes that identify this node alone.
    """
    resolver = load_resolver(session)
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
    observed: set[str] = set()
    exact_packets = first_hops = last_hops = 0
    for row in rows:
        observed.add(row.node_hash)
        if row.node_hash in shared:
            continue
        exact_packets += row.packet_count
        first_hops += row.first_hop_count
        last_hops += row.last_hop_count

    credited = {
        row.date: row
        for row in session.execute(
            select(
                PathNodeDaily.date,
                func.sum(PathNodeDaily.packet_count).label("packets"),
                func.sum(PathNodeDaily.inferred_count).label("inferred"),
                func.max(PathNodeDaily.last_seen).label("last_seen"),
            )
            .where(PathNodeDaily.node_id == node.id, PathNodeDaily.date >= since)
            .group_by(PathNodeDaily.date)
        )
    }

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
        packet_count=sum(row.packets for row in credited.values()),
        inferred_count=sum(row.inferred for row in credited.values()),
        first_hop_share=first_hops / exact_packets if exact_packets else 0.0,
        last_hop_share=last_hops / exact_packets if exact_packets else 0.0,
        last_seen=max((row.last_seen for row in credited.values()), default=None),
        daily=[
            RelayDailyPoint(
                date=day, count=credited[day].packets if day in credited else 0
            )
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
    links, unresolved = _collect_links(session, load_resolver(session), _since(days))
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
