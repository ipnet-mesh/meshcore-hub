"""Tests for the long-range dashboard statistics."""

from datetime import date, datetime, timedelta, timezone

import pytest

from meshcore_hub.api.stats_range import StatsRange, Window
from meshcore_hub.common.models import (
    ActivityDay,
    ActivityHourly,
    Advertisement,
    Channel,
    Node,
    NodeActivityDaily,
    NodeTag,
    Route,
    RouteResultHistory,
)

_END = date(2026, 7, 11)  # A Saturday
_NOW = datetime(2026, 7, 12, tzinfo=timezone.utc)
_A, _B, _C = ("a" * 64, "b" * 64, "c" * 64)
_URL = "/api/v1/dashboard"


def _day(age: int) -> date:
    return _END - timedelta(days=age)


@pytest.fixture
def record(api_db_session):
    """Record *days* days up to _END, then add the given rows."""

    def _record(days, *rows, packets=True, skip=()):
        api_db_session.add_all(
            ActivityDay(
                date=_day(age),
                events_recorded_at=_NOW,
                packets_recorded_at=_NOW if packets else None,
                nodes_total=1000 - age,
                nodes_new=1,
            )
            for age in range(days)
            if age not in skip
        )
        api_db_session.add_all(rows)
        api_db_session.commit()

    return _record


def _hourly(age, count, metric="advert", key="", hour=10):
    return ActivityHourly(
        date=_day(age), hour=hour, metric=metric, key=key, count=count
    )


def _active(age, key=_A, adverts=1, heard=0):
    return NodeActivityDaily(
        date=_day(age), public_key=key, advert_count=adverts, heard_count=heard
    )


def _get(client, path, roles=None, **params):
    response = client.get(
        f"{_URL}/{path}",
        params=params,
        headers={"X-User-Roles": roles} if roles else None,
    )
    assert response.status_code == 200, response.text
    return response.json()


class TestWindow:
    """Dividing a range into chart points."""

    def _window(self, days, limit=None):
        recorded = frozenset(_day(age) for age in range(days))
        return Window(min(recorded), _END, recorded, limit)

    @pytest.mark.parametrize(
        "days,step,points",
        [
            (1, "day", 1),
            (90, "day", 90),
            (91, "week", 13),
            (364, "week", 52),
            (730, "week", 105),
            (731, "month", 25),
        ],
    )
    def test_step(self, days, step, points):
        window = self._window(days)
        buckets = window.buckets()
        assert (window.step, len(buckets)) == (step, points)
        # Every day is in exactly one point.
        assert buckets[0].start == window.start
        assert buckets[-1].end == window.end
        for before, after in zip(buckets, buckets[1:]):
            assert after.start - before.end == timedelta(days=1)

    def test_year_has_only_whole_weeks(self):
        assert all(bucket.whole for bucket in self._window(364).buckets())

    def test_cut_short_points_are_marked(self):
        weeks = self._window(100).buckets()
        assert [b.whole for b in weeks] == [False] + [True] * 14
        months = self._window(800).buckets()
        assert [b.whole for b in months] == [False] + [True] * (len(months) - 2) + [
            False
        ]


