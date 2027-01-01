"""Aggregate captured flood paths into daily relay and link statistics.

Only flood paths record where a packet has *been*. Direct packets carry the
hops still to come, TRACE packets carry SNR bytes in the path field, and PATH
packets may have fallen back to the route described in their payload, so all
of those are excluded.
"""

import logging
from collections import defaultdict
from collections.abc import Hashable, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import ColumnElement, delete, func, insert, literal, or_, select
from sqlalchemy.dialects.postgresql import aggregate_order_by
from sqlalchemy.orm import Session

from meshcore_hub.common.database import DatabaseManager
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
from meshcore_hub.common.path_resolver import Hop, PathNode, PathResolver, PathStatus

logger = logging.getLogger(__name__)

FLOOD_ROUTE_TYPES = ("flood", "transport_flood")
_PAYLOAD_TYPE_PATH = 8
_PAYLOAD_TYPE_TRACE = 9

# A completed day is final once summarised at least this long after midnight,
# leaving time for in-flight packets to get their event_hash backfilled.
_FINALISE_GRACE = timedelta(minutes=5)

# Repeaters silent for this long before a day are not inferred on it.
_ACTIVE_WINDOW = timedelta(days=7)


def travelled_path_clauses() -> tuple[ColumnElement[bool], ...]:
    """Filters on ``RawPacket`` that keep only paths actually travelled."""
    return (
        RawPacket.route_type.in_(FLOOD_ROUTE_TYPES),
        or_(
            RawPacket.payload_type.is_(None),
            RawPacket.payload_type.not_in((_PAYLOAD_TYPE_PATH, _PAYLOAD_TYPE_TRACE)),
        ),
    )


def packet_identity() -> ColumnElement[str]:
    """Identity used to count a packet once however many times it is heard."""
    return func.coalesce(
        PacketPathHop.event_hash,
        PacketPathHop.packet_hash,
        PacketPathHop.raw_packet_id,
    )


def _day_start(day: date) -> datetime:
    return datetime.combine(day, time.min, tzinfo=timezone.utc)


class _PathCache:
    """Paths already resolved for the day last summarised.

    Today is summarised every few minutes and most of its paths have been seen
    before. Everything is dropped when the day or any known repeater changes.
    """

    def __init__(self) -> None:
        self._fingerprint: Hashable = None
        self._hops: dict[Hashable, list[Hop]] = {}

    def use(self, resolver: PathResolver) -> None:
        fingerprint = resolver.fingerprint()
        if fingerprint != self._fingerprint:
            self._fingerprint = fingerprint
            self._hops = {}

    def resolve(
        self, resolver: PathResolver, path: str, observer: Optional[PathNode]
    ) -> list[Hop]:
        key = (path, observer and (observer.public_key, observer.location))
        hops = self._hops.get(key)
        if hops is None:
            hops = self._hops[key] = resolver.resolve_path(path.split(" "), observer)
        return hops


_path_cache = _PathCache()


# Who reported a packet, as bits: bit 0 is set if any reception matched the node
# exactly, and bit n + 1 if the n-th observer heard it.
_EXACT = 1


@dataclass
class _DayTraffic:
    """One day's packets, keyed by a running number, with who reported them."""

    observer_ids: list[str] = field(default_factory=list)
    last_heard: list[datetime] = field(default_factory=list)
    by_node: dict[str, dict[int, int]] = field(
        default_factory=lambda: defaultdict(lambda: defaultdict(int))
    )
    # By hash, with day totals under TOTAL_HASH.
    heard: dict[str, dict[int, int]] = field(
        default_factory=lambda: defaultdict(lambda: defaultdict(int))
    )
    unmatched: dict[str, dict[int, int]] = field(
        default_factory=lambda: defaultdict(lambda: defaultdict(int))
    )

    def by_observers(self, packets: dict[int, int]) -> list[dict[str, Any]]:
        """Summarise *packets* into one row per distinct set of observers."""
        rows: dict[int, dict[str, Any]] = {}
        for packet, bits in packets.items():
            heard = self.last_heard[packet]
            row = rows.get(bits >> 1)
            if row is None:
                row = rows[bits >> 1] = {
                    "observer_ids": [
                        observer_id
                        for n, observer_id in enumerate(self.observer_ids)
                        if bits >> (n + 1) & 1
                    ],
                    "packet_count": 0,
                    "inferred_count": 0,
                    "last_seen": heard,
                }
            row["packet_count"] += 1
            row["inferred_count"] += not bits & _EXACT
            row["last_seen"] = max(row["last_seen"], heard)
        return list(rows.values())


