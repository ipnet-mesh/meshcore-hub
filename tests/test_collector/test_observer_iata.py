"""Tests for remembering observer area codes."""

from unittest.mock import MagicMock

import pytest
from sqlalchemy import delete, select

from meshcore_hub.collector import observer_iata
from meshcore_hub.collector.observer_iata import ObserverIataTracker, parse_iata
from meshcore_hub.collector.subscriber import Subscriber
from meshcore_hub.common.models import Node
from meshcore_hub.common.mqtt import TopicBuilder

KEY = "ab" * 32


def _topic(iata, feed="packets", key=KEY):
    return f"meshcore/{iata}/{key}/{feed}"


@pytest.mark.parametrize(
    ("topic", "expected"),
    [
        (_topic("STN"), "STN"),
        (_topic("stn", "status"), "STN"),
        (_topic("LOC"), None),
        (_topic("loc"), None),
        (_topic("TEST"), None),
        (_topic("S1N"), None),
        (_topic("STN", key="short"), None),
        (_topic("STN", feed="other"), None),
        (f"meshcore/{KEY}/event/advertisement", None),
    ],
)
def test_parse_iata(topic, expected):
    assert parse_iata(topic) == expected


def _add_node(db):
    with db.session_scope() as session:
        session.add(Node(public_key=KEY))


def _iata(db):
    with db.session_scope() as session:
        return session.scalar(select(Node.iata).where(Node.public_key == KEY))


def test_stores_latest_code_and_ignores_placeholder(db_manager):
    _add_node(db_manager)
    tracker = ObserverIataTracker(db_manager)
    for iata, expected in (("STN", "STN"), ("NWI", "NWI"), ("LOC", "NWI")):
        tracker.record(_topic(iata), KEY)
        assert _iata(db_manager) == expected


def test_retries_until_the_node_exists(db_manager):
    tracker = ObserverIataTracker(db_manager)
    tracker.record(_topic("STN"), KEY)
    _add_node(db_manager)
    tracker.record(_topic("STN"), KEY)
    assert _iata(db_manager) == "STN"


def test_writes_only_changes_until_refresh_is_due(db_manager, monkeypatch):
    now = [0.0]
    monkeypatch.setattr(observer_iata.time, "monotonic", lambda: now[0])
    _add_node(db_manager)
    tracker = ObserverIataTracker(db_manager)
    tracker.record(_topic("STN"), KEY)
    with db_manager.session_scope() as session:
        session.execute(delete(Node))
    _add_node(db_manager)
    tracker.record(_topic("STN"), KEY)
    assert _iata(db_manager) is None
    now[0] = 3601.0
    tracker.record(_topic("STN"), KEY)
    assert _iata(db_manager) == "STN"


def test_database_errors_do_not_reach_ingest():
    db = MagicMock()
    db.session_scope.side_effect = RuntimeError("down")
    ObserverIataTracker(db).record(_topic("STN"), KEY)


def test_first_message_from_an_observer_sets_its_code(db_manager):
    client = MagicMock()
    client.topic_builder = TopicBuilder("meshcore")
    subscriber = Subscriber(client, db_manager)
    subscriber._handle_mqtt_message(
        _topic("STN", "status"), "meshcore/+/+/status", {"status": "online"}
    )
    assert _iata(db_manager) == "STN"
