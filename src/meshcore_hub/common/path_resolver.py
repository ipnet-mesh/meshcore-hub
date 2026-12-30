"""Resolve on-air path hashes to nodes, stating how certain the match is.

A path hash is the first 1-3 bytes of a repeater's public key, so several
nodes can share one. Nothing here guesses: a hash or link that cannot be
narrowed to one answer is reported as ambiguous.
"""

from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from enum import Enum
from typing import Optional

from meshcore_hub.common.geo import distance_km

RELAY_TYPES = frozenset({"repeater", "room"})
# Clients do not relay, so a hash matching only these belongs to some repeater
# the hub has not identified.
CLIENT_TYPES = frozenset({"chat", "companion"})
_HASH_CHARS = (2, 4, 6)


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


class PathResolver:
    """Resolves hashes and links against a fixed set of known nodes."""

    def __init__(self, nodes: Iterable[PathNode], max_link_km: float) -> None:
        self._max_link_km = max_link_km
        self._by_prefix: dict[str, list[PathNode]] = defaultdict(list)
        self._by_key: dict[str, PathNode] = {}
        for node in nodes:
            key = node.public_key.upper()
            self._by_key[key] = node
            for chars in _HASH_CHARS:
                self._by_prefix[key[:chars]].append(node)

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

    def _in_range(self, a: PathNode, b: PathNode) -> Optional[bool]:
        """Whether a radio link is plausible; ``None`` when unknowable."""
        if a.location is None or b.location is None:
            return None
        return distance_km(a.location, b.location) <= self._max_link_km
