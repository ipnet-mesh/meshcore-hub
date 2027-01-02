"""Tests for permanent activity statistics."""

from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import delete, select

from meshcore_hub.collector import activity_stats
from meshcore_hub.collector.activity_stats import run_activity_stats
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

_NOW = datetime(2026, 7, 12, 12, 0, tzinfo=timezone.utc)
_YESTERDAY = date(2026, 7, 11)
_A = "a" * 64
_B = "b" * 64


def _ago(days, hour=10):
    return (_NOW - timedelta(days=days)).replace(hour=hour)


def _run(db, now=_NOW, events=30, packets=2, capture=True):
    return run_activity_stats(
        db,
        event_retention_days=events,
        packet_retention_days=packets,
        capture_packets=capture,
        now=now,
    )


def _add(db, *rows):
    with db.session_scope() as session:
        session.add_all(rows)


def _advert(at, key=_A, route_type="flood"):
    return Advertisement(public_key=key, received_at=at, route_type=route_type)


def _message(at, channel=None):
    return Message(
        message_type="contact" if channel is None else "channel",
        channel_idx=channel,
        text="hi",
        received_at=at,
    )


def _hourly(db, day=_YESTERDAY):
    with db.session_scope() as session:
        return {
            (r.metric, r.key, r.hour): r.count
            for r in session.scalars(
                select(ActivityHourly).where(ActivityHourly.date == day)
            )
        }


def _days(db, column=ActivityDay.events_recorded_at):
    with db.session_scope() as session:
        return list(
            session.scalars(
                select(ActivityDay.date)
                .where(column.is_not(None))
                .order_by(ActivityDay.date)
            )
        )


def _day(db, day=_YESTERDAY):
    with db.session_scope() as session:
        row = session.get(ActivityDay, day)
        return (row.nodes_total, row.nodes_new)


def test_nothing_held_records_nothing(db_manager):
    assert _run(db_manager) == 0
    assert _days(db_manager) == []


def test_counts_by_hour_and_key(db_manager):
    _add(
        db_manager,
        _advert(_ago(5)),
        _advert(_ago(1, 3)),
        _advert(_ago(1, 3), route_type=None),
        _advert(_ago(1, 4)),
        _advert(_ago(1, 4), route_type="direct"),
        _advert(_ago(0)),
        _message(_ago(1, 23), channel=17),
        _message(_ago(1, 23), channel=17),
        _message(_ago(1, 23), channel=5),
        _message(_ago(1, 0)),
    )
    _run(db_manager)
    assert _hourly(db_manager) == {
        ("advert", "", 3): 2,
        ("advert", "", 4): 1,
        ("message", "17", 23): 2,
        ("message", "5", 23): 1,
        ("message", "direct", 0): 1,
    }
    # Today is not over yet.
    assert _hourly(db_manager, _NOW.date()) == {}


def test_counts_packets_by_type_and_width(db_manager):
    _add(
        db_manager,
        RawPacket(received_at=_ago(3)),
        RawPacket(received_at=_ago(1), event_type="advertisement", path_hash_bytes=2),
        RawPacket(received_at=_ago(1), event_type="advertisement", path_hash_bytes=1),
        RawPacket(received_at=_ago(1)),
    )
    _run(db_manager)
    assert _hourly(db_manager) == {
        ("packet_type", "advertisement", 10): 2,
        ("packet_type", "unknown", 10): 1,
        ("packet_width", "1", 10): 1,
        ("packet_width", "2", 10): 1,
    }
    assert _days(db_manager, ActivityDay.packets_recorded_at) == [_YESTERDAY]


def test_backfills_complete_days_only(db_manager):
    """The day the data starts on is skipped; quiet days in between are not."""
    _add(db_manager, _advert(_ago(4)), _advert(_ago(1)))
    _run(db_manager)
    assert _days(db_manager) == [date(2026, 7, d) for d in (9, 10, 11)]
    assert _hourly(db_manager, date(2026, 7, 10)) == {}


def test_skips_days_reached_by_retention(db_manager):
    _add(db_manager, *(_advert(_ago(days)) for days in range(1, 10)))
    _run(db_manager, events=3)
    # Retention reaches 9 July at noon, so 10 July is the first intact day.
    assert _days(db_manager) == [date(2026, 7, 10), _YESTERDAY]