class TestTrends:
    """GET /dashboard/trends/{metric}."""

    @pytest.mark.parametrize(
        "metric",
        ["packets", "messages", "adverts", "nodes", "active-nodes", "new-nodes"],
    )
    def test_nothing_recorded(self, client_no_auth, metric):
        data = _get(client_no_auth, f"trends/{metric}")
        assert data["data"] == []
        assert data["total"] is None
        assert data["start"] is None

    def test_week(self, client_no_auth, record):
        record(20, _hourly(0, 3), _hourly(0, 4, hour=11), _hourly(6, 5), _hourly(7, 9))
        data = _get(client_no_auth, "trends/adverts")
        assert [p["count"] for p in data["data"]] == [5, 0, 0, 0, 0, 0, 7]
        assert data["data"][0]["start"] == "2026-07-05"
        assert data["total"] == 12
        assert data["previous_total"] == 9
        assert data["recorded_since"] == _day(19).isoformat()
        assert data["shortened"] is False

    @pytest.mark.parametrize(
        "stats_range,points,shortened",
        [("7d", 7, False), ("30d", 30, False), ("90d", 40, True), ("all", 40, False)],
    )
    def test_ranges(self, client_no_auth, record, stats_range, points, shortened):
        record(40)
        data = _get(client_no_auth, "trends/adverts", range=stats_range)
        assert len(data["data"]) == points
        assert data["shortened"] is shortened

    def test_previous_period_must_be_recorded_in_full(self, client_no_auth, record):
        record(20, _hourly(8, 9), skip=(10,))
        assert _get(client_no_auth, "trends/adverts")["previous_total"] is None

    def test_no_comparison_for_all_time(self, client_no_auth, record):
        record(20)
        data = _get(client_no_auth, "trends/adverts", range="all")
        assert data["previous_total"] is None

    def test_unrecorded_day_is_null(self, client_no_auth, record):
        record(7, skip=(3,))
        data = _get(client_no_auth, "trends/adverts")["data"]
        assert [p["count"] for p in data] == [0, 0, 0, None, 0, 0, 0]
        assert [p["complete"] for p in data].index(False) == 3

    def test_packets_have_their_own_history(self, client_no_auth, record):
        record(7, packets=False)
        assert _get(client_no_auth, "trends/packets")["data"] == []
        assert len(_get(client_no_auth, "trends/adverts")["data"]) == 7

    def test_packet_widths_are_not_counted_twice(self, client_no_auth, record):
        record(
            1,
            _hourly(0, 3, "packet_type", "trace"),
            _hourly(0, 4, "packet_type", "unknown"),
            _hourly(0, 5, "packet_width", "1"),
        )
        assert _get(client_no_auth, "trends/packets")["total"] == 7

    def test_nodes(self, client_no_auth, record):
        record(10)
        data = _get(client_no_auth, "trends/nodes")
        assert data["data"][0]["count"] == 994
        assert data["total"] == 1000
        assert data["previous_total"] == 993
        assert _get(client_no_auth, "trends/new-nodes")["total"] == 7

    def test_active_nodes_are_distinct(self, client_no_auth, record):
        record(
            100,
            _active(99, _C),
            *(_active(age, key) for age in range(10) for key in (_A, _B)),
            _active(0, _C),
        )
        week = _get(client_no_auth, "trends/active-nodes")
        assert [p["count"] for p in week["data"]] == [2, 2, 2, 2, 2, 2, 3]
        assert week["total"] == 3
        assert week["previous_total"] == 2
        everything = _get(client_no_auth, "trends/active-nodes", range="all")
        assert everything["step"] == "week"
        assert [p["count"] for p in everything["data"]][-2:] == [2, 3]
        assert everything["total"] == 3

    def test_active_nodes_start_after_their_own_retention(self, client_no_auth, record):
        record(7, _active(2), _active(0))
        data = _get(client_no_auth, "trends/active-nodes")
        assert [p["count"] for p in data["data"]] == [1, 0, 1]
        assert data["shortened"] is True

    def test_available_from_follows_oldest_event(
        self, client_no_auth, record, api_db_session
    ):
        """The oldest day held may already be partly purged."""
        record(7)
        assert _get(client_no_auth, "trends/adverts")["available_from"] is None
        api_db_session.add(
            Advertisement(public_key=_A, received_at=_NOW - timedelta(days=3))
        )
        api_db_session.commit()
        data = _get(client_no_auth, "trends/adverts", range="30d")
        assert data["available_from"] == "2026-07-10"
        assert _get(client_no_auth, "trends/nodes")["available_from"] is None

    def test_rejects_unknown_values(self, client_no_auth):
        for path in ("trends/bogus", "trends/adverts?range=2d", "breakdown/bogus"):
            assert client_no_auth.get(f"{_URL}/{path}").status_code == 422


class TestBreakdown:
    """GET /dashboard/breakdown/{kind}."""

    def test_event_types_beyond_six_are_combined(self, client_no_auth, record):
        record(1, *(_hourly(0, 10 - n, "packet_type", f"type{n}") for n in range(8)))
        data = _get(client_no_auth, "breakdown/event-type")["data"]
        assert [b["label"] for b in data] == [f"type{n}" for n in range(6)] + ["other"]
        assert data[-1]["count"] == 4 + 3

    def test_path_widths(self, client_no_auth, record):
        record(1, _hourly(0, 5, "packet_width", "2"))
        assert _get(client_no_auth, "breakdown/path-width")["data"] == [
            {"label": "1b", "count": 0},
            {"label": "2b", "count": 5},
            {"label": "3b", "count": 0},
        ]

    def test_only_covers_range(self, client_no_auth, record):
        record(10, _hourly(0, 1, "message", "17"), _hourly(8, 1, "message", "17"))
        data = _get(client_no_auth, "breakdown/channel")["data"]
        assert data == [{"label": "17", "count": 1}]


