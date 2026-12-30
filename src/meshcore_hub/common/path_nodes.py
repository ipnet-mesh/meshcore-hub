"""Load known nodes from the database for path resolution."""

from collections import defaultdict
from datetime import datetime
from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from meshcore_hub.common.config import get_collector_settings
from meshcore_hub.common.geo import effective_location
from meshcore_hub.common.models import Node, NodeTag
from meshcore_hub.common.path_resolver import PathNode, PathResolver

_LOCATION_AND_NAME_TAGS = ("lat", "lon", "name")


def load_resolver(
    session: Session, active_since: Optional[datetime] = None
) -> PathResolver:
    """Build a resolver over every known node; tags override advertised data."""
    tags: dict[str, dict[str, Optional[str]]] = defaultdict(dict)
    for tag in session.execute(
        select(NodeTag.node_id, NodeTag.key, NodeTag.value).where(
            NodeTag.key.in_(_LOCATION_AND_NAME_TAGS)
        )
    ):
        tags[tag.node_id][tag.key] = tag.value

    rows = session.execute(
        select(
            Node.id,
            Node.public_key,
            Node.name,
            Node.adv_type,
            Node.lat,
            Node.lon,
            Node.last_seen,
        ).order_by(Node.public_key)
    )
    return PathResolver(
        [
            PathNode(
                id=row.id,
                public_key=row.public_key,
                name=tags[row.id].get("name") or row.name,
                adv_type=row.adv_type,
                location=effective_location(tags[row.id], row.lat, row.lon),
                last_seen=row.last_seen,
            )
            for row in rows
        ],
        max_link_km=get_collector_settings().path_link_max_km,
        active_since=active_since,
    )
