# Long-range statistics

Messages, adverts and packets are deleted after a while (see [Data Retention](configuration.md#data-retention)). Before that happens, the collector records a small summary of each day, which is kept for good.

## What is recorded

| Table | Contents |
| --- | --- |
| `activity_hourly` | Adverts, messages per channel, and packets per event type and path hash width, for each hour |
| `activity_day` | Which days have been recorded, with the number of nodes and new nodes |
| `node_activity_daily` | Flood adverts sent and events heard by each node, per day |

Days and hours are in UTC.

- **Adverts** are flood adverts only, as elsewhere on the dashboard.
- **Packets** are receptions: a packet heard by three observers counts three times.
- **Active nodes** sent a flood advert or reported an event as an observer. Over a longer period, each node counts once.
- **New nodes** were seen for the first time. A node that returns after being removed for inactivity is not new.

## When

A day is recorded once, a few minutes after it ends at midnight UTC, and never changes afterwards. The collector checks about 15 seconds after it starts and then every 10 minutes, so days missed while it was stopped are caught up if their data is still held.

## On the dashboard

The buttons at the top of the dashboard choose the period for every card except Records and the two lists of recent events. The choice is part of the page address, so a view can be shared.

- Periods end with the last recorded day, so today is not included.
- Up to 90 days are drawn by day, up to two years by week, and anything longer by month. The first and last month may be incomplete; the chart says so when pointed at.
- If recording began after the chosen period did, the card shows the date it starts from instead. Gaps in a line are days that were not recorded.
- The percentage beside a figure compares it with the period before. It appears only when that whole period was recorded. For the number of nodes, it compares with the start of the period.
- Clicking a point on the packets, messages or adverts chart opens the matching list, as long as those events have not been deleted yet. Charts use UTC days but the lists use the site's time zone (`TZ`), so the two can differ slightly around midnight.
- **Busiest Hours** is in the site's time zone and shows the average for each hour of the week.
- Messages are counted only for channels the viewer may see. Messages on a channel that has since been removed are not shown to anyone.

## Limits

- History starts with the days still held when the feature is first installed: about 30 days of messages and adverts, and one day of packets with the default settings. Anything deleted before that cannot be recovered.
- Only complete days are recorded. The day your data starts on, and any day retention has already reached, are left out rather than undercounted.
- Packets need packet capture and a `RAW_PACKET_RETENTION_DAYS` of at least 2. With 1, packets are deleted before their day can be recorded.
- Node totals for days before the feature was installed count only nodes that still exist.

## Privacy and storage

`node_activity_daily` keeps public keys, without names, even after the node itself has been removed. Set `NODE_ACTIVITY_RETENTION_DAYS` to limit how long. It is also the largest of the three tables, with one row per active node per day.

To delete all statistics:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile core exec collector meshcore-hub collector truncate --stats
```

Days still held are recorded again within 10 minutes. `truncate --all` includes the statistics.

## API

`range` is `7d` (default), `30d`, `90d`, `1y` (52 weeks) or `all`.

| Endpoint | Parameters |
| --- | --- |
| `GET /api/v1/dashboard/trends/{metric}` | `metric`: `packets`, `messages`, `adverts`, `nodes`, `active-nodes` or `new-nodes`; `range` |
| `GET /api/v1/dashboard/breakdown/{kind}` | `kind`: `event-type`, `path-width` or `channel`; `range` |
| `GET /api/v1/dashboard/busiest-hours` | `metric`: `packets` (default), `messages` or `adverts`; `range`; `tz` (IANA name, default `UTC`) |
| `GET /api/v1/dashboard/top-nodes` | `kind`: `adverts` (default) or `heard`; `range` |
| `GET /api/v1/dashboard/records` | |
| `GET /api/v1/dashboard/routes-overview` | `range`, which replaces `days` and is not limited by raw packet retention |

Responses are cached for `REDIS_CACHE_TTL` seconds.
