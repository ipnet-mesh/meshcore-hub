"""Summarise each completed UTC day into permanent activity statistics.

A day is recorded once, shortly after it ends, and only while everything from it
is still held. Recorded days are never touched again, so they outlive the events
they came from.
"""

import logging
from collections.abc import Sequence
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import (
    ColumnElement,
    Select,
    String,
    case,
    cast,
    delete,
    func,
    insert,
    literal,
    select,
    text,
    union_all,
)
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import InstrumentedAttribute, Session

from meshcore_hub.common.database import DatabaseManager
from meshcore_hub.common.models import (
    ActivityDay,
    ActivityHourly,
    Advertisement,
    EventObserver,
    Message,
    Node,
    NodeActivityDaily,
    RawPacket,
)
from meshcore_hub.common.models.activity_stats import (
    MESSAGE_DIRECT,
    METRIC_ADVERT,
    METRIC_MESSAGE,
    METRIC_PACKET_TYPE,
    METRIC_PACKET_WIDTH,
    PACKET_TYPE_UNKNOWN,
)
from meshcore_hub.common.route_types import flood_adverts

logger = logging.getLogger(__name__)

# Time left after midnight for the day's last events to be stored.
_GRACE = timedelta(minutes=5)


def _day_start(day: date) -> datetime:
    return datetime.combine(day, time.min, tzinfo=timezone.utc)


def _within(column: InstrumentedAttribute[datetime], day: date) -> ColumnElement[bool]:
    start = _day_start(day)
    return (column >= start) & (column < start + timedelta(days=1))


def _insert_hourly(
    session: Session,
    day: date,
    metric: str,
    key: ColumnElement[Any],
    received_at: InstrumentedAttribute[datetime],
    *where: ColumnElement[bool],
) -> None:
    """Count the day's rows by hour and *key*."""
    hour = func.extract("hour", received_at)
    session.execute(
        insert(ActivityHourly).from_select(
            ["date", "hour", "metric", "key", "count"],
            select(literal(day), hour, literal(metric), key, func.count()).where(
                _within(received_at, day), *where
            )
            # By position, as Postgres does not match repeated bind parameters.
            .group_by(text("2"), text("4")),
        )
    )


def _clear_hourly(session: Session, day: date, *metrics: str) -> None:
    session.execute(
        delete(ActivityHourly).where(
            ActivityHourly.date == day, ActivityHourly.metric.in_(metrics)
        )
    )


def _save_day(session: Session, day: date, **values: Any) -> None:
    session.execute(
        pg_insert(ActivityDay)
        .values(date=day, **values)
        .on_conflict_do_update(index_elements=[ActivityDay.date], set_=values)
    )


def _node_activity(day: date) -> Select[Any]:
    """Adverts sent and events heard, per public key."""
    adverts = (
        select(
            func.lower(Advertisement.public_key).label("public_key"),
            func.count().label("adverts"),
            literal(0).label("heard"),
        )
        .where(_within(Advertisement.received_at, day), flood_adverts())
        .group_by(func.lower(Advertisement.public_key))
    )
    heard = (
        select(Node.public_key, literal(0), func.count())
        .join(EventObserver, EventObserver.observer_node_id == Node.id)
        .where(_within(EventObserver.observed_at, day))
        .group_by(Node.public_key)
    )
    both = union_all(adverts, heard).subquery()
    return select(
        literal(day),
        both.c.public_key,
        func.sum(both.c.adverts),
        func.sum(both.c.heard),
    ).group_by(both.c.public_key)


