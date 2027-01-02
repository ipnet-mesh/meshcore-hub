"""Grouped raw packet routes — one entry per unique packet_hash."""

from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from fastapi import APIRouter, HTTPException, Query, Request
from sqlalchemy import ColumnElement, Select, asc, desc, func, or_, select
from sqlalchemy.orm import aliased, selectinload

from meshcore_hub.api.auth import RequireRead
from meshcore_hub.api.cache import cached, sorted_query_string
from meshcore_hub.api.channel_visibility import (
    get_max_visibility_level,
    get_visible_channel_indices,
    resolve_user_role,
)
from meshcore_hub.api.dependencies import DbSession
from meshcore_hub.api.related import (
    find_related,
    sender_prefix_clause,
    visible_packet_clause,
)
from meshcore_hub.collector.path_stats import travelled_path_clauses
from meshcore_hub.collector.routes import _hex_prefix_end
from meshcore_hub.common.models import Node, NodeTag, PacketPathHop, RawPacket
from meshcore_hub.common.schemas.raw_packets import (
    GroupedPacketList,
    GroupedPacketRead,
    PacketReceptionInfo,
)

router = APIRouter()

SEARCH_DEFAULT_WINDOW_DAYS = 7
VALID_SORT_COLUMNS = {"time", "event_type", "reception_count"}


def _group_key_builder(request: Request) -> str:
    role = resolve_user_role(request) or "anonymous"
    return f"packet_groups:role={role}:{sorted_query_string(request)}"


def _get_tag_name(node: Optional[Node]) -> Optional[str]:
    if not node or not node.tags:
        return None
    for tag in node.tags:
        if tag.key == "name":
            return tag.value
    return None


