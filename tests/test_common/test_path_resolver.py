"""Tests for path hash resolution and location helpers."""

from datetime import datetime, timedelta, timezone

import pytest

from meshcore_hub.common.geo import distance_km, effective_location
from meshcore_hub.common.path_resolver import PathNode, PathResolver, PathStatus

IPSWICH = (52.06, 1.15)
NORWICH = (52.63, 1.30)  # ~64 km from Ipswich
GLASGOW = (55.86, -4.25)


def _node(prefix, adv_type="repeater", location=None, last_seen=None):
    key = prefix.lower().ljust(64, "0")
    return PathNode(key, key, None, adv_type, location, last_seen)


def _resolver(*nodes):
    return PathResolver(nodes, max_link_km=150)


def _link(resolver, a, b):
    return resolver.resolve_link(resolver.candidates(a), resolver.candidates(b))


def test_hash_statuses_across_widths():
    resolver = _resolver(_node("AA11"), _node("AA22"), _node("BB"))
    assert resolver.status("BB") is PathStatus.UNIQUE
    assert resolver.status("AA") is PathStatus.AMBIGUOUS
    assert resolver.status("AA11") is PathStatus.UNIQUE
    assert resolver.status("CC") is PathStatus.UNKNOWN


def test_relays_preferred_and_clients_never_match():
    repeater = _node("AA11")
    untyped = _node("AA22", adv_type=None)
    chat = _node("AA33", adv_type="chat")
    assert _resolver(repeater, untyped, chat).candidates("AA") == [repeater]
    assert _resolver(untyped, chat).candidates("AA") == [untyped]
    assert _resolver(chat).status("AA") is PathStatus.UNKNOWN


def test_unique_link_needs_no_location():
    a, b = _node("AA"), _node("BB")
    assert _link(_resolver(a, b), "AA", "BB") == (PathStatus.UNIQUE, (a, b))


def test_implausibly_long_link_is_not_resolved():
    resolver = _resolver(_node("AA", location=IPSWICH), _node("BB", location=GLASGOW))
    assert _link(resolver, "AA", "BB") == (PathStatus.AMBIGUOUS, None)


def test_link_inferred_when_distance_leaves_one_pair():
    a = _node("AA", location=IPSWICH)
    near, far = _node("BB11", location=NORWICH), _node("BB22", location=GLASGOW)
    assert _link(_resolver(a, near, far), "AA", "BB") == (
        PathStatus.INFERRED,
        (a, near),
    )


def test_unlocated_candidate_blocks_inference():
    resolver = _resolver(
        _node("AA", location=IPSWICH),
        _node("BB11", location=NORWICH),
        _node("BB22"),
    )
    assert _link(resolver, "AA", "BB") == (PathStatus.AMBIGUOUS, None)


def test_link_with_no_candidates_is_unknown():
    assert _link(_resolver(_node("AA")), "AA", "CC") == (PathStatus.UNKNOWN, None)


OBSERVER = _node("EE", adv_type="companion", location=(52.0, 1.0))


def _at(km_north):
    """A point this far north of the observer."""
    return (52.0 + km_north / 111.2, 1.0)


def test_path_infers_shared_hashes_from_neighbouring_hops():
    near, mid = _node("AA11", location=_at(20)), _node("BB11", location=_at(40))
    resolver = _resolver(
        near, _node("AA22", location=_at(400)), mid, _node("BB22", location=_at(-300))
    )
    assert resolver.resolve_path(["BB", "AA"], OBSERVER) == [
        (PathStatus.INFERRED, mid),
        (PathStatus.INFERRED, near),
    ]


def test_path_keeps_near_ties_ambiguous():
    resolver = _resolver(
        _node("AA11", location=_at(20)), _node("AA22", location=_at(-25))
    )
    assert resolver.resolve_path(["AA"], OBSERVER) == [(PathStatus.AMBIGUOUS, None)]


def test_path_without_an_anchor_is_not_inferred():
    resolver = _resolver(
        _node("AA11", location=_at(20)), _node("AA22", location=_at(400))
    )
    assert resolver.resolve_path(["AA"]) == [(PathStatus.AMBIGUOUS, None)]
    unlocated = _node("EE", adv_type="companion")
    assert resolver.resolve_path(["AA"], unlocated)[0][1] is None


def test_unknown_hop_breaks_the_chain_until_another_anchor():
    near, far = _node("AA11", location=_at(20)), _node("AA22", location=_at(400))
    exact = _node("BB", location=_at(30))
    resolver = _resolver(near, far, exact)
    assert resolver.resolve_path(["AA", "CC"], OBSERVER) == [
        (PathStatus.AMBIGUOUS, None),
        (PathStatus.UNKNOWN, None),
    ]
    assert resolver.resolve_path(["AA", "BB", "CC"], OBSERVER) == [
        (PathStatus.INFERRED, near),
        (PathStatus.UNIQUE, exact),
        (PathStatus.UNKNOWN, None),
    ]


def test_path_never_infers_beyond_radio_range():
    # Only one candidate has a location, but it is out of reach.
    resolver = _resolver(_node("AA11", location=_at(400)), _node("AA22"))
    assert resolver.resolve_path(["AA"], OBSERVER) == [(PathStatus.AMBIGUOUS, None)]


def test_path_skips_inactive_candidates():
    now = datetime(2026, 7, 12, tzinfo=timezone.utc)
    active = _node("AA11", location=_at(20), last_seen=now)
    stale = _node("AA22", location=_at(18), last_seen=now - timedelta(days=9))
    never_heard = _node("AA33", location=_at(22))
    resolver = PathResolver(
        [active, stale, never_heard], 150, active_since=now - timedelta(days=7)
    )
    assert resolver.resolve_path(["AA"], OBSERVER) == [(PathStatus.INFERRED, active)]


def test_inactive_node_still_matches_exactly():
    now = datetime(2026, 7, 12, tzinfo=timezone.utc)
    node = _node("AA")
    resolver = PathResolver([node], 150, active_since=now)
    assert resolver.resolve_path(["AA"]) == [(PathStatus.UNIQUE, node)]


@pytest.mark.parametrize(
    ("tags", "lat", "lon", "expected"),
    [
        ({}, 1.0, 2.0, (1.0, 2.0)),
        ({"lat": "5", "lon": "6"}, 1.0, 2.0, (5.0, 6.0)),
        ({"lat": "junk"}, 1.0, 2.0, (1.0, 2.0)),
        ({"lat": "nan"}, 1.0, 2.0, (1.0, 2.0)),
        ({}, 0.0, 0.0, None),
        ({}, None, 2.0, None),
    ],
)
def test_effective_location(tags, lat, lon, expected):
    assert effective_location(tags, lat, lon) == expected


def test_distance_km():
    assert distance_km(IPSWICH, NORWICH) == pytest.approx(64, abs=2)
