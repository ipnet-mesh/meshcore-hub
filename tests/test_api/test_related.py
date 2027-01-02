"""Tests for the links between packets, messages, nodes and routes."""

from datetime import datetime, timezone

import pytest

from meshcore_hub.common.models import (
    Advertisement,
    Channel,
    Message,
    Node,
    NodeTag,
    RawPacket,
    Route,
    RouteRecentMatch,
)

ADMIN = {"X-User-Roles": "admin"}
SENDER = "abcdef012345" + "0" * 52
PREFIX = SENDER[:12].upper()
HIDDEN_KEY = "FFEEDDCCBBAA99887766554433221100"
HIDDEN_IDX = int(Channel.compute_channel_hash(HIDDEN_KEY), 16)


def _now() -> datetime:
    return datetime.now(timezone.utc)


@pytest.fixture
def sender(api_db_session):
    node = Node(public_key=SENDER, name="Sender", adv_type="chat")
    api_db_session.add(node)
    api_db_session.flush()
    api_db_session.add(NodeTag(node_id=node.id, key="name", value="Tagged"))
    api_db_session.commit()
    return node


@pytest.fixture
def add_packet(api_db_session):
    def add(packet_hash="H1", **kwargs):
        packet = RawPacket(
            raw_hex="AA", packet_hash=packet_hash, received_at=_now(), **kwargs
        )
        api_db_session.add(packet)
        api_db_session.commit()
        return packet

    return add


@pytest.fixture
def hidden_channel(api_db_session):
    api_db_session.add(
        Channel(
            name="Hidden",
            key_hex=HIDDEN_KEY,
            channel_hash=Channel.compute_channel_hash(HIDDEN_KEY),
            visibility="admin",
            enabled=True,
        )
    )
    api_db_session.commit()


def _add_route(session, packet, visibility="community"):
    route = Route(from_label="A", to_label=visibility, visibility=visibility)
    session.add(route)
    session.flush()
    session.add(
        RouteRecentMatch(
            route_id=route.id,
            raw_packet_id=packet.id,
            first_position=0,
            last_position=1,
        )
    )
    session.commit()
    return route


class TestPacketRelated:
    """``related`` on both packet detail endpoints."""

    @pytest.mark.parametrize("by_hash", [True, False])
    def test_links_sender_message_and_routes(
        self, client_no_auth, api_db_session, sender, add_packet, by_hash
    ):
        packet = add_packet(source_pubkey_prefix=PREFIX)
        add_packet(source_pubkey_prefix=PREFIX)
        api_db_session.add(
            Message(
                message_type="contact",
                text="hi",
                pubkey_prefix=PREFIX,
                packet_hash="H1",
                received_at=_now(),
            )
        )
        route = _add_route(api_db_session, packet)

        url = "packet-groups/H1" if by_hash else f"packets/{packet.id}"
        related = client_no_auth.get(f"/api/v1/{url}").json()["related"]
        assert related["source_node"] == {
            "public_key": SENDER,
            "name": "Tagged",
            "adv_type": "chat",
        }
        assert related["message"]["text"] == "hi"
        assert related["message"]["sender_name"] == "Tagged"
        assert related["advertisement"] is None
        assert [r["id"] for r in related["routes"]] == [route.id]

    def test_advert_identifies_sender_without_prefix(
        self, client_no_auth, api_db_session, sender, add_packet
    ):
        add_packet()
        api_db_session.add(
            Advertisement(
                public_key=SENDER, name="Adv", packet_hash="H1", received_at=_now()
            )
        )
        api_db_session.commit()
        related = client_no_auth.get("/api/v1/packet-groups/H1").json()["related"]
        assert related["source_node"]["public_key"] == SENDER
        assert related["advertisement"] == {"public_key": SENDER, "name": "Adv"}

    def test_ambiguous_prefix_is_not_guessed(
        self, client_no_auth, api_db_session, sender, add_packet
    ):
        api_db_session.add(Node(public_key=SENDER[:12] + "f" * 52, name="Twin"))
        api_db_session.commit()
        add_packet(source_pubkey_prefix=PREFIX)
        related = client_no_auth.get("/api/v1/packet-groups/H1").json()["related"]
        assert related["source_node"] is None

    def test_redacted_packet_discloses_nothing(
        self, client_no_auth, api_db_session, sender, hidden_channel, add_packet
    ):
        packet = add_packet(channel_idx=HIDDEN_IDX, source_pubkey_prefix=PREFIX)
        api_db_session.add(
            Message(
                message_type="channel",
                text="secret",
                channel_idx=HIDDEN_IDX,
                packet_hash="H1",
                received_at=_now(),
            )
        )
        _add_route(api_db_session, packet)
        for url in ("packet-groups/H1", f"packets/{packet.id}"):
            anon = client_no_auth.get(f"/api/v1/{url}").json()
            assert anon["redacted"] is True
            assert anon["related"] is None
            admin = client_no_auth.get(f"/api/v1/{url}", headers=ADMIN).json()
            assert admin["related"]["message"]["text"] == "secret"

    def test_route_visibility_applies(self, client_no_auth, api_db_session, add_packet):
        _add_route(api_db_session, add_packet(), visibility="operator")
        url = "/api/v1/packet-groups/H1"
        assert client_no_auth.get(url).json()["related"]["routes"] == []
        admin = client_no_auth.get(url, headers=ADMIN).json()
        assert len(admin["related"]["routes"]) == 1

    def test_hidden_message_on_visible_packet(
        self, client_no_auth, api_db_session, hidden_channel, add_packet
    ):
        add_packet()
        api_db_session.add(
            Message(
                message_type="channel",
                text="secret",
                channel_idx=HIDDEN_IDX,
                packet_hash="H1",
                received_at=_now(),
            )
        )
        api_db_session.commit()
        related = client_no_auth.get("/api/v1/packet-groups/H1").json()["related"]
        assert related["message"] is None


