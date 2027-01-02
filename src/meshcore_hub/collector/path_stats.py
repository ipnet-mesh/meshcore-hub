"""Aggregate captured flood paths into daily relay and link statistics.

Only flood paths record where a packet has *been*. Direct packets carry the
hops still to come, TRACE packets carry SNR bytes in the path field, and PATH
packets may have fallen back to the route described in their payload, so all
of those are excluded.
"""

import logging
from collections import defaultdict
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import (
    ColumnElement,
    delete,
    func,
    insert,
    literal,
    or_,
    select,
    update,
)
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
from meshcore_hub.common.path_resolver import PathNode, PathStatus
from meshcore_hub.common.route_types import FLOOD_ROUTE_TYPES

logger = logging.getLogger(__name__)

_PAYLOAD_TYPE_PATH = 8
_PAYLOAD_TYPE_TRACE = 9

# A completed day is final once summarised at least this long after midnight,
# leaving time for in-flight packets to get their event_hash backfilled.
_FINALISE_GRACE = timedelta(minutes=5)

# Today is extended with packets first heard since the last pass. The newest are
# left for the next one, so that other observers' copies are counted with them:
# on a busy mesh only 1 packet in 500 is still being heard two minutes later.
_SETTLE = timedelta(minutes=2)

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


# From (inclusive) and until (exclusive).
_Window = tuple[datetime, datetime]

# Who reported a packet, as bits: bit 0 is set if any reception matched the node
# exactly, and bit n + 1 if the n-th observer heard it.
_EXACT = 1

_NEVER = datetime.min.replace(tzinfo=timezone.utc)
_FUTURE = datetime.max.replace(tzinfo=timezone.utc)


@dataclass
class _Seen:
    """Distinct packets, with when one was last heard."""

    packets: set[int] = field(default_factory=set)
    last_seen: datetime = _NEVER

    def add(self, packet: int, heard: datetime) -> None:
        self.packets.add(packet)
        if heard > self.last_seen:
            self.last_seen = heard


@dataclass
class _HashTraffic(_Seen):
    """Packets relayed under one hash."""

    receptions: int = 0
    first: set[int] = field(default_factory=set)
    last: set[int] = field(default_factory=set)


@dataclass
class _ObserverLink(_Seen):
    """Packets an observer heard straight from one hash."""

    snr_total: float = 0.0
    snr_count: int = 0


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

    hashes: dict[str, _HashTraffic] = field(
        default_factory=lambda: defaultdict(_HashTraffic)
    )
    links: dict[tuple[str, str], _Seen] = field(
        default_factory=lambda: defaultdict(_Seen)
    )
    observer_links: dict[tuple[str, str], _ObserverLink] = field(
        default_factory=lambda: defaultdict(_ObserverLink)
    )

    def count_hops(
        self,
        packet: int,
        path: list[str],
        observer_id: Optional[str],
        heard: datetime,
        snr: Optional[float],
    ) -> None:
        """Record one reception's hashes and the links between them."""
        for node_hash in {TOTAL_HASH, *path}:
            traffic = self.hashes[node_hash]
            traffic.add(packet, heard)
            traffic.receptions += 1
        for node_hash in (TOTAL_HASH, path[0]):
            self.hashes[node_hash].first.add(packet)
        for node_hash in (TOTAL_HASH, path[-1]):
            self.hashes[node_hash].last.add(packet)
        for link in zip(path, path[1:]):
            if link[0] != link[1]:
                self.links[link].add(packet, heard)
        if observer_id:
            observed = self.observer_links[path[-1], observer_id]
            observed.add(packet, heard)
            if snr is not None:
                observed.snr_total += snr
                observed.snr_count += 1

    def by_observers(self, packets: dict[int, int]) -> list[dict[str, Any]]:
        """Summarise *packets* into one row per distinct set of observers."""
        rows: dict[int, dict[str, Any]] = {}
        for packet, bits in packets.items():
            heard = self.last_heard[packet]
            row = rows.get(bits >> 1)
            if row is None:
                row = rows[bits >> 1] = {
                    "observer_ids": sorted(
                        observer_id
                        for n, observer_id in enumerate(self.observer_ids)
                        if bits >> (n + 1) & 1
                    ),
                    "packet_count": 0,
                    "inferred_count": 0,
                    "last_seen": heard,
                }
            row["packet_count"] += 1
            row["inferred_count"] += not bits & _EXACT
            row["last_seen"] = max(row["last_seen"], heard)
        return list(rows.values())


