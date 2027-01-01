"""Resolve on-air path hashes to nodes, stating how certain the match is.

A path hash is the first 1-3 bytes of a repeater's public key, so several
nodes can share one. On a whole path the other hops usually give the answer
away, because radio links are short; matches made that way are reported as
inferred, and anything without a clear winner as ambiguous.
"""

from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime
from enum import Enum
from functools import lru_cache
from math import cos, dist, radians, sin
from operator import add
from typing import Optional

from meshcore_hub.common.geo import EARTH_RADIUS_KM, distance_km

RELAY_TYPES = frozenset({"repeater", "room"})
# Clients do not relay, so a hash matching only these belongs to some repeater
# the hub has not identified.
CLIENT_TYPES = frozenset({"chat", "companion"})
_HASH_CHARS = (2, 4, 6)

# A hop costs (km / _TYPICAL_LINK_KM) squared, so several short hops beat one
# long one. The cap stops one odd hop, such as a repeater the hub has never
# heard, from distorting the rest of the path. A candidate is only inferred when
# the best path without it costs at least _INFERENCE_MARGIN more. Tuned on real
# multi-byte paths cut to one byte, aiming for over 90% correct.
_TYPICAL_LINK_KM = 30.0
_MAX_HOP_COST = 9.0
_REPEAT_COST = 4 * _MAX_HOP_COST
_INFERENCE_MARGIN = 6.0
_LAYER_PAIR_CACHE_SIZE = 8192


class PathStatus(str, Enum):
    """Confidence of a hash or link resolution."""

    UNIQUE = "unique"
    INFERRED = "inferred"
    AMBIGUOUS = "ambiguous"
    UNKNOWN = "unknown"


@dataclass(frozen=True)
class PathNode:
    """The node attributes needed to resolve and display a hop."""

    id: str
    public_key: str
    name: Optional[str] = None
    adv_type: Optional[str] = None
    location: Optional[tuple[float, float]] = None
    last_seen: Optional[datetime] = None


Hop = tuple[PathStatus, Optional[PathNode]]
_Matrix = list[list[float]]


@lru_cache(maxsize=65536)
def _position_at(lat: float, lon: float) -> tuple[float, float, float]:
    """A point in space, in units of a typical link.

    Straight-line distance matches the distance over the ground to within 0.01%
    at radio range, and is far cheaper to compute for every pair of candidates.
    """
    lat, lon = radians(lat), radians(lon)
    radius = EARTH_RADIUS_KM / _TYPICAL_LINK_KM
    across = radius * cos(lat)
    return across * cos(lon), across * sin(lon), radius * sin(lat)


def _position(node: PathNode) -> Optional[tuple[float, float, float]]:
    return _position_at(*node.location) if node.location else None


def _cheapest(totals: list[float], rows: _Matrix) -> tuple[list[float], list[int]]:
    """Extend a chain by one hop: the best total and its index for each row."""
    best: list[float] = []
    index: list[int] = []
    for row in rows:
        sums = list(map(add, totals, row))
        low = min(sums)
        best.append(low)
        index.append(sums.index(low))
    return best, index