class TestChannelVisibility:
    """Message figures must not reveal channels the viewer cannot see."""

    @pytest.fixture(autouse=True)
    def _messages(self, record, api_db_session):
        rows = [
            _hourly(0, 1, "message", "direct"),
            _hourly(0, 10, "message", "17"),
            # No longer configured, so nobody can tell who may see it.
            _hourly(0, 100_000, "message", "250"),
        ]
        for n, visibility in enumerate(("member", "operator", "admin")):
            channel = Channel(
                name=visibility,
                key_hex=f"{n:02X}" * 16,
                channel_hash=f"{n + 1:02X}",
                visibility=visibility,
                enabled=True,
            )
            api_db_session.add(channel)
            rows.append(_hourly(0, 100 * 10**n, "message", str(n + 1)))
        record(1, *rows)

    @pytest.mark.parametrize(
        "role,total",
        [(None, 11), ("member", 111), ("operator", 1111), ("admin", 11111)],
    )
    def test_every_figure(self, client_no_auth, role, total):
        # Most privileged first, so that a shared cache entry would be noticed.
        _get(client_no_auth, "records", roles="admin")
        _get(client_no_auth, "trends/messages", roles="admin")
        _get(client_no_auth, "breakdown/channel", roles="admin")
        _get(client_no_auth, "busiest-hours", roles="admin", metric="messages")

        trend = _get(client_no_auth, "trends/messages", roles=role)
        assert trend["total"] == trend["data"][0]["count"] == total
        records = _get(client_no_auth, "records", roles=role)["messages"]
        assert records["total"] == records["busiest"]["count"] == total
        hours = _get(client_no_auth, "busiest-hours", roles=role, metric="messages")
        assert hours["averages"][5][10] == total
        channels = _get(client_no_auth, "breakdown/channel", roles=role)["data"]
        assert sum(c["count"] for c in channels) == total - 1


class TestBusiestHours:
    """GET /dashboard/busiest-hours."""

    def _slots(self, data):
        return {
            (day, hour): value
            for day, hours in enumerate(data["averages"])
            for hour, value in enumerate(hours)
            if value
        }

    def test_averages_over_weeks(self, client_no_auth, record):
        record(14, _hourly(0, 10), _hourly(7, 5))
        data = _get(client_no_auth, "busiest-hours", metric="adverts", range="all")
        assert self._slots(data) == {(5, 10): 7.5}

    def test_time_zone_can_change_the_day(self, client_no_auth, record):
        record(7, _hourly(1, 4, hour=23))
        args = {"metric": "adverts"}
        utc = _get(client_no_auth, "busiest-hours", **args)
        assert self._slots(utc) == {(4, 23): 4}
        summer = _get(client_no_auth, "busiest-hours", tz="Europe/London", **args)
        assert self._slots(summer) == {(5, 0): 4}

    def test_daylight_saving(self, client_no_auth, api_db_session):
        """10:00 UTC is 10:00 in London in winter, and 11:00 in summer."""
        for day in (date(2026, 1, 7), date(2026, 7, 8)):
            api_db_session.add(ActivityDay(date=day, events_recorded_at=_NOW))
            api_db_session.add(
                ActivityHourly(date=day, hour=10, metric="advert", key="", count=6)
            )
        api_db_session.commit()
        data = _get(
            client_no_auth,
            "busiest-hours",
            metric="adverts",
            range="all",
            tz="Europe/London",
        )
        assert self._slots(data) == {(2, 10): 3, (2, 11): 3}

    def test_hours_not_covered_are_null(self, client_no_auth, record):
        record(1)
        averages = _get(client_no_auth, "busiest-hours")["averages"]
        assert averages[5] == [0] * 24
        assert averages[0] == [None] * 24

    @pytest.mark.parametrize("tz", ["Nowhere/Town", "../etc/passwd", "America", ""])
    def test_rejects_unknown_zones(self, client_no_auth, tz):
        response = client_no_auth.get(f"{_URL}/busiest-hours", params={"tz": tz})
        assert response.status_code == 422


def test_top_nodes(client_no_auth, record, api_db_session):
    node = Node(public_key=_A, name="Alpha")
    node.tags = [NodeTag(key="name", value="Alpha tag"), NodeTag(key="x", value="y")]
    api_db_session.add(node)
    record(
        10,
        _active(0, _A, adverts=2),
        _active(1, _A, adverts=2),
        _active(0, _B, adverts=3, heard=7),
        _active(9, _C, adverts=50),
    )
    data = _get(client_no_auth, "top-nodes")["data"]
    assert [(n["public_key"], n["count"], n["exists"]) for n in data] == [
        (_A, 4, True),
        (_B, 3, False),
    ]
    assert (data[0]["name"], data[0]["tag_name"]) == ("Alpha", "Alpha tag")
    heard = _get(client_no_auth, "top-nodes", kind="heard")["data"]
    assert [(n["public_key"], n["count"]) for n in heard] == [(_B, 7)]


