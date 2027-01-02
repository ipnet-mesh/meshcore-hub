"""Permanent activity summaries behind the long-range dashboard charts.

Events and raw packets are purged after a few days or weeks. These small
per-day summaries are kept for good, so they use natural keys rather than the
usual UUID and timestamps.
"""

import datetime as dt
from typing import Optional

from sqlalchemy import Date, DateTime, Index, Integer, SmallInteger, String
from sqlalchemy.orm import Mapped, mapped_column

from meshcore_hub.common.models.base import Base

METRIC_ADVERT = "advert"
METRIC_MESSAGE = "message"
METRIC_PACKET_TYPE = "packet_type"
METRIC_PACKET_WIDTH = "packet_width"

# ``ActivityHourly.key`` of messages that were not sent to a known channel.
MESSAGE_DIRECT = "direct"
# ``ActivityHourly.key`` of packets without an event type.
PACKET_TYPE_UNKNOWN = "unknown"


class ActivityHourly(Base):
    """How often something happened in one UTC hour. Zeros are not stored.

    ``key`` divides each metric: messages by channel index, packets by event
    type or by path hash width in bytes. Adverts use an empty key.
    """

    __tablename__ = "activity_hourly"

    date: Mapped[dt.date] = mapped_column(Date, primary_key=True)
    hour: Mapped[int] = mapped_column(
        SmallInteger, primary_key=True, autoincrement=False
    )
    metric: Mapped[str] = mapped_column(String(20), primary_key=True)
    key: Mapped[str] = mapped_column(String(50), primary_key=True)
    count: Mapped[int] = mapped_column(Integer, nullable=False)


class ActivityDay(Base):
    """A UTC day that has been summarised.

    Tells a day on which nothing happened from one that was never recorded.
    Events and packets are recorded separately, as they are kept for different
    lengths of time.
    """

    __tablename__ = "activity_day"

    date: Mapped[dt.date] = mapped_column(Date, primary_key=True)
    events_recorded_at: Mapped[Optional[dt.datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    packets_recorded_at: Mapped[Optional[dt.datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Recorded along with the events.
    nodes_total: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    nodes_new: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)


class NodeActivityDaily(Base):
    """What one node did on one UTC day.

    Identified by public key, not a foreign key, so that the history survives
    the removal of inactive nodes.
    """

    __tablename__ = "node_activity_daily"
    __table_args__ = (Index("ix_node_activity_daily_public_key", "public_key"),)

    date: Mapped[dt.date] = mapped_column(Date, primary_key=True)
    public_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    # Flood adverts sent.
    advert_count: Mapped[int] = mapped_column(Integer, nullable=False)
    # Events reported as an observer.
    heard_count: Mapped[int] = mapped_column(Integer, nullable=False)