class PathResolver:
    """Resolves hashes, links and paths against a fixed set of known nodes.

    ``active_since`` stops nodes not heard since then from being inferred.
    """

    def __init__(
        self,
        nodes: Iterable[PathNode],
        max_link_km: float,
        active_since: Optional[datetime] = None,
    ) -> None:
        self._max_link_km = max_link_km
        self._active_since = active_since
        self._placed = lru_cache(maxsize=None)(self._place)
        self._costs = lru_cache(maxsize=_LAYER_PAIR_CACHE_SIZE)(self._build_costs)
        self._by_prefix: dict[str, list[PathNode]] = defaultdict(list)
        self._by_key: dict[str, PathNode] = {}
        for node in nodes:
            key = node.public_key.upper()
            self._by_key[key] = node
            for chars in _HASH_CHARS:
                self._by_prefix[key[:chars]].append(node)

    def _is_active(self, node: PathNode) -> bool:
        if self._active_since is None:
            return True
        return node.last_seen is not None and node.last_seen >= self._active_since

    def by_public_key(self, public_key: str) -> Optional[PathNode]:
        """The known node with this exact public key, if any."""
        return self._by_key.get(public_key.upper())

    def candidates(self, node_hash: str) -> list[PathNode]:
        """Nodes that could own *node_hash*.

        Known relays win over nodes of unknown type; clients never match.
        """
        matches = self._by_prefix.get(node_hash.upper(), [])
        relays = [n for n in matches if (n.adv_type or "").lower() in RELAY_TYPES]
        return relays or [
            n for n in matches if (n.adv_type or "").lower() not in CLIENT_TYPES
        ]

    def status(self, node_hash: str) -> PathStatus:
        """Confidence of resolving *node_hash* on its own."""
        count = len(self.candidates(node_hash))
        if count == 0:
            return PathStatus.UNKNOWN
        return PathStatus.UNIQUE if count == 1 else PathStatus.AMBIGUOUS

    def resolve_link(
        self, from_nodes: Sequence[PathNode], to_nodes: Sequence[PathNode]
    ) -> tuple[PathStatus, Optional[tuple[PathNode, PathNode]]]:
        """Pick the node pair behind a link, using distance to rule pairs out.

        A pair with an unlocated node can never be ruled out, so it blocks
        inference rather than being ignored.
        """
        if not from_nodes or not to_nodes:
            return PathStatus.UNKNOWN, None

        feasible = [
            (a, b)
            for a in from_nodes
            for b in to_nodes
            if a.public_key != b.public_key and self._in_range(a, b) is not False
        ]
        if len(feasible) != 1:
            return PathStatus.AMBIGUOUS, None
        pair = feasible[0]
        if len(from_nodes) == 1 and len(to_nodes) == 1:
            return PathStatus.UNIQUE, pair
        if self._in_range(*pair):
            return PathStatus.INFERRED, pair
        return PathStatus.AMBIGUOUS, None

    def resolve_path(
        self, hashes: Sequence[str], observer: Optional[PathNode] = None
    ) -> list[Hop]:
        """Resolve every hop of a path that ended at *observer*.

        Hashes matching one node are exact. The rest are inferred from the
        cheapest chain of candidates between hops whose position is certain.
        """
        hops: list[Hop] = []
        layers: list[tuple[PathNode, ...]] = []
        for node_hash in hashes:
            hop, layer = self._placed(node_hash.upper())
            hops.append(hop)
            layers.append(layer)
        layers.append((observer,) if observer and observer.location else ())

        start = 0
        for end in range(len(layers) + 1):
            if end < len(layers) and layers[end]:
                continue
            # A hop nobody can place ends the chain.
            anchored = end == len(layers) or any(
                hops[i][0] is PathStatus.UNIQUE for i in range(start, end)
            )
            if anchored:
                for i, node in enumerate(self._infer(layers[start:end]), start):
                    if node and i < len(hops) and hops[i][0] is PathStatus.AMBIGUOUS:
                        hops[i] = (PathStatus.INFERRED, node)
            start = end + 1
        return hops

    def _infer(
        self, layers: Sequence[tuple[PathNode, ...]]
    ) -> list[Optional[PathNode]]:
        """The clear winner in each layer of an unbroken chain, if there is one."""
        if len(layers) < 2:
            return [None] * len(layers)
        costs = [self._costs(a, b) for a, b in zip(layers, layers[1:])]
        # Per candidate: cheapest cost from each end of the chain, and the index
        # of the neighbour giving it.
        before = [([0.0] * len(layers[0]), [-1] * len(layers[0]))]
        for _, by_target in costs:
            before.append(_cheapest(before[-1][0], by_target))
        after = [([0.0] * len(layers[-1]), [-1] * len(layers[-1]))]
        for by_source, _ in reversed(costs):
            after.append(_cheapest(after[-1][0], by_source))
        after.reverse()

        winners: list[Optional[PathNode]] = []
        for i, layer in enumerate(layers):
            totals = map(add, before[i][0], after[i][0])
            ranked = sorted((total, j) for j, total in enumerate(totals))
            best = ranked[0][1]
            neighbours = []
            if i > 0:
                neighbours.append(layers[i - 1][before[i][1][best]])
            if i < len(costs):
                neighbours.append(layers[i + 1][after[i][1][best]])
            clear = len(ranked) == 1 or ranked[1][0] - ranked[0][0] >= _INFERENCE_MARGIN
            plausible = all(self._in_range(layer[best], n) for n in neighbours)
            winners.append(layer[best] if clear and plausible else None)
        return winners

    def _place(self, node_hash: str) -> tuple[Hop, tuple[PathNode, ...]]:
        """The hop on its own, and the nodes it may be placed at in a chain."""
        candidates = self.candidates(node_hash)
        status = self.status(node_hash)
        located = [n for n in candidates if n.location]
        if status is PathStatus.UNIQUE:
            return (status, candidates[0]), tuple(located)
        located = [n for n in located if self._is_active(n)]
        return (status, None), tuple(located)

    def _build_costs(
        self, from_nodes: tuple[PathNode, ...], to_nodes: tuple[PathNode, ...]
    ) -> tuple[_Matrix, _Matrix]:
        """Hop costs, as rows per source node and as rows per target node."""
        targets = [(n.public_key, _position(n)) for n in to_nodes]
        by_source = []
        for node in from_nodes:
            here = _position(node)
            row = []
            for public_key, there in targets:
                if public_key == node.public_key:
                    # A repeater does not hear itself: staying put is not free.
                    row.append(_REPEAT_COST)
                elif here is None or there is None:
                    row.append(_MAX_HOP_COST)
                else:
                    row.append(min(_MAX_HOP_COST, dist(here, there) ** 2))
            by_source.append(row)
        return by_source, [list(column) for column in zip(*by_source)]

    def _in_range(self, a: PathNode, b: PathNode) -> Optional[bool]:
        """Whether a radio link is plausible; ``None`` when unknowable."""
        if a.location is None or b.location is None:
            return None
        return distance_km(a.location, b.location) <= self._max_link_km
