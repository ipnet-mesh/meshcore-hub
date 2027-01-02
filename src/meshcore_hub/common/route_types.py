"""Packet route types."""

from sqlalchemy import ColumnElement, or_

from meshcore_hub.common.models.advertisement import Advertisement

FLOOD_ROUTE_TYPES = ("flood", "transport_flood")


def flood_adverts() -> ColumnElement[bool]:
    """Filter for flood adverts, including old ones with no route type."""
    return or_(
        Advertisement.route_type.in_(FLOOD_ROUTE_TYPES),
        Advertisement.route_type.is_(None),
    )