def _first_heard_in(window: _Window, receptions: list[Any]) -> list[Any]:
    """Every reception of the packets first heard within *window*."""
    first: dict[str, datetime] = {}
    for row in receptions:
        first[row.identity] = min(row.received_at, first.get(row.identity, _FUTURE))
    return [r for r in receptions if window[0] <= first[r.identity] < window[1]]


def _read_traffic(
    session: Session, day: date, window: Optional[_Window] = None
) -> _DayTraffic:
    """Count the day's hops and match each to a node, using whole paths.

    With a *window*, only packets first heard within it are counted. Everything
    comes from one read, because a busy day has millions of hops.
    """
    start = _day_start(day)
    end = start + timedelta(days=1)
    if window:
        start = max(start, window[0] - _SETTLE)
        end = min(end, window[1] + _SETTLE)
    resolver = load_resolver(session, active_since=_day_start(day) - _ACTIVE_WINDOW)
    observers: dict[Optional[str], Optional[PathNode]] = {
        row.id: resolver.by_public_key(row.public_key)
        for row in session.execute(select(Node.id, Node.public_key))
    }
    receptions: Iterable[Any] = session.execute(
        select(
            func.max(PacketPathHop.observer_node_id).label("observer"),
            func.max(packet_identity()).label("identity"),
            func.max(PacketPathHop.received_at).label("received_at"),
            func.max(RawPacket.snr).label("snr"),
            func.string_agg(
                PacketPathHop.node_hash,
                aggregate_order_by(literal(" "), PacketPathHop.position),
            ).label("path"),
        )
        .join(RawPacket, RawPacket.id == PacketPathHop.raw_packet_id)
        .where(
            PacketPathHop.received_at >= start,
            PacketPathHop.received_at < end,
            *travelled_path_clauses(),
        )
        .group_by(PacketPathHop.raw_packet_id),
        execution_options={"yield_per": 5000},
    )

    if window:
        receptions = _first_heard_in(window, list(receptions))

    traffic = _DayTraffic()
    identities: dict[str, int] = {}
    observer_bits: dict[Optional[str], int] = {None: 0}
    for observer_id, identity, received_at, snr, path in receptions:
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
        hashes = path.split(" ")
        traffic.count_hops(packet, hashes, observer_id, received_at, snr)
        hops = resolver.resolve_path(hashes, observers.get(observer_id))
        for node_hash, (status, node) in zip(hashes, hops):
            if node:
                exact = _EXACT if status is PathStatus.UNIQUE else 0
                traffic.by_node[node.id][packet] |= observer_bit | exact
            elif status is PathStatus.AMBIGUOUS:
                traffic.unmatched[node_hash][packet] |= observer_bit
                traffic.unmatched[TOTAL_HASH][packet] |= observer_bit
            else:
                traffic.heard[node_hash][packet] |= observer_bit
    return traffic


_Rows = dict[str, Any]


