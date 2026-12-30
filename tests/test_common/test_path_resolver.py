"""Tests for path hash resolution and location helpers."""

import pytest

from meshcore_hub.common.geo import distance_km, effective_location
from meshcore_hub.common.path_resolver import PathNode, PathResolver, PathStatus

IPSWICH = (52.06, 1.15)
NORWICH = (52.63, 1.30)  # ~64 km from Ipswich
GLASGOW = (55.86, -4.25)


def _node(prefix, adv_type="repeater", location=None):
    key = prefix.lower().ljust(64, "0")
    return PathNode(id=key, public_key=key, adv_type=adv_type, location=location)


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
