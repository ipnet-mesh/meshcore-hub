"""Long-range dashboard statistics, read from the permanent daily summaries."""

from collections import Counter
from datetime import date, datetime, timedelta, timezone
from enum import Enum
from typing import Annotated, Any, Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Query, Request
from sqlalchemy import (
    ColumnElement,
    Date,
    Integer,
    column,
    func,
    select,
    values,
)
from sqlalchemy.orm import Session

from meshcore_hub.api.auth import RequireRead
from meshcore_hub.api.cache import cached, sorted_query_string
from meshcore_hub.api.channel_visibility import (
    get_max_visibility_level,
    get_visible_channel_indices,
    resolve_user_role,
)
from meshcore_hub.api.dependencies import DbSession
from meshcore_hub.api.stats_range import Source, StatsRange, Window, load_window
from meshcore_hub.common.models import (
    ActivityDay,
    ActivityHourly,
    Advertisement,
    Message,
    Node,
    NodeActivityDaily,
    NodeTag,
    RawPacket,
)
from meshcore_hub.common.models.activity_stats import (
    MESSAGE_DIRECT,
    METRIC_ADVERT,
    METRIC_MESSAGE,
    METRIC_PACKET_TYPE,
    METRIC_PACKET_WIDTH,
)
from meshcore_hub.common.schemas.dashboard import (
    ActivityRecord,
    Breakdown,
    BusiestHours,
    DashboardRecords,
    RecordDay,
    TopNode,
    TopNodes,
    Trend,
    TrendPoint,
)
from meshcore_hub.common.schemas.messages import BreakdownBucket

router = APIRouter()

_TOP_BUCKETS = 6
_TOP_NODES = 10

RangeParam = Annotated[
    StatsRange, Query(alias="range", description="Period up to the last recorded day")
]


class ActivityMetric(str, Enum):
    """Things that are counted by the hour."""

    PACKETS = "packets"
    MESSAGES = "messages"
    ADVERTS = "adverts"


class TrendMetric(str, Enum):
    """Metrics with a trend."""

    PACKETS = "packets"
    MESSAGES = "messages"
    ADVERTS = "adverts"
    NODES = "nodes"
    ACTIVE_NODES = "active-nodes"
    NEW_NODES = "new-nodes"


class BreakdownKind(str, Enum):
    """Ways to divide a metric."""

    EVENT_TYPE = "event-type"
    PATH_WIDTH = "path-width"
    CHANNEL = "channel"


class TopNodesKind(str, Enum):
    """What nodes are ranked by."""

    ADVERTS = "adverts"
    HEARD = "heard"


_HOURLY_METRIC = {
    ActivityMetric.PACKETS: METRIC_PACKET_TYPE,
    ActivityMetric.MESSAGES: METRIC_MESSAGE,
    ActivityMetric.ADVERTS: METRIC_ADVERT,
}
_RECEIVED_AT = {
    ActivityMetric.PACKETS: RawPacket.received_at,
    ActivityMetric.MESSAGES: Message.received_at,
    ActivityMetric.ADVERTS: Advertisement.received_at,
}


def _key_builder(request: Request) -> str:
    """Path and query, per role: message figures depend on visible channels."""
    path = request.url.path.rpartition("/dashboard/")[2]
    role = resolve_user_role(request) or "anonymous"
    return f"dashboard/{path}:role={role}:{sorted_query_string(request)}"


def _source(metric: ActivityMetric) -> Source:
    return Source.PACKETS if metric is ActivityMetric.PACKETS else Source.EVENTS


def _visible_channels(session: Session, request: Request) -> list[str]:
    level = get_max_visibility_level(resolve_user_role(request))
    return [str(idx) for idx in get_visible_channel_indices(session, level)]


def _visible_activity(
    session: Session, request: Request, metric: ActivityMetric
) -> list[ColumnElement[bool]]:
    """Filters on ``ActivityHourly`` for what this viewer may see of a metric."""
    clauses = [ActivityHourly.metric == _HOURLY_METRIC[metric]]
    if metric is ActivityMetric.MESSAGES:
        channels = _visible_channels(session, request)
        clauses.append(ActivityHourly.key.in_([MESSAGE_DIRECT, *channels]))
    return clauses