def _build_rows(
    session: Session, traffic: _DayTraffic
) -> list[tuple[Any, tuple[str, ...], list[_Rows]]]:
    """Table, identifying columns and rows for each kind of summary."""
    hop_rows = [
        {
            "node_hash": node_hash,
            "packet_count": len(seen.packets),
            "reception_count": seen.receptions,
            "first_hop_count": len(seen.first),
            "last_hop_count": len(seen.last),
            "unmatched_count": len(traffic.unmatched.get(node_hash, ())),
            "last_seen": seen.last_seen,
        }
        for node_hash, seen in traffic.hashes.items()
    ]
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
        {
            "from_hash": from_hash,
            "to_hash": to_hash,
            "packet_count": len(seen.packets),
            "last_seen": seen.last_seen,
        }
        for (from_hash, to_hash), seen in traffic.links.items()
    ]
    observer_rows = [
        {
            "from_hash": from_hash,
            "observer_node_id": observer_id,
            "packet_count": len(link.packets),
            "snr_avg": link.snr_total / link.snr_count if link.snr_count else None,
            "snr_count": link.snr_count,
            "last_seen": link.last_seen,
        }
        for (from_hash, observer_id), link in traffic.observer_links.items()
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

    return [
        (PathHopDaily, ("node_hash",), hop_rows),
        (PathNodeDaily, ("node_id", "observer_ids"), node_rows),
        (
            PathHashObserverDaily,
            ("node_hash", "unmatched", "observer_ids"),
            hash_rows,
        ),
        (PathLinkDaily, ("from_hash", "to_hash"), link_rows),
        (ObserverLinkDaily, ("from_hash", "observer_node_id"), observer_rows),
    ]


def summarise_day(session: Session, day: date, now: datetime) -> int:
    """Replace the summaries for *day*; returns the number of rows written.

    A day with no matching hops is left untouched, so summaries outlive the
    raw packets they came from.
    """
    traffic = _read_traffic(session, day)
    if not traffic.last_heard:
        return 0
    written = 0
    for model, _, rows in _build_rows(session, traffic):
        session.execute(delete(model).where(model.date == day))
        if rows:
            session.execute(
                insert(model),
                [{**row, "date": day, "created_at": now} for row in rows],
            )
        written += len(rows)
    return written


def extend_day(session: Session, day: date, window: _Window, now: datetime) -> int:
    """Add packets first heard in *window* to *day*; returns rows written.

    Much cheaper than a full summary, but approximate: packets heard again long
    after they first were count twice, and earlier ones keep the node they were
    first matched to. Summarising the day once it is over corrects both.
    """
    traffic = _read_traffic(session, day, window)
    if not traffic.last_heard:
        return 0
    written = 0
    for model, key_columns, rows in _build_rows(session, traffic):
        key = _row_key(key_columns)
        existing = {
            key(row): row
            for row in session.execute(
                select(model.__table__).where(model.date == day)
            ).mappings()
        }
        added, changed = [], []
        for row in rows:
            old = existing.get(key(row))
            if old is None:
                added.append({**row, "date": day, "created_at": now})
            else:
                changed.append(
                    {**_add_rows(old, row), "id": old["id"], "created_at": now}
                )
        if added:
            session.execute(insert(model), added)
        if changed:
            session.execute(update(model), changed)
        written += len(rows)
    return written


def _row_key(columns: Sequence[str]) -> Callable[[Any], tuple[Any, ...]]:
    """Identify a row by *columns*, whatever order its observers are in."""

    def key(row: Any) -> tuple[Any, ...]:
        values = (row[column] for column in columns)
        return tuple(tuple(sorted(v)) if isinstance(v, list) else v for v in values)

    return key


def _add_rows(old: Any, new: _Rows) -> _Rows:
    """The counters of two summaries of different packets, combined."""
    total = {
        column: (old[column] or 0) + value
        for column, value in new.items()
        if column.endswith("_count")
    }
    total["last_seen"] = max(old["last_seen"], new["last_seen"])
    if total.get("snr_count"):
        total["snr_avg"] = (
            (old["snr_avg"] or 0) * old["snr_count"]
            + (new["snr_avg"] or 0) * new["snr_count"]
        ) / total["snr_count"]
    return total


def _days_to_summarise(
    session: Session, raw_retention_days: int, now: datetime
) -> tuple[list[date], Optional[datetime]]:
    """Completed days not yet final, oldest first, and when today was last done."""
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
    return days, summarised_at.get(today)


def run_path_stats(
    db: DatabaseManager, raw_retention_days: int, now: datetime | None = None
) -> int:
    """Refresh today's summaries and finalise completed days.

    Each day commits separately, so readers never see a half-replaced day and
    one failure does not discard the others. Returns rows written.
    """
    current = now or datetime.now(timezone.utc)
    today = current.date()
    with db.session_scope() as session:
        days, last_pass = _days_to_summarise(session, raw_retention_days, current)
    window = (
        last_pass - _SETTLE if last_pass else _day_start(today),
        current - _SETTLE,
    )

    written = 0
    for day in [*days, today]:
        try:
            with db.session_scope() as session:
                if day == today:
                    written += extend_day(session, day, window, current)
                else:
                    written += summarise_day(session, day, current)
        except Exception:
            logger.exception("Error summarising packet paths for %s", day)
    return written