def _credit_nodes(session: Session, day: date) -> _DayTraffic:
    """Match every hop of *day* to a node, using whole paths."""
    start = _day_start(day)
    resolver = load_resolver(session, active_since=start - _ACTIVE_WINDOW)
    _path_cache.use(resolver)
    observers: dict[Optional[str], Optional[PathNode]] = {
        row.id: resolver.by_public_key(row.public_key)
        for row in session.execute(select(Node.id, Node.public_key))
    }
    receptions = session.execute(
        select(
            func.max(PacketPathHop.observer_node_id).label("observer"),
            func.max(packet_identity()).label("identity"),
            func.max(PacketPathHop.received_at).label("received_at"),
            func.string_agg(
                PacketPathHop.node_hash,
                aggregate_order_by(literal(" "), PacketPathHop.position),
            ).label("path"),
        )
        .join(RawPacket, RawPacket.id == PacketPathHop.raw_packet_id)
        .where(
            PacketPathHop.received_at >= start,
            PacketPathHop.received_at < start + timedelta(days=1),
            *travelled_path_clauses(),
        )
        .group_by(PacketPathHop.raw_packet_id),
        execution_options={"yield_per": 5000},
    )

    traffic = _DayTraffic()
    identities: dict[str, int] = {}
    observer_bits: dict[Optional[str], int] = {None: 0}
    for observer_id, identity, received_at, path in receptions:
        packet = identities.setdefault(identity, len(identities))
        if packet == len(traffic.last_heard):
            traffic.last_heard.append(received_at)
        elif received_at > traffic.last_heard[packet]:
            traffic.last_heard[packet] = received_at
        observer_bit = observer_bits.get(observer_id)
        if observer_bit is None:
            traffic.observer_ids.append(observer_id)
            observer_bit = observer_bits[observer_id] = 1 << len(traffic.observer_ids)

        traffic.heard[TOTAL_HASH][packet] |= observer_bit
        hops = _path_cache.resolve(resolver, path, observers.get(observer_id))
        for node_hash, (status, node) in zip(path.split(" "), hops):
            if node:
                exact = _EXACT if status is PathStatus.UNIQUE else 0
                traffic.by_node[node.id][packet] |= observer_bit | exact
            elif status is PathStatus.AMBIGUOUS:
                traffic.unmatched[node_hash][packet] |= observer_bit
                traffic.unmatched[TOTAL_HASH][packet] |= observer_bit
            else:
                traffic.heard[node_hash][packet] |= observer_bit
    return traffic


