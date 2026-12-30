"""Tests for daily packet path summaries."""

from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import delete, select, update

from meshcore_hub.collector.path_stats import run_path_stats
from meshcore_hub.common.models import (
    Node,
    ObserverLinkDaily,
    PacketPathHop,
    PathHopDaily,
    PathLinkDaily,
    PathNodeDaily,
    RawPacket,
)
from meshcore_hub.common.models.path_stats import TOTAL_HASH

_NOW = datetime(2026, 7, 12, 12, 0, tzinfo=timezone.utc)
_TODAY = date(2026, 7, 12)


def _receive(db, packet_hash, path, *, ts=_NOW, observer=None, **raw):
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


def test_rerun_is_idempotent_and_picks_up_new_packets(db_manager):
    _receive(db_manager, "p1", ["AA"])
    run_path_stats(db_manager, 2, now=_NOW)
    run_path_stats(db_manager, 2, now=_NOW)
    assert _hops(db_manager)["AA"][0] == 1
    _receive(db_manager, "p2", ["AA"])
    run_path_stats(db_manager, 2, now=_NOW)
    assert _hops(db_manager)["AA"][0] == 2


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


def _credits(db):
    with db.session_scope() as session:
        return {
            r.node_id: (r.packet_count, r.inferred_count)
            for r in session.scalars(select(PathNodeDaily))
        }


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
        session.execute(update(PathHopDaily).values(unmatched_count=None))
    run_path_stats(db_manager, 2, now=_NOW)
    assert _credits(db_manager) == {relays["near"]: (1, 0)}


def test_resweep_notices_a_changed_repeater(db_manager, relays):
    _receive(db_manager, "p1", ["AA"], observer=relays["observer"])
    run_path_stats(db_manager, 2, now=_NOW)
    assert _credits(db_manager) == {relays["near"]: (1, 1)}
    with db_manager.session_scope() as session:
        near, far = (session.get(Node, relays[k]) for k in ("near", "far"))
        near.lat, near.lon, far.lat, far.lon = far.lat, far.lon, near.lat, near.lon
    run_path_stats(db_manager, 2, now=_NOW)
    assert _credits(db_manager) == {relays["far"]: (1, 1)}
