"""Schemas for the long-range dashboard statistics."""

from datetime import date
from typing import Optional

from pydantic import BaseModel, Field

from meshcore_hub.common.schemas.messages import BreakdownBucket


class StatsPeriod(BaseModel):
    """The part of the requested range that has been recorded."""

    start: Optional[date] = Field(None, description="First day covered")
    end: Optional[date] = Field(None, description="Last day covered")
    recorded_since: Optional[date] = Field(None, description="First day ever recorded")
    shortened: bool = Field(
        False, description="Whether recording began after the range did"
    )


class TrendPoint(BaseModel):
    """One day, week or month of a trend."""

    start: date
    end: date
    count: Optional[int] = Field(None, description="Null if nothing was recorded")
    complete: bool = Field(..., description="Whether the whole period was recorded")


class Trend(StatsPeriod):
    """How a metric developed over a range."""

    step: str = Field("day", description="Length of a point: day, week or month")
    data: list[TrendPoint] = Field(default_factory=list)
    total: Optional[int] = Field(None, description="Figure for the whole range")
    previous_total: Optional[int] = Field(
        None, description="The same for the range before, if fully recorded"
    )
    available_from: Optional[date] = Field(
        None, description="First day whose individual events are all still held"
    )


class Breakdown(StatsPeriod):
    """What a metric was made up of over a range."""

    data: list[BreakdownBucket] = Field(default_factory=list)


class BusiestHours(StatsPeriod):
    """Average activity by weekday and hour in the requested time zone."""

    averages: list[list[Optional[float]]] = Field(
        default_factory=list, description="Monday to Sunday, each with 24 hours"
    )


class TopNode(BaseModel):
    """A node and its count. Names are missing for nodes since removed."""

    public_key: str
    count: int
    name: Optional[str] = None
    tag_name: Optional[str] = None
    exists: bool


class TopNodes(StatsPeriod):
    """The most active nodes over a range."""

    data: list[TopNode] = Field(default_factory=list)


class RecordDay(BaseModel):
    """The busiest day of a metric."""

    date: date
    count: int


class ActivityRecord(BaseModel):
    """All-time figures of one metric."""

    total: int
    busiest: Optional[RecordDay] = None
    since: date


class DashboardRecords(BaseModel):
    """All-time figures. A metric is null until its first day is recorded."""

    packets: Optional[ActivityRecord] = None
    messages: Optional[ActivityRecord] = None
    adverts: Optional[ActivityRecord] = None
    active_nodes: Optional[ActivityRecord] = None