def summarise_day(session: Session, day: date, now: datetime) -> int:
    """Replace the summaries for *day*; returns the number of rows written.

    A day with no matching hops is left untouched, so summaries outlive the
    raw packets they came from.
    """
    start = _day_start(day)
    hops = (
        select(
            PacketPathHop.raw_packet_id,
            PacketPathHop.position,
            PacketPathHop.node_hash,
            func.lead(PacketPathHop.node_hash)
            .over(
                partition_by=PacketPathHop.raw_packet_id,
                order_by=PacketPathHop.position,
            )
            .label("next_hash"),
            packet_identity().label("identity"),
            PacketPathHop.received_at,
            PacketPathHop.observer_node_id,
            RawPacket.snr,
        )
        .join(RawPacket, RawPacket.id == PacketPathHop.raw_packet_id)
        .where(
            PacketPathHop.received_at >= start,
            PacketPathHop.received_at < start + timedelta(days=1),
            *travelled_path_clauses(),
        )
        .cte("hops")
        .prefix_with("MATERIALIZED", dialect="postgresql")
    )
    c = hops.c
    packets = func.count(c.identity.distinct())
    receptions = func.count(c.raw_packet_id.distinct())
    last_seen = func.max(c.received_at).label("last_seen")
    is_first = c.position == 0
    is_last = c.next_hash.is_(None)

    counts = (
        packets.label("packet_count"),
        receptions.label("reception_count"),
        packets.filter(is_first).label("first_hop_count"),
        packets.filter(is_last).label("last_hop_count"),
        last_seen,
    )
    total = session.execute(select(*counts)).mappings().one()
    if not total["packet_count"]:
        return 0

    hop_rows: list[dict[str, Any]] = [{"node_hash": TOTAL_HASH, **total}]
    hop_rows += [
        dict(row)
        for row in session.execute(
            select(c.node_hash, *counts).group_by(c.node_hash)
        ).mappings()
    ]
    traffic = _credit_nodes(session, day)
    for hop_row in hop_rows:
        hop_row["unmatched_count"] = len(
            traffic.unmatched.get(hop_row["node_hash"], ())
        )
    node_rows = [
        {"node_id": node_id, **row}
        for node_id, seen in traffic.by_node.items()
        for row in traffic.by_observers(seen)
    ]
    hash_rows = [
        {
            "node_hash": node_hash,
            "unmatched": unmatched,
            "observer_ids": row["observer_ids"],
            "packet_count": row["packet_count"],
            "last_seen": row["last_seen"],
        }
        for unmatched, by_hash in ((False, traffic.heard), (True, traffic.unmatched))
        for node_hash, seen in by_hash.items()
        for row in traffic.by_observers(seen)
    ]
    link_rows = [
        dict(row)
        for row in session.execute(
            select(
                c.node_hash.label("from_hash"),
                c.next_hash.label("to_hash"),
                packets.label("packet_count"),
                last_seen,
            )
            .where(c.next_hash.is_not(None), c.next_hash != c.node_hash)
            .group_by(c.node_hash, c.next_hash)
        ).mappings()
    ]
    observer_rows = [
        dict(row)
        for row in session.execute(
            select(
                c.node_hash.label("from_hash"),
                c.observer_node_id,
                packets.label("packet_count"),
                func.avg(c.snr).label("snr_avg"),
                func.count(c.snr).label("snr_count"),
                last_seen,
            )
            .where(is_last, c.observer_node_id.is_not(None))
            .group_by(c.node_hash, c.observer_node_id)
        ).mappings()
    ]

    # Node cleanup may have deleted some of these since the pass began. The lock
    # keeps the others until this commits, without blocking ordinary updates.
    existing = set(
        session.scalars(
            select(Node.id).order_by(Node.id).with_for_update(read=True, key_share=True)
        )
    )
    node_rows = [row for row in node_rows if row["node_id"] in existing]
    observer_rows = [
        row for row in observer_rows if row["observer_node_id"] in existing
    ]

    tables: Sequence[tuple[Any, list[dict[str, Any]]]] = (
        (PathHopDaily, hop_rows),
        (PathNodeDaily, node_rows),
        (PathHashObserverDaily, hash_rows),
        (PathLinkDaily, link_rows),
        (ObserverLinkDaily, observer_rows),
    )
    for model, rows in tables:
        session.execute(delete(model).where(model.date == day))
        if rows:
            session.execute(
                insert(model),
                [{**row, "date": day, "created_at": now} for row in rows],
            )
    return sum(len(rows) for _, rows in tables)


def _days_to_summarise(
    session: Session, raw_retention_days: int, now: datetime
) -> list[date]:
    """Completed days not yet final, oldest first, followed by today."""
    summarised_at: dict[date, datetime] = {
        row.date: row.created_at
        for row in session.execute(
            select(PathHopDaily.date, PathHopDaily.created_at).where(
                PathHopDaily.node_hash == TOTAL_HASH,
                # Days from before observers were recorded are redone.
                PathHopDaily.date.in_(select(PathHashObserverDaily.date)),
            )
        )
    }
    today = now.date()
    raw_cutoff = now - timedelta(days=raw_retention_days)
    days: list[date] = []
    for age in range(raw_retention_days, 0, -1):
        day = today - timedelta(days=age)
        # A partly purged day would undercount and overwrite good totals.
        if _day_start(day) < raw_cutoff:
            continue
        final_at = _day_start(day) + timedelta(days=1) + _FINALISE_GRACE
        done_at = summarised_at.get(day)
        if done_at is None or done_at < final_at:
            days.append(day)
    return [*days, today]


def run_path_stats(
    db: DatabaseManager, raw_retention_days: int, now: datetime | None = None
) -> int:
    """Refresh today's summaries and finalise completed days.

    Each day commits separately, so readers never see a half-replaced day and
    one failure does not discard the others. Returns rows written.
    """
    current = now or datetime.now(timezone.utc)
    with db.session_scope() as session:
        days = _days_to_summarise(session, raw_retention_days, current)

    written = 0
    for day in days:
        try:
            with db.session_scope() as session:
                written += summarise_day(session, day, current)
        except Exception:
            logger.exception("Error summarising packet paths for %s", day)
    return written
