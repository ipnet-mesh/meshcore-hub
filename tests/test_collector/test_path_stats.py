"""Tests for daily packet path summaries."""

from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import delete, select

from meshcore_hub.collector.path_stats import run_path_stats
from meshcore_hub.common.models import (
    Node,
    ObserverLinkDaily,
    PacketPathHop,
    PathHopDaily,
    PathLinkDaily,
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