class TestPacketFilters:
    """``source`` and ``observed_by`` on the packet lists."""

    @pytest.mark.parametrize("source", [SENDER, PREFIX, PREFIX.lower()])
    def test_source_ignores_case(self, client_no_auth, add_packet, source):
        add_packet("H1", source_pubkey_prefix=PREFIX)
        add_packet("H2", source_pubkey_prefix="112233445566")
        data = client_no_auth.get(f"/api/v1/packet-groups?source={source}").json()
        assert [i["packet_hash"] for i in data["items"]] == ["H1"]

    def test_source_must_be_a_key(self, client_no_auth):
        assert client_no_auth.get("/api/v1/packet-groups?source=%25").status_code == 422

    @pytest.mark.parametrize(
        "url",
        [f"packet-groups?source={SENDER}", f"packets?pubkey_prefix={PREFIX}"],
    )
    def test_source_does_not_reveal_hidden_senders(
        self, client_no_auth, hidden_channel, add_packet, url
    ):
        add_packet(channel_idx=HIDDEN_IDX, source_pubkey_prefix=PREFIX)
        assert client_no_auth.get(f"/api/v1/{url}").json()["total"] == 0
        assert client_no_auth.get(f"/api/v1/{url}", headers=ADMIN).json()["total"] == 1

    def test_observed_by_keeps_full_counts(
        self, client_no_auth, api_db_session, sender, add_packet
    ):
        other = Node(public_key="b" * 64)
        api_db_session.add(other)
        api_db_session.commit()
        add_packet("H1", observer_node_id=sender.id)
        add_packet("H1", observer_node_id=other.id)
        add_packet("H2", observer_node_id=other.id)
        data = client_no_auth.get(f"/api/v1/packet-groups?observed_by={SENDER}").json()
        assert [i["packet_hash"] for i in data["items"]] == ["H1"]
        assert data["items"][0]["reception_count"] == 2


class TestListLinks:
    """Fields that let list rows link to their sender and packet."""

    def test_message_sender_key_needs_one_match(
        self, client_no_auth, api_db_session, sender
    ):
        message = Message(
            message_type="contact",
            text="hi",
            pubkey_prefix=PREFIX,
            received_at=_now(),
        )
        api_db_session.add(message)
        api_db_session.commit()
        for url in ("/api/v1/messages", f"/api/v1/messages/{message.id}"):
            data = client_no_auth.get(url).json()
            assert data.get("items", [data])[0]["sender_public_key"] == SENDER

        api_db_session.add(Node(public_key=SENDER[:12] + "f" * 52))
        api_db_session.commit()
        data = client_no_auth.get(f"/api/v1/messages/{message.id}").json()
        assert data["sender_public_key"] is None

    def test_filter_by_packet_hash(self, client_no_auth, api_db_session):
        for packet_hash in ("H1", "H2"):
            api_db_session.add(
                Message(
                    message_type="contact",
                    text=packet_hash,
                    packet_hash=packet_hash,
                    received_at=_now(),
                )
            )
            api_db_session.add(
                Advertisement(
                    public_key=SENDER, packet_hash=packet_hash, received_at=_now()
                )
            )
        api_db_session.commit()
        for path in ("messages", "advertisements"):
            data = client_no_auth.get(f"/api/v1/{path}?packet_hash=H1").json()
            assert [i["packet_hash"] for i in data["items"]] == ["H1"]

    def test_dashboard_items_carry_packet_hash(self, client_no_auth, api_db_session):
        api_db_session.add(
            Message(
                message_type="channel",
                text="hi",
                channel_idx=17,
                packet_hash="H1",
                received_at=_now(),
            )
        )
        api_db_session.add(
            Advertisement(
                public_key=SENDER,
                packet_hash="H2",
                route_type="flood",
                received_at=_now(),
            )
        )
        api_db_session.commit()
        data = client_no_auth.get("/api/v1/dashboard/recent-activity").json()
        assert data["channel_messages"]["17"][0]["packet_hash"] == "H1"
        assert data["recent_advertisements"][0]["packet_hash"] == "H2"


def test_packet_groups_by_route_type(client_no_auth, add_packet):
    add_packet("MIXED", route_type="flood")
    add_packet("MIXED", route_type="direct")
    add_packet("FLOOD", route_type="transport_flood")
    add_packet("NONE")

    def found(route_type):
        items = client_no_auth.get(
            "/api/v1/packet-groups", params={"route_type": route_type}
        ).json()["items"]
        return {item["packet_hash"]: item["reception_count"] for item in items}

    assert found("flood,transport_flood") == {"MIXED": 2, "FLOOD": 1}
    assert found("direct,transport_direct") == {"MIXED": 2}


def test_message_search_is_literal(client_no_auth, api_db_session):
    for text in ("50% off", "500 off"):
        api_db_session.add(
            Message(message_type="contact", text=text, received_at=_now())
        )
    api_db_session.commit()
    body = client_no_auth.get("/api/v1/messages", params={"search": "50% O"}).json()
    assert [item["text"] for item in body["items"]] == ["50% off"]
