"""Daily relay and link statistics derived from flood packet paths.

``raw_packets`` (and the ``packet_path_hops`` that cascade from them) are kept
for only a couple of days, so these small per-day summaries carry the history
behind repeater insights and the topology map.

Most store on-air path **hashes**, not resolved nodes. A hash is only a 1-3
byte public-key prefix, so resolving at read time lets nodes discovered later
improve the interpretation of older days. ``PathNodeDaily`` is the exception:
telling apart nodes that share a hash needs the whole path, which is gone once
the raw packet is purged.
"""

import datetime as dt
from typing import Optional

from sqlalchemy import (
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from meshcore_hub.common.models.base import Base, TimestampMixin, UUIDMixin

# ``PathHopDaily.node_hash`` of the row holding the whole day's distinct
# relayed-packet total. Per-hash counts overlap (one packet crosses several
# repeaters), so the total cannot be derived by summing them.
TOTAL_HASH = "*"


class PathHopDaily(Base, UUIDMixin, TimestampMixin):
    """How often one path hash relayed packets on one UTC day."""

    __tablename__ = "path_hop_daily"
    __table_args__ = (
        UniqueConstraint("date", "node_hash", name="uq_path_hop_daily_date_hash"),
        Index("ix_path_hop_daily_node_hash_date", "node_hash", "date"),
    )

    date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    node_hash: Mapped[str] = mapped_column(String(6), nullable=False)
    packet_count: Mapped[int] = mapped_column(Integer, nullable=False)
    reception_count: Mapped[int] = mapped_column(Integer, nullable=False)
    first_hop_count: Mapped[int] = mapped_column(Integer, nullable=False)
    last_hop_count: Mapped[int] = mapped_column(Integer, nullable=False)
    # Packets where this hash could not be matched to one node. NULL on days
    # summarised before nodes were credited, which have no PathNodeDaily rows.
    unmatched_count: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    last_seen: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )


class PathNodeDaily(Base, UUIDMixin, TimestampMixin):
    """Packets credited to one node, by exact hash or path inference."""

    __tablename__ = "path_node_daily"
    __table_args__ = (
        UniqueConstraint("date", "node_id", name="uq_path_node_daily_date_node"),
        Index("ix_path_node_daily_node_id", "node_id"),
    )

    date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    node_id: Mapped[str] = mapped_column(
        ForeignKey("nodes.id", ondelete="CASCADE"), nullable=False
    )
    packet_count: Mapped[int] = mapped_column(Integer, nullable=False)
    # The part of packet_count that rests on inference alone.
    inferred_count: Mapped[int] = mapped_column(Integer, nullable=False)
    last_seen: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )


class PathLinkDaily(Base, UUIDMixin, TimestampMixin):
    """Directed hop ``from_hash -> to_hash`` traffic on one UTC day."""

    __tablename__ = "path_link_daily"
    __table_args__ = (
        UniqueConstraint(
            "date", "from_hash", "to_hash", name="uq_path_link_daily_date_link"
        ),
    )

    date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    from_hash: Mapped[str] = mapped_column(String(6), nullable=False)
    to_hash: Mapped[str] = mapped_column(String(6), nullable=False)
    packet_count: Mapped[int] = mapped_column(Integer, nullable=False)
    last_seen: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )


class ObserverLinkDaily(Base, UUIDMixin, TimestampMixin):
    """Final hop ``from_hash -> observer`` traffic and SNR on one UTC day."""

    __tablename__ = "observer_link_daily"
    __table_args__ = (
        UniqueConstraint(
            "date",
            "from_hash",
            "observer_node_id",
            name="uq_observer_link_daily_date_link",
        ),
        Index("ix_observer_link_daily_observer_node_id", "observer_node_id"),
    )

    date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    from_hash: Mapped[str] = mapped_column(String(6), nullable=False)
    observer_node_id: Mapped[str] = mapped_column(
        ForeignKey("nodes.id", ondelete="CASCADE"), nullable=False
    )
    packet_count: Mapped[int] = mapped_column(Integer, nullable=False)
    snr_avg: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    snr_count: Mapped[int] = mapped_column(Integer, nullable=False)
    last_seen: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
