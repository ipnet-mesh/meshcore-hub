"""Tests for the topology API and the path_node packet filter."""

from datetime import datetime, timedelta, timezone

import pytest

from meshcore_hub.common.models import (
    Channel,
    Node,
    NodeTag,
    ObserverLinkDaily,
    PacketPathHop,
    PathHopDaily,
    PathLinkDaily,
    RawPacket,
)
from meshcore_hub.common.models.path_stats import TOTAL_HASH

NOW = datetime.now(timezone.utc)
A, B, C1, C2, OBS = (p.ljust(64, "0") for p in ("aa", "bb", "cc11", "cc22", "ee"))


def _hop(node_hash, packets, day=NOW, first=0, last=0):
    return PathHopDaily(
        date=day.date(),
        node_hash=node_hash,
        packet_count=packets,
        reception_count=packets,
        first_hop_count=first,
        last_hop_count=last,
        last_seen=day,
    )


def _link(a, b, packets):
    return PathLinkDaily(
        date=NOW.date(), from_hash=a, to_hash=b, packet_count=packets, last_seen=NOW
    )


@pytest.fixture
def topology(api_db_session):
    nodes = {
        A: Node(public_key=A, name="Alpha", adv_type="repeater", lat=52.0, lon=1.0),
        B: Node(public_key=B, name="Bravo", adv_type="repeater", lat=52.2, lon=1.0),
        C1: Node(public_key=C1, name="C near", adv_type="repeater", lat=52.1, lon=1.1),
        C2: Node(public_key=C2, name="C far", adv_type="repeater", lat=57.0, lon=-4.0),
        OBS: Node(public_key=OBS, name="Obs", adv_type="companion", lat=52.3, lon=1.0),
    }
    api_db_session.add_all(nodes.values())
    api_db_session.flush()
    api_db_session.add_all(
        [
            _hop(TOTAL_HASH, 20),
            _hop("AA", 10, first=10),
            _hop("AA00", 5, last=5),
            _hop("CC", 8),
            _hop("DD", 1),
            _link("AA", "BB", 6),
            _link("BB", "AA", 4),
            _link("AA", "CC", 5),
            _link("AA", "DD", 9),
            _link("BB", "DD", 1),
            ObserverLinkDaily(
                date=NOW.date(),
                from_hash="BB",
                observer_node_id=nodes[OBS].id,
                packet_count=7,
                snr_avg=5.5,
                snr_count=7,
                last_seen=NOW,
            ),
        ]
    )
    api_db_session.commit()
    return nodes


def test_repeaters_ranked_and_merged(client_no_auth, topology):
    body = client_no_auth.get("/api/v1/topology/repeaters").json()
    assert (body["total_packets"], body["total"]) == (20, 2)
    first, second = body["items"]
    assert first["node"]["name"] == "Alpha"
    assert first["hashes"] == ["AA", "AA00"]
    assert (first["packet_count"], first["share"]) == (15, 0.75)
    assert (second["status"], second["node"]) == ("ambiguous", None)
    assert {n["name"] for n in second["candidates"]} == {"C near", "C far"}


def test_unknown_repeaters_listed_only_on_request(client_no_auth, topology):
    url = "/api/v1/topology/repeaters"
    body = client_no_auth.get(url).json()
    assert body["unknown_count"] == 1
    assert "unknown" not in {i["status"] for i in body["items"]}
    body = client_no_auth.get(url, params={"include_unknown": True}).json()
    assert (body["unknown_count"], body["total"]) == (1, 3)
    assert body["items"][-1]["hashes"] == ["DD"]


def test_repeaters_paginated(client_no_auth, topology):
    url = "/api/v1/topology/repeaters"
    pages = [
        client_no_auth.get(url, params={"limit": 1, "offset": offset}).json()
        for offset in (0, 1, 2)
    ]
    assert [p["total"] for p in pages] == [2, 2, 2]
    assert [[i["hashes"][0] for i in p["items"]] for p in pages] == [["AA"], ["CC"], []]


def test_repeaters_respects_days(client_no_auth, api_db_session, topology):
    api_db_session.add(_hop("AA", 100, day=NOW - timedelta(days=10)))
    api_db_session.commit()
    url = "/api/v1/topology/repeaters"
    assert client_no_auth.get(url).json()["items"][0]["packet_count"] == 15
    longer = client_no_auth.get(url, params={"days": 30}).json()
    assert longer["items"][0]["packet_count"] == 115


def test_empty_database(client_no_auth):
    body = client_no_auth.get("/api/v1/topology/repeaters").json()
    assert (body["items"], body["total_packets"]) == ([], 0)