def record_events(session: Session, day: date, now: datetime) -> bool:
    """Record the day's adverts, messages and nodes."""
    _clear_hourly(session, day, METRIC_ADVERT, METRIC_MESSAGE)
    _insert_hourly(
        session,
        day,
        METRIC_ADVERT,
        literal(""),
        Advertisement.received_at,
        flood_adverts(),
    )
    channel = case(
        (
            (Message.message_type == "channel") & Message.channel_idx.is_not(None),
            cast(Message.channel_idx, String),
        ),
        else_=MESSAGE_DIRECT,
    )
    _insert_hourly(session, day, METRIC_MESSAGE, channel, Message.received_at)

    session.execute(delete(NodeActivityDaily).where(NodeActivityDaily.date == day))
    session.execute(
        insert(NodeActivityDaily).from_select(
            ["date", "public_key", "advert_count", "heard_count"], _node_activity(day)
        )
    )

    # A node that was removed while inactive is created again on its return.
    seen_before = select(NodeActivityDaily.public_key).where(
        NodeActivityDaily.date < day
    )
    _save_day(
        session,
        day,
        events_recorded_at=now,
        nodes_total=session.scalar(
            select(func.count(Node.id)).where(
                Node.created_at < _day_start(day) + timedelta(days=1)
            )
        ),
        nodes_new=session.scalar(
            select(func.count(Node.id)).where(
                _within(Node.created_at, day), Node.public_key.not_in(seen_before)
            )
        ),
    )
    return True


def record_packets(session: Session, day: date, now: datetime) -> bool:
    """Record the day's packet receptions.

    A day without any stays unrecorded, as capture was most likely off.
    """
    received = select(RawPacket.id).where(_within(RawPacket.received_at, day))
    if session.scalar(received.limit(1)) is None:
        return False
    _clear_hourly(session, day, METRIC_PACKET_TYPE, METRIC_PACKET_WIDTH)
    _insert_hourly(
        session,
        day,
        METRIC_PACKET_TYPE,
        func.coalesce(RawPacket.event_type, PACKET_TYPE_UNKNOWN),
        RawPacket.received_at,
    )
    _insert_hourly(
        session,
        day,
        METRIC_PACKET_WIDTH,
        cast(RawPacket.path_hash_bytes, String),
        RawPacket.received_at,
        RawPacket.path_hash_bytes.is_not(None),
    )
    _save_day(session, day, packets_recorded_at=now)
    return True


def _days_due(
    session: Session,
    recorded_at: InstrumentedAttribute[Optional[datetime]],
    sources: Sequence[InstrumentedAttribute[datetime]],
    retention_days: Optional[int],
    now: datetime,
) -> list[date]:
    """Completed, unrecorded days of which nothing has been purged, oldest first."""
    recorded = set(
        session.scalars(select(ActivityDay.date).where(recorded_at.is_not(None)))
    )
    # Data may have been missing for part of the day it starts on. Once recording
    # is under way, later days are complete even if nothing was received.
    starts = [
        oldest.astimezone(timezone.utc).date()
        for source in sources
        if (oldest := session.scalar(select(func.min(source)))) is not None
    ]
    if recorded:
        starts.append(max(recorded))
    if not starts:
        return []

    day = min(starts) + timedelta(days=1)
    if retention_days is not None:
        cutoff = now - timedelta(days=retention_days)
        # The first day that starts after the cutoff.
        day = max(day, cutoff.date() + timedelta(days=1))
    end = (now - _GRACE).date()
    due = []
    while day < end:
        if day not in recorded:
            due.append(day)
        day += timedelta(days=1)
    return due


def run_activity_stats(
    db: DatabaseManager,
    *,
    event_retention_days: Optional[int],
    packet_retention_days: Optional[int],
    capture_packets: bool,
    now: Optional[datetime] = None,
) -> int:
    """Record every completed day that is due; returns how many were recorded.

    Retention is None when nothing is purged. Each day commits separately, so
    one failure does not hold back the others.
    """
    current = now or datetime.now(timezone.utc)
    with db.session_scope() as session:
        due = [
            (record_events, day)
            for day in _days_due(
                session,
                ActivityDay.events_recorded_at,
                (Advertisement.received_at, Message.received_at),
                event_retention_days,
                current,
            )
        ]
        if capture_packets:
            due += [
                (record_packets, day)
                for day in _days_due(
                    session,
                    ActivityDay.packets_recorded_at,
                    (RawPacket.received_at,),
                    packet_retention_days,
                    current,
                )
            ]

    count = 0
    for record, day in due:
        try:
            with db.session_scope() as session:
                count += record(session, day, current)
        except Exception:
            logger.exception("Error in %s for %s", record.__name__, day)
    return count