def test_backfills_everything_without_retention(db_manager):
    _add(db_manager, _advert(_ago(100)))
    _run(db_manager, events=None)
    assert len(_days(db_manager)) == 99


def test_waits_for_late_events_after_midnight(db_manager):
    _add(db_manager, _advert(_ago(3)))
    midnight = _NOW.replace(hour=0)
    _run(db_manager, now=midnight + timedelta(minutes=4))
    assert _YESTERDAY not in _days(db_manager)
    _run(db_manager, now=midnight + timedelta(minutes=6))
    assert _YESTERDAY in _days(db_manager)


def test_recorded_days_survive_purging(db_manager):
    _add(db_manager, _advert(_ago(2)), _advert(_ago(1)))
    _run(db_manager)
    before = _hourly(db_manager)
    with db_manager.session_scope() as session:
        session.execute(delete(Advertisement))
    assert _run(db_manager) == 0
    assert _hourly(db_manager) == before

    # Quiet days are still recorded afterwards.
    _run(db_manager, now=_NOW + timedelta(days=2))
    assert _days(db_manager)[-1] == date(2026, 7, 13)


def test_packets_need_capture(db_manager):
    _add(db_manager, RawPacket(received_at=_ago(3)), RawPacket(received_at=_ago(1)))
    _run(db_manager, capture=False)
    assert _days(db_manager, ActivityDay.packets_recorded_at) == []


def test_day_without_packets_is_not_recorded_as_zero(db_manager):
    _add(db_manager, RawPacket(received_at=_ago(4)), RawPacket(received_at=_ago(1)))
    _run(db_manager, packets=30)
    assert _days(db_manager, ActivityDay.packets_recorded_at) == [_YESTERDAY]


def test_node_activity(db_manager):
    _add(db_manager, Node(id="obs", public_key=_B, created_at=_ago(50)))
    _add(
        db_manager,
        _advert(_ago(2)),
        _advert(_ago(1)),
        _advert(_ago(1)),
        _advert(_ago(1), key=_B),
        *(
            EventObserver(
                event_type="message",
                event_hash=event_hash,
                observer_node_id="obs",
                observed_at=_ago(1),
            )
            for event_hash in ("1", "2", "3")
        ),
    )
    _run(db_manager)
    with db_manager.session_scope() as session:
        rows = {
            r.public_key: (r.advert_count, r.heard_count)
            for r in session.scalars(select(NodeActivityDaily))
        }
    assert rows == {_A: (2, 0), _B: (1, 3)}


def test_returning_node_is_not_new(db_manager):
    """Cleanup removes inactive nodes, which are created again on their return."""
    _add(
        db_manager,
        Node(public_key="c" * 64, created_at=_ago(40)),
        Node(public_key=_A, created_at=_ago(1)),
        Node(public_key=_B, created_at=_ago(1)),
        Node(public_key="d" * 64, created_at=_ago(0)),
        NodeActivityDaily(
            date=date(2026, 3, 1), public_key=_A, advert_count=1, heard_count=0
        ),
        _advert(_ago(2)),
    )
    _run(db_manager)
    assert _day(db_manager) == (3, 1)


def test_one_failing_day_does_not_stop_others(db_manager, monkeypatch):
    _add(db_manager, _advert(_ago(4)))
    real = activity_stats.record_events

    def record_events(session, day, now):
        result = real(session, day, now)
        if day == date(2026, 7, 10):
            raise RuntimeError("boom")
        return result

    monkeypatch.setattr(activity_stats, "record_events", record_events)
    assert _run(db_manager) == 2
    assert _days(db_manager) == [date(2026, 7, 9), _YESTERDAY]

    monkeypatch.undo()
    assert _run(db_manager) == 1
    assert len(_days(db_manager)) == 3


@pytest.mark.parametrize("day", [1, 2])
def test_retention_of_one_day_never_records_packets(db_manager, day):
    _add(db_manager, *(RawPacket(received_at=_ago(d)) for d in range(3)))
    now = _NOW.replace(day=12 + day, hour=0, minute=10)
    _run(db_manager, packets=1, now=now)
    assert _days(db_manager, ActivityDay.packets_recorded_at) == []
