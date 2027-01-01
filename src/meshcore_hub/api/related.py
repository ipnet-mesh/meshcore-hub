"""Find the entities related to a packet, message or node key prefix.

Packets and messages store only a leading slice of the sender's public key, so
a node is returned only when exactly one matches: a guess would point people
at the wrong node.
"""

from collections.abc import Iterable

from sqlalchemy import ColumnElement, or_, select
from sqlalchemy.orm import selectinload
from sqlalchemy.sql.expression import SQLColumnExpression

from meshcore_hub.api.channel_visibility import VISIBILITY_LEVELS
from meshcore_hub.api.dependencies import DbSession
from meshcore_hub.api.observer_utils import resolve_sender_names
from meshcore_hub.common.models import (
    Advertisement,
    Message,
    Node,
    RawPacket,
    Route,
    RouteRecentMatch,
)
from meshcore_hub.common.schemas.raw_packets import (
    RelatedAdvertisement,
    RelatedEntities,
    RelatedMessage,
    RelatedNode,
    RelatedRoute,
)

# The collector stores at most this much of a sender's key.
SENDER_PREFIX_LENGTH = 12


def sender_prefix_clause(
    column: SQLColumnExpression[str | None], public_key: str
) -> ColumnElement[bool]:
    """Match a stored sender prefix against a public key, ignoring case.

    Comparing with exact values, rather than ``lower()``, keeps indexes usable.
    """
    prefix = public_key[:SENDER_PREFIX_LENGTH]
    return column.in_({prefix, prefix.upper(), prefix.lower()})


def visible_packet_clause(visible_indices: set[int]) -> ColumnElement[bool]:
    """Exclude packets whose details the viewer cannot see.

    Needed wherever a filter matches on a redacted field: the result would
    otherwise disclose the value that redaction hides.
    """
    return or_(
        RawPacket.channel_idx.is_(None),
        RawPacket.channel_idx.in_(visible_indices),
    )


def resolve_sender_keys(session: DbSession, prefixes: Iterable[str]) -> dict[str, str]:
    """Map each prefix to a node's public key, where exactly one node matches."""
    unique = {p for p in prefixes if p}
    if not unique:
        return {}
    keys = (
        session.execute(
            select(Node.public_key).where(
                or_(*[Node.public_key.startswith(p.lower()) for p in unique])
            )
        )
        .scalars()
        .all()
    )
    resolved: dict[str, str] = {}
    for prefix in unique:
        matches = [key for key in keys if key.startswith(prefix.lower())]
        if len(matches) == 1:
            resolved[prefix] = matches[0]
    return resolved


def _related_node(session: DbSession, public_key: str) -> RelatedNode | None:
    node = session.execute(
        select(Node)
        .where(Node.public_key == public_key)
        .options(selectinload(Node.tags))
    ).scalar_one_or_none()
    if node is None:
        return None
    tag_name = next((tag.value for tag in node.tags if tag.key == "name"), None)
    return RelatedNode(
        public_key=node.public_key,
        name=tag_name or node.name,
        adv_type=node.adv_type,
    )


def find_related(
    session: DbSession,
    packet: RawPacket,
    visible_indices: set[int],
    max_level: int,
) -> RelatedEntities:
    """Return what a packet links to.

    Callers must not use this for a packet that is redacted for the viewer.
    """
    advertisement = None
    message = None
    routes: list[RelatedRoute] = []
    sender_key: str | None = None

    if packet.packet_hash:
        advert = (
            session.execute(
                select(Advertisement)
                .where(Advertisement.packet_hash == packet.packet_hash)
                .order_by(Advertisement.received_at)
                .limit(1)
            )
            .scalars()
            .first()
        )
        if advert:
            advertisement = RelatedAdvertisement(
                public_key=advert.public_key, name=advert.name
            )
            # An advert carries the full key, so no prefix lookup is needed.
            sender_key = advert.public_key

        found = (
            session.execute(
                select(Message)
                .where(
                    Message.packet_hash == packet.packet_hash,
                    or_(
                        Message.message_type != "channel",
                        Message.channel_idx.is_(None),
                        Message.channel_idx.in_(visible_indices),
                    ),
                )
                .order_by(Message.received_at)
                .limit(1)
            )
            .scalars()
            .first()
        )
        if found:
            prefix = found.pubkey_prefix
            names, tag_names = resolve_sender_names(session, [prefix] if prefix else [])
            message = RelatedMessage(
                message_type=found.message_type,
                channel_idx=found.channel_idx,
                text=found.text,
                sender_name=(
                    (tag_names.get(prefix) or names.get(prefix)) if prefix else None
                ),
            )

        visibilities = [v for v, lvl in VISIBILITY_LEVELS.items() if lvl <= max_level]
        routes = [
            RelatedRoute(id=route_id, from_label=from_label, to_label=to_label)
            for route_id, from_label, to_label in session.execute(
                select(Route.id, Route.from_label, Route.to_label)
                .join(RouteRecentMatch, RouteRecentMatch.route_id == Route.id)
                .join(RawPacket, RawPacket.id == RouteRecentMatch.raw_packet_id)
                .where(
                    RawPacket.packet_hash == packet.packet_hash,
                    Route.visibility.in_(visibilities),
                )
                .distinct()
                .order_by(Route.from_label, Route.to_label)
            ).all()
        ]

    prefix = packet.source_pubkey_prefix
    if sender_key is None and prefix:
        sender_key = resolve_sender_keys(session, [prefix]).get(prefix)

    return RelatedEntities(
        source_node=_related_node(session, sender_key) if sender_key else None,
        message=message,
        advertisement=advertisement,
        routes=routes,
    )