@router.get("", response_model=GroupedPacketList)
@cached("packet_groups", key_builder=_group_key_builder)
def list_packet_groups(
    _: RequireRead,
    session: DbSession,
    request: Request,
    search: Optional[str] = Query(
        None, description="Search in packet hash or observer name"
    ),
    event_type: Optional[str] = Query(None, description="Filter by event type"),
    channel_idx: Optional[int] = Query(None, description="Filter by channel index"),
    path_hash_bytes: Optional[int] = Query(
        None, ge=1, le=3, description="Filter by path-hash byte width (1/2/3)"
    ),
    path_node: Optional[str] = Query(
        None,
        pattern=r"^([0-9A-Fa-f]{2}){1,3}$",
        description="Filter to flood packets relayed by this path hash (1-3 bytes)",
    ),
    source: Optional[str] = Query(
        None,
        pattern=r"^[0-9A-Fa-f]{8,64}$",
        description="Filter by sender public key, or a prefix stored for it",
    ),
    observed_by: Optional[list[str]] = Query(
        None, description="Filter by observer node public keys"
    ),
    route_type: Optional[str] = Query(
        None,
        description="Comma-separated route types (flood, transport_flood, direct, transport_direct)",
    ),
    since: Optional[datetime] = Query(None, description="Start timestamp"),
    until: Optional[datetime] = Query(None, description="End timestamp"),
    sort: Optional[str] = Query(
        None, description="Sort column: time, event_type, reception_count"
    ),
    order: Optional[str] = Query(None, description="asc or desc"),
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
) -> GroupedPacketList:
    """List deduplicated packet groups — one row per unique packet_hash.

    Rows with no packet_hash are excluded (they cannot be meaningfully grouped).
    The 7-day default window applies unless ``since`` is provided.
    """
    sort = sort if sort in VALID_SORT_COLUMNS else "time"
    order = order if order in ("asc", "desc") else "desc"

    role = resolve_user_role(request)
    max_level = get_max_visibility_level(role)
    visible_indices = get_visible_channel_indices(session, max_level)

    # Default time window — keeps GROUP BY bounded when no explicit since/until.
    if since is None:
        since = datetime.now(timezone.utc) - timedelta(days=SEARCH_DEFAULT_WINDOW_DAYS)

    # ── Phase 1: GROUP BY packet_hash to paginate over distinct groups ────────
    where: list[ColumnElement[bool]] = [
        RawPacket.packet_hash.is_not(None),
        RawPacket.received_at >= since,
    ]
    having: list[ColumnElement[bool]] = []

    if search:
        pattern = f"%{search}%"
        tagged = select(NodeTag.node_id).where(
            NodeTag.key == "name", NodeTag.value.ilike(pattern)
        )
        where.append(
            or_(
                RawPacket.packet_hash.ilike(pattern),
                RawPacket.observer_node_id.in_(
                    select(Node.id).where(
                        or_(Node.name.ilike(pattern), Node.id.in_(tagged))
                    )
                ),
            )
        )

    if event_type:
        where.append(RawPacket.event_type == event_type)

    if channel_idx is not None:
        where.append(RawPacket.channel_idx == channel_idx)

    if path_node:
        prefix = path_node.upper()
        relayed = (
            select(PacketPathHop.packet_hash)
            .join(RawPacket, RawPacket.id == PacketPathHop.raw_packet_id)
            .where(
                PacketPathHop.node_hash >= prefix,
                PacketPathHop.node_hash < _hex_prefix_end(prefix),
                PacketPathHop.received_at >= since,
                PacketPathHop.packet_hash.is_not(None),
                *travelled_path_clauses(),
            )
        )
        if until:
            relayed = relayed.where(PacketPathHop.received_at <= until)
        where += [
            RawPacket.packet_hash.in_(relayed.correlate(None)),
            # Paths on channels the viewer cannot see are redacted; matching
            # on them here would disclose which repeaters they crossed.
            visible_packet_clause(visible_indices),
        ]

    if source:
        # Senders are redacted on those channels too.
        where += [
            sender_prefix_clause(RawPacket.source_pubkey_prefix, source),
            visible_packet_clause(visible_indices),
        ]

    if observed_by:
        # Match whole groups, so the reception counts still cover everyone.
        heard = (
            select(RawPacket.packet_hash)
            .join(Node, Node.id == RawPacket.observer_node_id)
            .where(
                Node.public_key.in_(observed_by),
                RawPacket.packet_hash.is_not(None),
                RawPacket.received_at >= since,
            )
        )
        if until:
            heard = heard.where(RawPacket.received_at <= until)
        where.append(RawPacket.packet_hash.in_(heard.correlate(None)))

    if until:
        where.append(RawPacket.received_at <= until)

    if route_type:
        # Receptions can differ, so test the group and keep its counts complete.
        types = [t.strip().lower() for t in route_type.split(",") if t.strip()]
        having.append(func.bool_or(RawPacket.route_type.in_(types)))

    if path_hash_bytes is not None:
        having.append(func.max(RawPacket.path_hash_bytes) == path_hash_bytes)

    sort_exprs: dict[str, Any] = {
        "time": func.min(RawPacket.received_at),
        "event_type": func.min(RawPacket.event_type),
        "reception_count": func.count(RawPacket.id),
    }

    def groups(*columns: Any) -> Select[Any]:
        return (
            select(RawPacket.packet_hash, *columns)
            .where(*where)
            .group_by(RawPacket.packet_hash)
            .having(*having)
        )

    # Only what sorting needs: this covers every group in the window, so the
    # counts below are left to the page that is shown.
    direction = desc if order == "desc" else asc
    page_rows = session.execute(
        groups(func.count().over().label("total"))
        .order_by(direction(sort_exprs[sort]), RawPacket.packet_hash)
        .offset(offset)
        .limit(limit)
    ).all()
    if page_rows:
        total = page_rows[0].total
    elif offset:
        # Past the last page, so no row carries the total.
        total = (
            session.scalar(select(func.count()).select_from(groups().subquery())) or 0
        )
    else:
        total = 0
    hashes: list[str] = [row.packet_hash for row in page_rows]

    if not hashes:
        return GroupedPacketList(items=[], total=total, limit=limit, offset=offset)

    group_rows = session.execute(
        groups(
            func.count(RawPacket.id).label("reception_count"),
            func.count(RawPacket.observer_node_id.distinct()).label("observer_count"),
            func.min(RawPacket.received_at).label("first_seen"),
            func.max(RawPacket.path_hash_bytes).label("path_hash_bytes"),
        ).where(RawPacket.packet_hash.in_(hashes))
    ).all()

    # ── Phase 2: Lightweight metadata fetch — no raw_hex, no decoded ──────────
    meta_query = (
        select(
            RawPacket.id,
            RawPacket.packet_hash,
            RawPacket.event_type,
            RawPacket.channel_idx,
            RawPacket.packet_type,
            RawPacket.payload_type,
            RawPacket.route_type,
            RawPacket.source_pubkey_prefix,
            RawPacket.received_at,
        )
        .where(RawPacket.packet_hash.in_(hashes))
        .order_by(RawPacket.received_at.asc())
    )

    meta_rows = session.execute(meta_query).all()

    # Pick first (oldest) row per hash as the representative display row
    representative: dict[str, Any] = {}
    for row in meta_rows:
        if row.packet_hash not in representative:
            representative[row.packet_hash] = row

    group_counts = {r.packet_hash: r for r in group_rows}
    # Retention may have removed a packet since the page was picked.
    hashes = [h for h in hashes if h in group_counts]

    items = []
    for h in hashes:
        rep = representative.get(h)
        grp = group_counts[h]
        is_redacted = bool(
            rep is not None
            and rep.channel_idx is not None
            and rep.channel_idx not in visible_indices
        )
        items.append(
            GroupedPacketRead(
                packet_hash=h,
                event_type=rep.event_type if rep else None,
                channel_idx=rep.channel_idx if rep else None,
                packet_type=rep.packet_type if rep else None,
                payload_type=rep.payload_type if rep else None,
                route_type=rep.route_type if rep else None,
                source_pubkey_prefix=(
                    None if is_redacted else (rep.source_pubkey_prefix if rep else None)
                ),
                reception_count=grp.reception_count,
                observer_count=grp.observer_count,
                path_hash_bytes=(None if is_redacted else grp.path_hash_bytes),
                receptions=[],
                first_seen=grp.first_seen,
                redacted=is_redacted,
                raw_hex=None,
                decoded=None,
            )
        )

    return GroupedPacketList(items=items, total=total, limit=limit, offset=offset)


