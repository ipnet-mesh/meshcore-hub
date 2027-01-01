"""Tests for daily packet path summaries."""

from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import delete, func, select

from meshcore_hub.collector import path_stats
from meshcore_hub.collector.path_stats import run_path_stats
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

_NOW = datetime(2026, 7, 12, 12, 0, tzinfo=timezone.utc)
_TODAY = date(2026, 7, 12)
# Old enough for a pass at _NOW to count it.
_SETTLED = _NOW - timedelta(minutes=5)


def _receive(db, packet_hash, path, *, ts=_SETTLED, observer=None, **raw):
    raw = {"route_type": "flood", **raw}
    with db.session_scope() as session:
        packet = RawPacket(
            packet_hash=packet_hash, received_at=ts, observer_node_id=observer, **raw
        )
        session.add(packet)
        session.flush()
        for position, node_hash in enumerate(path):
            session.add(
                PacketPathHop(
                    raw_packet_id=packet.id,
                    position=position,
                    node_hash=node_hash,
                    packet_hash=packet_hash,
                    received_at=ts,
                    observer_node_id=observer,
                )
            )


def _hops(db, day=_TODAY):
    with db.session_scope() as session:
        return {
            r.node_hash: (
                r.packet_count,
                r.reception_count,
                r.first_hop_count,
                r.last_hop_count,
            )
            for r in session.scalars(
                select(PathHopDaily).where(PathHopDaily.date == day)
            )
        }


def _links(db):
    with db.session_scope() as session:
        return {
            (r.from_hash, r.to_hash): r.packet_count
            for r in session.scalars(select(PathLinkDaily))
        }


@pytest.fixture
def observer(db_manager):
    with db_manager.session_scope() as session:
        node = Node(public_key="ee" * 32)
        session.add(node)
        session.flush()
        return node.id


def test_summarises_hops_links_and_snr(db_manager, observer):
    _receive(db_manager, "p1", ["AA", "BB"], observer=observer, snr=4.0)
    _receive(db_manager, "p1", ["AA", "CC", "BB"], observer=observer, snr=8.0)
    _receive(db_manager, "p2", ["BB"], observer=observer)

    run_path_stats(db_manager, 2, now=_NOW)

    assert _hops(db_manager) == {
        TOTAL_HASH: (2, 3, 2, 2),
        "AA": (1, 2, 1, 0),
        "BB": (2, 3, 1, 2),
        "CC": (1, 1, 0, 0),
    }
    assert _links(db_manager) == {("AA", "BB"): 1, ("AA", "CC"): 1, ("CC", "BB"): 1}
    with db_manager.session_scope() as session:
        row = session.scalars(select(ObserverLinkDaily)).one()
        assert (row.from_hash, row.packet_count) == ("BB", 2)
        assert (row.snr_avg, row.snr_count) == (6.0, 2)


@pytest.mark.parametrize(
    "raw",
    [
        {"route_type": "direct"},
        {"route_type": "transport_direct"},
        {"route_type": None},
        {"payload_type": 8},
        {"payload_type": 9},
    ],
)
def test_ignores_paths_not_travelled(db_manager, raw):
    _receive(db_manager, "p1", ["AA", "BB"], **raw)
    assert run_path_stats(db_manager, 2, now=_NOW) == 0
    assert _hops(db_manager) == {}


def test_repeated_hash_is_not_a_link(db_manager):
    _receive(db_manager, "p1", ["AA", "AA", "BB"])
    run_path_stats(db_manager, 2, now=_NOW)
    assert _links(db_manager) == {("AA", "BB"): 1}


def test_rerun_adds_only_new_packets(db_manager, observer):
    later = _NOW + timedelta(minutes=10)
    _receive(db_manager, "p1", ["AA", "BB"], observer=observer, snr=4.0)
    run_path_stats(db_manager, 2, now=_NOW)
    run_path_stats(db_manager, 2, now=_NOW)
    assert _hops(db_manager)["AA"] == (1, 1, 1, 0)

    _receive(db_manager, "p2", ["AA", "BB"], observer=observer, snr=10.0, ts=_NOW)
    _receive(db_manager, "p3", ["CC"], ts=_NOW)
    run_path_stats(db_manager, 2, now=later)
    run_path_stats(db_manager, 2, now=later)
    hops = _hops(db_manager)
    assert hops["AA"] == (2, 2, 2, 0)
    assert hops["CC"] == (1, 1, 1, 1)
    assert hops[TOTAL_HASH] == (3, 3, 3, 3)
    assert _links(db_manager) == {("AA", "BB"): 2}
    with db_manager.session_scope() as session:
        link = session.scalars(select(ObserverLinkDaily)).one()
        assert (link.packet_count, link.snr_avg, link.snr_count) == (2, 7.0, 2)
        # Same observers, so the counts share a row.
        totals = session.scalars(
            select(PathHashObserverDaily.packet_count).where(
                PathHashObserverDaily.node_hash == TOTAL_HASH,
                PathHashObserverDaily.observer_ids.any(observer),
            )
        ).all()
    assert totals == [2]


