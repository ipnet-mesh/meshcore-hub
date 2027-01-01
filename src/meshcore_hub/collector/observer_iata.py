"""Remember the IATA area code each observer reports under.

Observers publish to ``<prefix>/<iata>/<public_key>/<feed>``. The code is chosen
by whoever runs the observer, so it is a hint for grouping, not a location.
"""

import logging
import re
import time
from typing import Optional

from sqlalchemy import update

from meshcore_hub.common.database import DatabaseManager
from meshcore_hub.common.models import Node

logger = logging.getLogger(__name__)

_TOPIC = re.compile(
    r"(?:^|/)(?P<iata>[A-Za-z]{3})/[0-9A-Fa-f]{64}/(?:packets|status|internal)/?$"
)
# Shipped as the default in the packet capture config, so it names no place.
_PLACEHOLDER = "LOC"
# Unchanged codes are written again this often, in case the node was recreated.
_REFRESH_SECONDS = 3600.0


def parse_iata(topic: str) -> Optional[str]:
    """The upper-case area code in an upload topic, if it has a real one."""
    match = _TOPIC.search(topic)
    iata = match["iata"].upper() if match else None
    return None if iata == _PLACEHOLDER else iata


class ObserverIataTracker:
    """Writes area codes to ``nodes.iata``, skipping ones already stored."""

    def __init__(self, db: DatabaseManager) -> None:
        self._db = db
        self._stored: dict[str, tuple[str, float]] = {}

    def record(self, topic: str, public_key: str) -> None:
        """Store the code from *topic*. Never raises, so ingest is unaffected."""
        iata = parse_iata(topic)
        if iata is None:
            return
        now = time.monotonic()
        stored = self._stored.get(public_key)
        if stored and stored[0] == iata and now - stored[1] < _REFRESH_SECONDS:
            return
        try:
            with self._db.session_scope() as session:
                found = session.scalar(
                    update(Node)
                    .where(Node.public_key == public_key)
                    .values(iata=iata)
                    .returning(Node.id)
                )
        except Exception:
            logger.exception("Error storing area code for %s...", public_key[:12])
            return
        if found:
            self._stored[public_key] = (iata, now)