def _activity_by_day(
    session: Session, clauses: list[ColumnElement[bool]]
) -> dict[date, int]:
    rows = session.execute(
        select(ActivityHourly.date, func.sum(ActivityHourly.count))
        .where(*clauses)
        .group_by(ActivityHourly.date)
    )
    return {day: int(count) for day, count in rows}


def _sum_days(counts: dict[date, int], start: date, end: date) -> int:
    return sum(count for day, count in counts.items() if start <= day <= end)


def _count_active(session: Session, periods: list[tuple[date, date]]) -> list[int]:
    """Distinct active nodes in each period."""
    period = values(
        column("n", Integer), column("start", Date), column("end", Date), name="period"
    ).data([(n, *days) for n, days in enumerate(periods)])
    rows = session.execute(
        select(period.c.n, func.count(NodeActivityDaily.public_key.distinct()))
        .join(
            NodeActivityDaily,
            NodeActivityDaily.date.between(period.c.start, period.c.end),
        )
        .group_by(period.c.n)
    )
    counts: dict[int, int] = dict(rows.tuples().all())
    return [counts.get(n, 0) for n in range(len(periods))]


def _first_intact_day(session: Session, metric: ActivityMetric) -> Optional[date]:
    """The first day retention has not reached; the oldest held may be partial."""
    oldest = session.scalar(select(func.min(_RECEIVED_AT[metric])))
    if oldest is None:
        return None
    day: date = oldest.astimezone(timezone.utc).date() + timedelta(days=1)
    return day


@router.get("/trends/{metric}", response_model=Trend)
@cached("dashboard/trends", key_builder=_key_builder)
def get_trend(
    _: RequireRead,
    session: DbSession,
    request: Request,
    metric: TrendMetric,
    stats_range: RangeParam = StatsRange.WEEK,
) -> Trend:
    """Get a metric by day, week or month, compared with the period before."""
    activity = (
        ActivityMetric(metric.value)
        if metric.value in ActivityMetric._value2member_map_
        else None
    )
    source = (
        _source(activity)
        if activity
        else Source.NODES if metric is TrendMetric.ACTIVE_NODES else Source.EVENTS
    )
    window = load_window(session, stats_range, source)
    if window is None:
        return Trend()

    buckets = window.buckets()
    spans = [(bucket.start, bucket.end) for bucket in buckets]
    previous = window.previous()
    counts: list[Optional[int]]
    total: Optional[int]
    previous_total: Optional[int] = None

    if metric is TrendMetric.ACTIVE_NODES:
        distinct = _count_active(session, [*spans, (window.start, window.end)])
        counts, total = list(distinct[:-1]), distinct[-1]
        if previous:
            previous_total = _count_active(session, [previous])[0]
    elif metric is TrendMetric.NODES:
        totals = dict(
            session.execute(
                select(ActivityDay.date, ActivityDay.nodes_total).where(
                    ActivityDay.nodes_total.is_not(None)
                )
            )
            .tuples()
            .all()
        )
        counts = []
        for start, end in spans:
            last = max((day for day in totals if start <= day <= end), default=None)
            counts.append(None if last is None else totals[last])
        total = totals.get(window.end)
        if window.days is not None:
            # How many there were when the range began.
            before = window.end - timedelta(days=window.days)
            previous_total = totals.get(before)
    else:
        if activity:
            by_day = _activity_by_day(
                session, _visible_activity(session, request, activity)
            )
        else:
            by_day = {
                day: count or 0
                for day, count in session.execute(
                    select(ActivityDay.date, ActivityDay.nodes_new)
                )
            }
        counts = [_sum_days(by_day, *span) for span in spans]
        total = _sum_days(by_day, window.start, window.end)
        if previous:
            previous_total = _sum_days(by_day, *previous)

    return Trend(
        **window.period(),
        step=window.step,
        data=[
            TrendPoint(
                start=bucket.start,
                end=bucket.end,
                count=(
                    count
                    if any(bucket.start <= day <= bucket.end for day in window.recorded)
                    else None
                ),
                complete=bucket.whole and window.covers(bucket.start, bucket.end),
            )
            for bucket, count in zip(buckets, counts)
        ],
        total=total,
        previous_total=previous_total,
        available_from=_first_intact_day(session, activity) if activity else None,
    )