def test_packet_heard_across_two_passes_is_counted_once(db_manager):
    """Its copies may straddle the point where one pass ends."""
    cutoff = _NOW - path_stats._SETTLE
    _receive(db_manager, "p1", ["AA"], ts=cutoff - timedelta(seconds=5))
    _receive(db_manager, "p1", ["BB"], ts=cutoff + timedelta(seconds=5))
    _receive(db_manager, "p2", ["AA"], ts=cutoff + timedelta(seconds=5))
    run_path_stats(db_manager, 2, now=_NOW)
    assert {h: n[0] for h, n in _hops(db_manager).items()} == {
        TOTAL_HASH: 1,
        "AA": 1,
        "BB": 1,
    }
    run_path_stats(db_manager, 2, now=_NOW + timedelta(minutes=10))
    assert {h: n[0] for h, n in _hops(db_manager).items()} == {
        TOTAL_HASH: 2,
        "AA": 2,
        "BB": 1,
    }


def test_completed_day_is_finalised_once(db_manager):
    late = datetime(2026, 7, 12, 23, 59, tzinfo=timezone.utc)
    _receive(db_manager, "p1", ["AA"], ts=late - timedelta(hours=1))
    run_path_stats(db_manager, 2, now=late - timedelta(minutes=30))
    # Arrives after the day's last sweep; the next day's sweep includes it.
    _receive(db_manager, "p2", ["AA"], ts=late)
    next_day = late + timedelta(minutes=20)
    run_path_stats(db_manager, 2, now=next_day)
    assert _hops(db_manager)["AA"][0] == 2

    # Once final, a partial purge of raw packets must not change it.
    with db_manager.session_scope() as session:
        session.execute(delete(RawPacket).where(RawPacket.packet_hash == "p1"))
    run_path_stats(db_manager, 2, now=next_day + timedelta(hours=1))
    assert _hops(db_manager)["AA"][0] == 2


def test_partly_purged_day_is_skipped(db_manager):
    _receive(db_manager, "p1", ["AA"], ts=_NOW - timedelta(days=2) + timedelta(hours=1))
    run_path_stats(db_manager, 2, now=_NOW)
    assert _hops(db_manager, _TODAY - timedelta(days=2)) == {}


@pytest.fixture
def relays(db_manager):
    """Two repeaters sharing hash AA, one near the observer and one far away."""
    with db_manager.session_scope() as session:
        observer = Node(public_key="ee" * 32, lat=52.0, lon=1.0)
        near = Node(
            public_key="aa11" * 16,
            adv_type="repeater",
            lat=52.1,
            lon=1.0,
            last_seen=_NOW,
        )
        far = Node(
            public_key="aa22" * 16,
            adv_type="repeater",
            lat=57.0,
            lon=-4.0,
            last_seen=_NOW,
        )
        session.add_all([observer, near, far])
        session.flush()
        return {"observer": observer.id, "near": near.id, "far": far.id}


def _credits(db, observer=None):
    """(packets, inferred) per node, optionally as heard by one observer."""
    query = select(
        PathNodeDaily.node_id,
        func.sum(PathNodeDaily.packet_count),
        func.sum(PathNodeDaily.inferred_count),
    ).group_by(PathNodeDaily.node_id)
    if observer:
        query = query.where(PathNodeDaily.observer_ids.any(observer))
    with db.session_scope() as session:
        return {node: (n, inferred) for node, n, inferred in session.execute(query)}


def _unmatched(db):
    with db.session_scope() as session:
        return {
            r.node_hash: r.unmatched_count
            for r in session.scalars(select(PathHopDaily))
        }


def test_credits_nodes_once_per_packet(db_manager, relays):
    seen = {"observer": relays["observer"]}
    _receive(db_manager, "inferred", ["AA"], **seen)
    _receive(db_manager, "inferred", ["AA"], **seen)
    # Heard both ways: the exact match wins.
    _receive(db_manager, "both", ["AA"], **seen)
    _receive(db_manager, "both", ["AA11"], **seen)
    _receive(db_manager, "both", ["AA"], **seen)
    run_path_stats(db_manager, 2, now=_NOW)
    assert _credits(db_manager) == {relays["near"]: (2, 1)}
    assert _unmatched(db_manager) == {TOTAL_HASH: 0, "AA": 0, "AA11": 0}


def test_counts_unmatched_packets(db_manager, relays):
    _receive(db_manager, "p1", ["AA"])
    _receive(db_manager, "p1", ["AA"])
    _receive(db_manager, "p2", ["AA22"])
    run_path_stats(db_manager, 2, now=_NOW)
    assert _credits(db_manager) == {relays["far"]: (1, 0)}
    assert _unmatched(db_manager) == {TOTAL_HASH: 1, "AA": 1, "AA22": 0}


