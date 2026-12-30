"""Geographic helpers shared by the API and web tiers."""

import math
from collections.abc import Mapping
from typing import Any, Optional

EARTH_RADIUS_KM = 6371.0


def _tag_float(value: Any) -> Optional[float]:
    try:
        result = float(value)
    except (ValueError, TypeError):
        return None
    return result if math.isfinite(result) else None


def effective_location(
    tags: Mapping[str, Any], lat: Optional[float], lon: Optional[float]
) -> Optional[tuple[float, float]]:
    """Resolve a node's position: ``lat``/``lon`` tags override advertised GPS.

    Returns ``None`` when either coordinate is missing or both are zero (the
    value nodes advertise when they have no fix).
    """
    tag_lat = _tag_float(tags.get("lat"))
    tag_lon = _tag_float(tags.get("lon"))
    final_lat = tag_lat if tag_lat is not None else lat
    final_lon = tag_lon if tag_lon is not None else lon
    if final_lat is None or final_lon is None:
        return None
    if final_lat == 0.0 and final_lon == 0.0:
        return None
    return final_lat, final_lon


def distance_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Great-circle distance between two ``(lat, lon)`` points."""
    lat1, lon1, lat2, lon2 = map(math.radians, (*a, *b))
    h = (
        math.sin((lat2 - lat1) / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    )
    return 2 * EARTH_RADIUS_KM * math.asin(min(1.0, math.sqrt(h)))