def _in_window(window: Window) -> ColumnElement[bool]:
    return ActivityHourly.date.between(window.start, window.end)


@router.get("/breakdown/{kind}", response_model=Breakdown)
@cached("dashboard/breakdown", key_builder=_key_builder)
def get_breakdown(
    _: RequireRead,
    session: DbSession,
    request: Request,
    kind: BreakdownKind,
    stats_range: RangeParam = StatsRange.WEEK,
) -> Breakdown:
    """Get what packets or channel messages were made up of.

    Event types and channels are limited to the largest six, with the rest
    combined as "other". Channels are labelled with their index.
    """
    source = Source.EVENTS if kind is BreakdownKind.CHANNEL else Source.PACKETS
    window = load_window(session, stats_range, source)
    if window is None:
        return Breakdown()

    clauses = [_in_window(window)]
    if kind is BreakdownKind.CHANNEL:
        channels = _visible_channels(session, request)
        clauses += [
            ActivityHourly.metric == METRIC_MESSAGE,
            ActivityHourly.key.in_(channels),
        ]
    elif kind is BreakdownKind.EVENT_TYPE:
        clauses.append(ActivityHourly.metric == METRIC_PACKET_TYPE)
    else:
        clauses.append(ActivityHourly.metric == METRIC_PACKET_WIDTH)

    total = func.sum(ActivityHourly.count)
    rows = [
        (key, int(count))
        for key, count in session.execute(
            select(ActivityHourly.key, total)
            .where(*clauses)
            .group_by(ActivityHourly.key)
            .order_by(total.desc(), ActivityHourly.key)
        )
    ]
    if kind is BreakdownKind.PATH_WIDTH:
        widths = dict(rows)
        rows = [(f"{width}b", widths.get(str(width), 0)) for width in (1, 2, 3)]
    elif len(rows) > _TOP_BUCKETS:
        rest = sum(count for _key, count in rows[_TOP_BUCKETS:])
        rows = [*rows[:_TOP_BUCKETS], ("other", rest)]
    return Breakdown(
        **window.period(),
        data=[BreakdownBucket(label=key, count=count) for key, count in rows],
    )


def _parse_zone(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name)
    # Unknown names raise a KeyError; some others name a directory or are malformed.
    except (KeyError, ValueError, OSError) as e:
        raise HTTPException(status_code=422, detail="Unknown time zone") from e


@router.get("/busiest-hours", response_model=BusiestHours)
@cached("dashboard/busiest-hours", key_builder=_key_builder)
def get_busiest_hours(
    _: RequireRead,
    session: DbSession,
    request: Request,
    metric: ActivityMetric = ActivityMetric.PACKETS,
    stats_range: RangeParam = StatsRange.WEEK,
    tz: Annotated[str, Query(max_length=64, description="IANA time zone")] = "UTC",
) -> BusiestHours:
    """Get average activity for each hour of the week."""
    zone = _parse_zone(tz)
    window = load_window(session, stats_range, _source(metric))
    if window is None:
        return BusiestHours()

    clauses = [_in_window(window), *_visible_activity(session, request, metric)]
    rows = session.execute(
        select(ActivityHourly.date, ActivityHourly.hour, func.sum(ActivityHourly.count))
        .where(*clauses)
        .group_by(ActivityHourly.date, ActivityHourly.hour)
    )
    counts = {(day, hour): int(count) for day, hour, count in rows}

    # How often each hour of the week came round varies with the range and with
    # daylight saving, so count the hours as well as what happened in them.
    sums: Counter[tuple[int, int]] = Counter()
    times: Counter[tuple[int, int]] = Counter()
    for day in window.recorded:
        if not window.start <= day <= window.end:
            continue
        midnight = datetime(day.year, day.month, day.day, tzinfo=timezone.utc)
        for hour in range(24):
            local = (midnight + timedelta(hours=hour)).astimezone(zone)
            slot = (local.weekday(), local.hour)
            times[slot] += 1
            sums[slot] += counts.get((day, hour), 0)
    return BusiestHours(
        **window.period(),
        averages=[
            [
                (
                    round(sums[slot] / times[slot], 1)
                    if times[slot := (day, hour)]
                    else None
                )
                for hour in range(24)
            ]
            for day in range(7)
        ],
    )