def test_records(client_no_auth, record):
    assert set(_get(client_no_auth, "records").values()) == {None}
    client_no_auth.app.state.redis_cache.delete("dashboard")
    record(
        500,
        _hourly(400, 9),
        _hourly(3, 9),
        _hourly(0, 2),
        _active(1, _A),
        _active(1, _B),
        _active(0, _A),
        packets=False,
    )
    data = _get(client_no_auth, "records")
    assert data["packets"] is None
    assert data["adverts"] == {
        "total": 20,
        "busiest": {"date": _day(400).isoformat(), "count": 9},
        "since": _day(499).isoformat(),
    }
    assert data["active_nodes"]["total"] == 2
    assert data["active_nodes"]["busiest"]["count"] == 2


class TestRoutesRange:
    """GET /dashboard/routes-overview with a range."""

    def _seed(self, session, ages):
        route = Route(from_label="A", to_label="B", visibility="community")
        hidden = Route(from_label="C", to_label="D", visibility="admin")
        session.add_all([route, hidden])
        session.flush()
        today = datetime.now(timezone.utc).date()
        for age, quality in ages.items():
            session.add(
                RouteResultHistory(
                    route_id=route.id,
                    date=today - timedelta(days=age),
                    quality=quality,
                    state="healthy",
                    matched_count=2,
                    evaluated_at=_NOW,
                )
            )
        session.commit()

    def _history(self, client, stats_range):
        data = _get(client, "routes-overview", range=stats_range)
        (route,) = data["routes"]
        return data["days"], route["history"]

    def test_week_is_not_limited_by_packet_retention(
        self, client_no_auth, api_db_session
    ):
        self._seed(
            api_db_session, {7: "clear", 5: "failing", 1: "marginal", 8: "clear"}
        )
        days, history = self._history(client_no_auth, "7d")
        assert days == 7
        assert [p["quality"] for p in history] == [
            "clear", None, "failing", None, None, None, "marginal", None
        ]  # fmt: skip

    def test_long_range_is_averaged(self, client_no_auth, api_db_session):
        ages = dict.fromkeys(range(1, 91), "clear")
        ages |= {1: "no_coverage", 2: "no_coverage", 3: "marginal"}
        ages |= {4: "failing", 5: "failing", 6: "clear"}
        ages |= {7: "no_coverage", 8: "no_coverage", 9: "no_coverage"}
        self._seed(api_db_session, ages)
        days, history = self._history(client_no_auth, "90d")
        assert days == 90
        assert len(history) == 31
        # Days without coverage say nothing about the route, unless all are.
        assert [p["quality"] for p in history[-5:]] == [
            "clear", "no_coverage", "failing", "marginal", None
        ]  # fmt: skip
        assert history[0]["matched_count"] == 6

    def test_starts_with_the_history(self, client_no_auth, api_db_session):
        self._seed(api_db_session, {31: "clear", 1: "failing"})
        days, history = self._history(client_no_auth, "all")
        assert days == 31
        assert history[0]["quality"] == "clear"
        assert history[0]["date"] == history[0]["end"]
        assert history[-2]["quality"] == "failing"
        for before, after in zip(history, history[1:]):
            assert before["end"] < after["date"]

    def test_no_history(self, client_no_auth, api_db_session):
        self._seed(api_db_session, {})
        days, history = self._history(client_no_auth, "1y")
        assert days == 0
        assert len(history) == 1


def test_mutations_refresh_statistics(client_no_auth, record):
    """Making a channel visible must show its messages straight away."""
    record(1, _hourly(0, 5, "message", "17"))
    first = client_no_auth.get(f"{_URL}/trends/messages")
    again = client_no_auth.get(f"{_URL}/trends/messages")
    assert (first.headers["X-Cache"], again.headers["X-Cache"]) == ("MISS", "HIT")
    created = client_no_auth.post(
        "/api/v1/channels",
        json={
            "name": "New",
            "key_hex": "AABBCCDDEEFF00112233445566778899",
            "visibility": "community",
            "enabled": True,
        },
    )
    assert created.status_code == 201
    after = client_no_auth.get(f"{_URL}/trends/messages")
    assert after.headers["X-Cache"] == "MISS"


def test_range_days_cover_every_limited_range():
    from meshcore_hub.api.stats_range import RANGE_DAYS

    assert set(StatsRange) - set(RANGE_DAYS) == {StatsRange.ALL}
