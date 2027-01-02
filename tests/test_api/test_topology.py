"""Tests for the topology API and the path_node packet filter."""

from datetime import datetime, timedelta, timezone

import pytest

from meshcore_hub.common.models import (
    Channel,
    Node,
    NodeTag,
    ObserverLinkDaily,
    PacketPathHop,
    PathHashObserverDaily,
    PathHopDaily,
    PathLinkDaily,
    PathNodeDaily,
    RawPacket,
)
from meshcore_hub.common.models.path_stats import TOTAL_HASH

NOW = datetime.now(timezone.utc)
OBS2 = "ef".ljust(64, "0")
A, B, C1, C2, OBS = (p.ljust(64, "0") for p in ("aa", "bb", "cc11", "cc22", "ee"))


def _hop(node_hash, packets, day=NOW, first=0, last=0, unmatched=0):
    return PathHopDaily(
        date=day.date(),
        node_hash=node_hash,
        packet_count=packets,
        reception_count=packets,
        first_hop_count=first,
        last_hop_count=last,
        unmatched_count=unmatched,
        last_seen=day,
    )


def _credit(node, packets, inferred=0, day=NOW):
    return PathNodeDaily(
        date=day.date(),
        node_id=node.id,
        packet_count=packets,
        inferred_count=inferred,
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
            _hop(TOTAL_HASH, 20, unmatched=3),
            _hop("AA", 10, first=10),
            _hop("AA00", 5, last=5),
            _hop("CC", 8, unmatched=3),
            _hop("DD", 1),
            _credit(nodes[A], 15),
            _credit(nodes[C1], 5, inferred=5),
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


def test_repeaters_ranked_by_credited_packets(client_no_auth, topology):
    body = client_no_auth.get("/api/v1/topology/repeaters").json()
    assert (body["total_packets"], body["unmatched_packets"]) == (20, 3)
    assert (body["ambiguous_count"], body["unknown_count"]) == (1, 1)
    first, second = body["items"]
    assert first["node"]["name"] == "Alpha"
    assert (first["status"], first["hashes"]) == ("unique", ["AA", "AA00"])
    assert (first["packet_count"], first["share"]) == (15, 0.75)
    assert (second["node"]["name"], second["status"]) == ("C near", "inferred")
    # CC is shared, so it must not be offered as a filter for this node.
    assert (second["inferred_count"], second["hashes"]) == (5, [])


def test_unmatched_hashes_listed_only_on_request(client_no_auth, topology):
    url = "/api/v1/topology/repeaters"
    body = client_no_auth.get(url, params={"include_ambiguous": True}).json()
    assert body["total"] == 3
    row = body["items"][-1]
    assert (row["status"], row["node"], row["hashes"]) == ("ambiguous", None, ["CC"])
    assert row["packet_count"] == 3  # Only what was not credited to a node.
    assert {n["name"] for n in row["candidates"]} == {"C near", "C far"}

    body = client_no_auth.get(url, params={"include_unknown": True}).json()
    assert body["total"] == 3
    assert (body["items"][-1]["status"], body["items"][-1]["hashes"]) == (
        "unknown",
        ["DD"],
    )


def test_repeaters_paginated(client_no_auth, topology):
    url = "/api/v1/topology/repeaters"
    pages = [
        client_no_auth.get(url, params={"limit": 1, "offset": offset}).json()
        for offset in (0, 1, 2)
    ]
    assert [p["total"] for p in pages] == [2, 2, 2]
    names = [[i["node"]["name"] for i in p["items"]] for p in pages]
    assert names == [["Alpha"], ["C near"], []]


@pytest.mark.parametrize(
    "params, expected",
    [
        ({"search": "near"}, [("C near", 2)]),
        ({"search": "AA0"}, [("Alpha", 1)]),
        ({"search": "nobody"}, []),
        ({"sort": "name", "order": "desc"}, [("C near", 2), ("Alpha", 1)]),
        ({"sort": "packets", "order": "asc"}, [("C near", 2), ("Alpha", 1)]),
        (
            {"sort": "name", "include_unknown": True},
            [("Alpha", 1), ("C near", 2), (None, 3)],
        ),
        # A hash is found through the nodes that may own it, keeping its rank.
        ({"search": "c far", "include_ambiguous": True}, [(None, 3)]),
    ],
)
def test_repeaters_searched_and_sorted(client_no_auth, topology, params, expected):
    body = client_no_auth.get("/api/v1/topology/repeaters", params=params).json()
    names = [(e["node"] and e["node"]["name"], e["rank"]) for e in body["items"]]
    assert names == expected
    assert body["total"] == len(expected)


def test_repeaters_sorted_by_last_seen(client_no_auth, api_db_session, topology):
    api_db_session.add(_credit(topology[B], 1, day=NOW - timedelta(days=2)))
    api_db_session.commit()
    url = "/api/v1/topology/repeaters"
    for order, position in (("asc", 0), ("desc", -1)):
        body = client_no_auth.get(
            url, params={"sort": "last_seen", "order": order}
        ).json()
        assert body["items"][position]["node"]["name"] == "Bravo"


def test_repeaters_respects_days(client_no_auth, api_db_session, topology):
    old = NOW - timedelta(days=10)
    api_db_session.add_all(
        [_hop(TOTAL_HASH, 100, day=old), _credit(topology[A], 100, day=old)]
    )
    api_db_session.commit()
    url = "/api/v1/topology/repeaters"
    assert client_no_auth.get(url).json()["items"][0]["packet_count"] == 15
    longer = client_no_auth.get(url, params={"days": 30}).json()["items"][0]
    assert (longer["packet_count"], longer["daily_average"]) == (115, 57.5)


def test_days_without_node_credits_do_not_dilute(
    client_no_auth, api_db_session, topology
):
    api_db_session.add(
        _hop(TOTAL_HASH, 500, day=NOW - timedelta(days=3), unmatched=None)
    )
    api_db_session.commit()
    body = client_no_auth.get("/api/v1/topology/repeaters").json()
    assert body["total_packets"] == 20
    assert body["items"][0]["daily_average"] == 15


@pytest.fixture
def heard_by(api_db_session, topology):
    """Two observers: both hear 4 packets via Alpha, and some only one hears."""
    other = Node(public_key=OBS2, name="Obs 2", adv_type="companion")
    api_db_session.add(other)
    api_db_session.flush()
    first, second = topology[OBS].id, other.id

    def credit(node, packets, observers, inferred=0):
        row = _credit(topology[node], packets, inferred)
        row.observer_ids = observers
        return row

    def heard(node_hash, packets, observers, unmatched=False, day=NOW):
        return PathHashObserverDaily(
            date=day.date(),
            node_hash=node_hash,
            unmatched=unmatched,
            observer_ids=observers,
            packet_count=packets,
            last_seen=day,
        )

    api_db_session.query(PathNodeDaily).delete()
    api_db_session.add_all(
        [
            credit(A, 4, [first, second]),
            credit(A, 1, [first]),
            credit(A, 10, [second]),
            credit(C1, 5, [first], inferred=5),
            heard(TOTAL_HASH, 4, [first, second]),
            heard(TOTAL_HASH, 6, [first]),
            heard(TOTAL_HASH, 10, [second]),
            heard(TOTAL_HASH, 3, [second], unmatched=True),
            heard("CC", 3, [second], unmatched=True),
            heard("DD", 1, [first]),
            # The second observer heard nothing on this day.
            heard(TOTAL_HASH, 2, [first], day=NOW - timedelta(days=1)),
        ]
    )
    api_db_session.commit()


def _counts(client, *observers, **params):
    body = client.get(
        "/api/v1/topology/repeaters", params={"observed_by": observers, **params}
    ).json()
    return body, {
        (i["node"]["name"] if i["node"] else i["hashes"][0]): i["packet_count"]
        for i in body["items"]
    }


def test_repeaters_filtered_by_observer(client_no_auth, heard_by):
    assert _counts(client_no_auth)[1] == {"Alpha": 15, "C near": 5}

    body, counts = _counts(client_no_auth, OBS)
    assert counts == {"C near": 5, "Alpha": 5}
    assert (body["total_packets"], body["unmatched_packets"]) == (12, 0)
    assert (body["ambiguous_count"], body["unknown_count"]) == (0, 1)

    body, counts = _counts(client_no_auth, OBS2)
    assert counts == {"Alpha": 14}
    assert (body["total_packets"], body["unmatched_packets"]) == (14, 3)
    assert body["items"][0]["share"] == 1.0
    assert body["items"][0]["daily_average"] == 7  # Averaged over both days.
    assert body["items"][0]["hashes"] == ["AA", "AA00"]


def test_packets_heard_by_several_observers_count_once(client_no_auth, heard_by):
    body, counts = _counts(client_no_auth, OBS, OBS2)
    assert counts == {"Alpha": 15, "C near": 5}
    assert body["total_packets"] == 22


def test_unmatched_hashes_filtered_by_observer(client_no_auth, heard_by):
    params = {"include_ambiguous": True, "include_unknown": True}
    assert _counts(client_no_auth, OBS2, **params)[1] == {"Alpha": 14, "CC": 3}
    assert _counts(client_no_auth, OBS, **params)[1]["DD"] == 1


def test_unknown_observer_matches_nothing(client_no_auth, heard_by):
    body, counts = _counts(client_no_auth, "f" * 64)
    assert (body["total"], body["total_packets"], counts) == (0, 0, {})


def test_node_stats_sum_observer_sets(client_no_auth, heard_by):
    body = client_no_auth.get(f"/api/v1/topology/nodes/{A}").json()
    assert (body["packet_count"], body["daily"][-1]["count"]) == (15, 15)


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


def test_node_stats_match_ranking_for_shared_hashes(client_no_auth, topology):
    body = client_no_auth.get(f"/api/v1/topology/nodes/{C1}").json()
    assert (body["packet_count"], body["inferred_count"]) == (5, 5)
    assert (body["hashes"], body["shared_hashes"]) == ([], ["CC"])
    assert (body["first_hop_share"], body["daily"][-1]["count"]) == (0, 5)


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