def test_days_without_node_credits_are_redone(db_manager, relays):
    yesterday = _NOW - timedelta(days=1)
    _receive(db_manager, "p1", ["AA11"], ts=yesterday)
    run_path_stats(db_manager, 2, now=_NOW)
    with db_manager.session_scope() as session:
        session.execute(delete(PathNodeDaily))
    run_path_stats(db_manager, 2, now=_NOW)
    assert _credits(db_manager) == {}  # Already final, so left alone.

    with db_manager.session_scope() as session:
        session.execute(delete(PathHashObserverDaily))
    run_path_stats(db_manager, 2, now=_NOW)
    assert _credits(db_manager) == {relays["near"]: (1, 0)}


def test_finalising_a_day_notices_a_changed_repeater(db_manager, relays):
    """Until then, packets keep the repeater they were first matched to."""
    _receive(db_manager, "p1", ["AA"], observer=relays["observer"])
    run_path_stats(db_manager, 2, now=_NOW)
    assert _credits(db_manager) == {relays["near"]: (1, 1)}
    with db_manager.session_scope() as session:
        near, far = (session.get(Node, relays[k]) for k in ("near", "far"))
        near.lat, near.lon, far.lat, far.lon = far.lat, far.lon, near.lat, near.lon
    run_path_stats(db_manager, 2, now=_NOW + timedelta(minutes=10))
    assert _credits(db_manager) == {relays["near"]: (1, 1)}
    run_path_stats(db_manager, 2, now=_NOW + timedelta(days=1))
    assert _credits(db_manager) == {relays["far"]: (1, 1)}


def test_credits_are_split_by_observer_set(db_manager, relays):
    first = relays["observer"]
    with db_manager.session_scope() as session:
        other = Node(public_key="dd" * 32)
        session.add(other)
        session.flush()
        second = other.id
    near, far = relays["near"], relays["far"]
    # Both hear p1 through the near repeater; only the second also via the far.
    _receive(db_manager, "p1", ["AA11"], observer=first)
    _receive(db_manager, "p1", ["AA11", "AA22"], observer=second)
    _receive(db_manager, "p2", ["AA11"], observer=second)
    _receive(db_manager, "p3", ["AA11"])
    run_path_stats(db_manager, 2, now=_NOW)

    assert _credits(db_manager) == {near: (3, 0), far: (1, 0)}
    assert _credits(db_manager, first) == {near: (1, 0)}
    assert _credits(db_manager, second) == {near: (2, 0), far: (1, 0)}
    with db_manager.session_scope() as session:
        sets = {
            frozenset(ids): n
            for ids, n in session.execute(
                select(PathNodeDaily.observer_ids, PathNodeDaily.packet_count).where(
                    PathNodeDaily.node_id == near
                )
            )
        }
    assert sets == {
        frozenset({first, second}): 1,
        frozenset({second}): 1,
        frozenset(): 1,
    }


def test_unmatched_and_unknown_hashes_record_observers(db_manager, relays):
    with db_manager.session_scope() as session:
        unlocated = Node(public_key="dd" * 32)
        session.add(unlocated)
        session.flush()
        second = unlocated.id
    # Only the located observer can tell the two AA repeaters apart.
    _receive(db_manager, "p1", ["AA"], observer=relays["observer"])
    _receive(db_manager, "p1", ["AA"], observer=second)
    _receive(db_manager, "p2", ["CC"], observer=second)
    run_path_stats(db_manager, 2, now=_NOW)
    with db_manager.session_scope() as session:
        rows = {
            (r.node_hash, r.unmatched, frozenset(r.observer_ids)): r.packet_count
            for r in session.scalars(select(PathHashObserverDaily))
        }
    assert rows == {
        (TOTAL_HASH, False, frozenset({relays["observer"], second})): 1,
        (TOTAL_HASH, False, frozenset({second})): 1,
        (TOTAL_HASH, True, frozenset({second})): 1,
        ("AA", True, frozenset({second})): 1,
        ("CC", False, frozenset({second})): 1,
    }


@pytest.mark.parametrize("deleted", ["near", "observer"])
def test_node_deleted_mid_pass_does_not_lose_the_day(
    db_manager, relays, monkeypatch, deleted
):
    """Node cleanup also runs at startup, so it overlaps the first pass."""
    _receive(db_manager, "p1", ["AA"], observer=relays["observer"])
    read_traffic = path_stats._read_traffic

    def read_then_delete(session, day, *window):
        traffic = read_traffic(session, day, *window)
        if day == _TODAY:
            with db_manager.session_scope() as other:
                other.execute(delete(Node).where(Node.id == relays[deleted]))
        return traffic

    monkeypatch.setattr(path_stats, "_read_traffic", read_then_delete)
    run_path_stats(db_manager, 2, now=_NOW)

    assert set(_hops(db_manager)) == {TOTAL_HASH, "AA"}
    expected = {} if deleted == "near" else {relays["near"]: (1, 1)}
    assert _credits(db_manager) == expected