@router.get("/{packet_hash}", response_model=GroupedPacketRead)
def get_packet_group(
    _: RequireRead,
    session: DbSession,
    request: Request,
    packet_hash: str,
) -> GroupedPacketRead:
    """Full detail for a packet group, including all (observer, path) receptions."""
    ObserverNode = aliased(Node)

    rows = session.execute(
        select(
            RawPacket,
            ObserverNode.public_key.label("observer_pk"),
            ObserverNode.name.label("observer_name"),
            ObserverNode.id.label("observer_id"),
        )
        .outerjoin(ObserverNode, RawPacket.observer_node_id == ObserverNode.id)
        .where(RawPacket.packet_hash == packet_hash)
        .order_by(RawPacket.received_at.asc())
    ).all()

    if not rows:
        raise HTTPException(status_code=404, detail="Packet group not found")

    role = resolve_user_role(request)
    max_level = get_max_visibility_level(role)
    visible_indices = get_visible_channel_indices(session, max_level)

    observer_ids = {row.observer_id for row in rows if row.observer_id}
    nodes_by_id: dict[str, Node] = {}
    if observer_ids:
        nodes = (
            session.execute(
                select(Node)
                .where(Node.id.in_(observer_ids))
                .options(selectinload(Node.tags))
            )
            .scalars()
            .all()
        )
        nodes_by_id = {n.id: n for n in nodes}

    # Batch-fetch path hashes from the hop table (one query for all receptions)
    packet_ids = [row[0].id for row in rows]
    hops_by_packet: dict[str, list[str]] = {}
    if packet_ids:
        hop_rows = session.execute(
            select(
                PacketPathHop.raw_packet_id,
                PacketPathHop.node_hash,
            )
            .where(PacketPathHop.raw_packet_id.in_(packet_ids))
            .order_by(PacketPathHop.raw_packet_id, PacketPathHop.position)
        ).all()
        for rp_id, node_hash in hop_rows:
            hops_by_packet.setdefault(rp_id, []).append(node_hash)

    receptions: list[PacketReceptionInfo] = []
    for row in rows:
        packet = row[0]
        is_redacted = (
            packet.channel_idx is not None and packet.channel_idx not in visible_indices
        )
        observer_node = nodes_by_id.get(row.observer_id) if row.observer_id else None
        receptions.append(
            PacketReceptionInfo(
                packet_id=packet.id,
                observed_by=row.observer_pk,
                observer_name=row.observer_name,
                observer_tag_name=_get_tag_name(observer_node),
                snr=packet.snr,
                path_len=packet.path_len,
                path_hashes=(None if is_redacted else hops_by_packet.get(packet.id)),
                received_at=packet.received_at,
                redacted=is_redacted,
            )
        )

    first_packet = rows[0][0]
    all_redacted = all(r.redacted for r in receptions)
    unique_observers = len({r.observed_by for r in receptions if r.observed_by})

    # Use first non-redacted row for the shared raw_hex/decoded panel
    rep_packet = None
    for row in rows:
        p = row[0]
        if p.channel_idx is None or p.channel_idx in visible_indices:
            rep_packet = p
            break

    return GroupedPacketRead(
        packet_hash=packet_hash,
        event_type=first_packet.event_type,
        channel_idx=first_packet.channel_idx,
        packet_type=first_packet.packet_type,
        payload_type=first_packet.payload_type,
        route_type=first_packet.route_type,
        source_pubkey_prefix=(
            None if all_redacted else first_packet.source_pubkey_prefix
        ),
        reception_count=len(receptions),
        observer_count=unique_observers,
        receptions=receptions,
        first_seen=first_packet.received_at,
        redacted=all_redacted,
        raw_hex=rep_packet.raw_hex if rep_packet else None,
        decoded=rep_packet.decoded if rep_packet else None,
        related=(
            find_related(session, rep_packet, visible_indices, max_level)
            if rep_packet
            else None
        ),
    )
