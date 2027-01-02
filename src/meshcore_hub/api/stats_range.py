"""Ranges of recorded days, and how they are divided into chart points."""

from dataclasses import dataclass
from datetime import date, timedelta
from enum import Enum
from typing import Any, Optional

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from meshcore_hub.common.models import ActivityDay, NodeActivityDaily

_DAY = timedelta(days=1)


class StatsRange(str, Enum):
    """Ranges the dashboard offers."""

    WEEK = "7d"
    MONTH = "30d"
    QUARTER = "90d"
    YEAR = "1y"
    ALL = "all"


# A year is 52 whole weeks, so that every point covers seven days.
RANGE_DAYS = {
    StatsRange.WEEK: 7,
    StatsRange.MONTH: 30,
    StatsRange.QUARTER: 90,
    StatsRange.YEAR: 364,
}


class Source(Enum):
    """What was recorded; each has its own history."""

    EVENTS = "events"
    PACKETS = "packets"
    NODES = "nodes"


@dataclass(frozen=True)
class Bucket:
    """The days of one chart point."""

    start: date
    end: date
    # Whether the period was cut short by the start or end of the range.
    whole: bool


@dataclass(frozen=True)
class Window:
    """A range, limited to the days since recording began."""

    start: date
    end: date
    recorded: frozenset[date]
    # None for all time.
    days: Optional[int]

    @property
    def first(self) -> date:
        return min(self.recorded)

    def covers(self, start: date, end: date) -> bool:
        """Whether every day was recorded."""
        days = (end - start).days + 1
        return all(start + _DAY * n in self.recorded for n in range(days))

    def previous(self) -> Optional[tuple[date, date]]:
        """The range before this one, if both were recorded in full."""
        if self.days is None:
            return None
        start = self.end - _DAY * (2 * self.days - 1)
        if not self.covers(start, self.end):
            return None
        return start, start + _DAY * (self.days - 1)

    @property
    def step(self) -> str:
        days = (self.end - self.start).days + 1
        return "day" if days <= 90 else "week" if days <= 730 else "month"

    def buckets(self) -> list[Bucket]:
        """Chart points, oldest first. Weeks are counted back from the end."""
        result: list[Bucket] = []
        end = self.end
        while end >= self.start:
            whole = True
            if self.step == "day":
                start = end
            elif self.step == "week":
                start = end - _DAY * 6
            else:
                start = end.replace(day=1)
                whole = (end + _DAY).day == 1
            result.append(
                Bucket(max(start, self.start), end, whole and start >= self.start)
            )
            end = start - _DAY
        return result[::-1]

    def period(self) -> dict[str, Any]:
        """Fields of ``StatsPeriod``."""
        return {
            "start": self.start,
            "end": self.end,
            "recorded_since": self.first,
            "shortened": self.days is not None
            and self.start > self.end - _DAY * (self.days - 1),
        }


def load_window(
    session: Session, stats_range: StatsRange, source: Source
) -> Optional[Window]:
    """The range up to the last recorded day, or None if there is none."""
    column = (
        ActivityDay.packets_recorded_at
        if source is Source.PACKETS
        else ActivityDay.events_recorded_at
    )
    query = select(ActivityDay.date).where(column.is_not(None))
    if source is Source.NODES:
        # This history can be given a limit of its own.
        query = query.where(
            ActivityDay.date
            >= select(func.min(NodeActivityDaily.date)).scalar_subquery()
        )
    recorded = frozenset(session.scalars(query))
    if not recorded:
        return None
    end = max(recorded)
    start = min(recorded)
    days = RANGE_DAYS.get(stats_range)
    if days is not None:
        start = max(start, end - _DAY * (days - 1))
    return Window(start, end, recorded, days)