def test_node_stats(client_no_auth, topology):
    body = client_no_auth.get(f"/api/v1/topology/nodes/{A}").json()
    assert body["packet_count"] == 15
    assert body["first_hop_share"] == pytest.approx(10 / 15)
    assert len(body["daily"]) == 7
    assert body["daily"][-1]["count"] == 15
    assert len(body["hourly"]) == 24
    neighbours = {n["node"]["name"]: n for n in body["neighbours"]}
    assert set(neighbours) == {"Bravo", "C near"}
    assert neighbours["Bravo"]["sent_count"] == 6
    assert neighbours["Bravo"]["received_count"] == 4
    assert neighbours["C near"]["status"] == "inferred"


def test_node_stats_exclude_shared_hashes(client_no_auth, topology):
    body = client_no_auth.get(f"/api/v1/topology/nodes/{C1}").json()
    assert (body["packet_count"], body["shared_hashes"]) == (0, ["CC"])


def test_node_stats_cached_per_node(client_no_auth, topology):
    for key in (A, B):
        body = client_no_auth.get(f"/api/v1/topology/nodes/{key}").json()
        assert body["public_key"] == key


def test_node_not_found(client_no_auth):
    assert client_no_auth.get(f"/api/v1/topology/nodes/{A}").status_code == 404


def test_links(client_no_auth, topology):
    body = client_no_auth.get("/api/v1/topology/links").json()
    links = {(i["source"], i["target"]): i for i in body["items"]}
    assert set(links) == {(A, B), (A, C1), (B, OBS)}
    ab = links[(A, B)]
    assert (ab["forward_count"], ab["reverse_count"], ab["snr_avg"]) == (6, 4, None)
    assert links[(A, C1)]["status"] == "inferred"
    assert links[(B, OBS)]["snr_avg"] == 5.5
    # AA->DD is unresolved; BB->DD is below min_packets so is not reported.
    assert body["hidden_count"] == 1


def test_links_hide_unlocated_and_honour_location_tags(
    client_no_auth, api_db_session, topology
):
    topology[B].lat = topology[B].lon = None
    api_db_session.commit()
    body = client_no_auth.get("/api/v1/topology/links").json()
    assert [(i["source"], i["target"]) for i in body["items"]] == [(A, C1)]
    assert body["hidden_count"] == 3

    for key, value in (("lat", "52.2"), ("lon", "1.0")):
        api_db_session.add(NodeTag(node_id=topology[B].id, key=key, value=value))
    api_db_session.commit()
    body = client_no_auth.get("/api/v1/topology/links?min_packets=2").json()
    assert (A, B) in {(i["source"], i["target"]) for i in body["items"]}


def _packet(session, packet_hash, path, **raw):
    raw = {"route_type": "flood", **raw}
    packet = RawPacket(packet_hash=packet_hash, received_at=NOW, **raw)
    session.add(packet)
    session.flush()
    for position, node_hash in enumerate(path):
        session.add(
            PacketPathHop(
                raw_packet_id=packet.id,
                position=position,
                node_hash=node_hash,
                packet_hash=packet_hash,
                received_at=NOW,
            )
        )


class TestPathNodeFilter:
    URL = "/api/v1/packet-groups"

    def _hashes(self, client, path_node):
        response = client.get(self.URL, params={"path_node": path_node})
        assert response.status_code == 200
        body = response.json()
        assert body["total"] == len(body["items"])
        return {item["packet_hash"] for item in body["items"]}

    def test_matches_prefix_on_flood_packets_only(self, client_no_auth, api_db_session):
        _packet(api_db_session, "one", ["AA", "BB"])
        _packet(api_db_session, "wide", ["AA11", "BB22"])
        _packet(api_db_session, "other", ["CC"])
        _packet(api_db_session, "direct", ["AA"], route_type="direct")
        api_db_session.commit()
        assert self._hashes(client_no_auth, "aa") == {"one", "wide"}
        assert self._hashes(client_no_auth, "AA11") == {"wide"}

    def test_keeps_all_receptions_of_a_match(self, client_no_auth, api_db_session):
        _packet(api_db_session, "one", ["AA"])
        _packet(api_db_session, "one", ["BB"])
        api_db_session.commit()
        body = client_no_auth.get(self.URL, params={"path_node": "AA"}).json()
        assert body["items"][0]["reception_count"] == 2

    def test_never_matches_hidden_channels(self, client_no_auth, api_db_session):
        api_db_session.add(
            Channel(
                name="Secret",
                key_hex="AB" * 16,
                channel_hash="63",
                visibility="admin",
                enabled=True,
            )
        )
        _packet(api_db_session, "hidden", ["AA"], channel_idx=0x63)
        _packet(api_db_session, "public", ["AA"], channel_idx=17)
        api_db_session.commit()
        everything = client_no_auth.get(self.URL).json()["items"]
        assert {i["packet_hash"] for i in everything} == {"hidden", "public"}
        assert self._hashes(client_no_auth, "AA") == {"public"}

    @pytest.mark.parametrize("value", ["A", "ZZ", "AABBCCDD"])
    def test_rejects_invalid_hash(self, client_no_auth, value):
        response = client_no_auth.get(self.URL, params={"path_node": value})
        assert response.status_code == 422