@router.get("/top-nodes", response_model=TopNodes)
@cached("dashboard/top-nodes", key_builder=_key_builder)
def get_top_nodes(
    _: RequireRead,
    session: DbSession,
    request: Request,
    kind: TopNodesKind = TopNodesKind.ADVERTS,
    stats_range: RangeParam = StatsRange.WEEK,
) -> TopNodes:
    """Get the nodes that sent the most adverts, or heard the most events."""
    window = load_window(session, stats_range, Source.NODES)
    if window is None:
        return TopNodes()

    counted = (
        NodeActivityDaily.advert_count
        if kind is TopNodesKind.ADVERTS
        else NodeActivityDaily.heard_count
    )
    total = func.sum(counted)
    rows = session.execute(
        select(NodeActivityDaily.public_key, total)
        .where(NodeActivityDaily.date.between(window.start, window.end), counted > 0)
        .group_by(NodeActivityDaily.public_key)
        .order_by(total.desc(), NodeActivityDaily.public_key)
        .limit(_TOP_NODES)
    ).all()
    keys = [key for key, _count in rows]
    names: dict[str, Any] = {
        row.public_key: row
        for row in session.execute(
            select(Node.public_key, Node.name, NodeTag.value.label("tag_name"))
            .outerjoin(NodeTag, (NodeTag.node_id == Node.id) & (NodeTag.key == "name"))
            .where(Node.public_key.in_(keys))
        )
    }
    return TopNodes(
        **window.period(),
        data=[
            TopNode(
                public_key=key,
                count=int(count),
                name=names[key].name if key in names else None,
                tag_name=names[key].tag_name if key in names else None,
                exists=key in names,
            )
            for key, count in rows
        ],
    )


def _record(
    session: Session, source: Source, by_day: dict[date, int], total: Optional[int]
) -> Optional[ActivityRecord]:
    window = load_window(session, StatsRange.ALL, source)
    if window is None:
        return None
    # The first of equally busy days.
    busiest = max(sorted(by_day), key=lambda day: by_day[day], default=None)
    return ActivityRecord(
        total=sum(by_day.values()) if total is None else total,
        busiest=(
            None if busiest is None else RecordDay(date=busiest, count=by_day[busiest])
        ),
        since=window.start,
    )


@router.get("/records", response_model=DashboardRecords)
@cached("dashboard/records", key_builder=_key_builder)
def get_records(
    _: RequireRead, session: DbSession, request: Request
) -> DashboardRecords:
    """Get all-time totals and the busiest day of each metric."""
    records = {
        metric.value: _record(
            session,
            _source(metric),
            _activity_by_day(session, _visible_activity(session, request, metric)),
            None,
        )
        for metric in ActivityMetric
    }
    nodes_by_day = dict(
        session.execute(
            select(NodeActivityDaily.date, func.count()).group_by(
                NodeActivityDaily.date
            )
        )
        .tuples()
        .all()
    )
    nodes_total = session.scalar(
        select(func.count(NodeActivityDaily.public_key.distinct()))
    )
    return DashboardRecords(
        **records,
        active_nodes=_record(session, Source.NODES, nodes_by_day, nodes_total),
    )
