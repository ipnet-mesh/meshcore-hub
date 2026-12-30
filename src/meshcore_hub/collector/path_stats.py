"""Aggregate captured flood paths into daily relay and link statistics.

Only flood paths record where a packet has *been*. Direct packets carry the
hops still to come, TRACE packets carry SNR bytes in the path field, and PATH
packets may have fallen back to the route described in their payload, so all
of those are excluded.
"""

import logging
from collections.abc import Sequence
from datetime import date, datetime, time, timedelta, timezone
from typing import Any

from sqlalchemy import ColumnElement, delete, func, insert, or_, select
from sqlalchemy.orm import Session

from meshcore_hub.common.database import DatabaseManager
from meshcore_hub.common.models import (
    ObserverLinkDaily,
    PacketPathHop,
    PathHopDaily,
    PathLinkDaily,
    RawPacket,
)
from meshcore_hub.common.models.path_stats import TOTAL_HASH

logger = logging.getLogger(__name__)

FLOOD_ROUTE_TYPES = ("flood", "transport_flood")
_PAYLOAD_TYPE_PATH = 8
_PAYLOAD_TYPE_TRACE = 9

# A completed day is final once summarised at least this long after midnight,
# leaving time for in-flight packets to get their event_hash backfilled.
_FINALISE_GRACE = timedelta(minutes=5)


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

    tables: Sequence[tuple[Any, list[dict[str, Any]]]] = (
        (PathHopDaily, hop_rows),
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
    return len(hop_rows) + len(link_rows) + len(observer_rows)


def _days_to_summarise(
    session: Session, raw_retention_days: int, now: datetime
) -> list[date]:
    """Completed days not yet final, oldest first, followed by today."""
    summarised_at: dict[date, datetime] = {
        row.date: row.created_at
        for row in session.execute(
            select(PathHopDaily.date, PathHopDaily.created_at).where(
                PathHopDaily.node_hash == TOTAL_HASH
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
