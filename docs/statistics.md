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
