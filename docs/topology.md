# Repeater Insights and Map Links

The hub records the path of every packet its observers hear. From those paths it works out which repeaters carry the mesh and which nodes link directly to each other.

- **Repeaters** (`/repeaters`): repeaters ranked by packets relayed.
- **Node pages**: relay activity, busiest hours and direct neighbours.
- **Map**: turn on "Show Links" in the filters.
- **Packets**: "Passed Through" filters to packets relayed by a path hash.

> **Prerequisite:** raw packet capture (`FEATURE_PACKETS=true`, the default).

## Which packets count

Only **flood** packets are used, because only their path lists the repeaters they have already crossed. Direct packets list the hops still to come, TRACE packets carry signal readings in the path, and PATH packets can carry a route from their payload.

A packet counts once per repeater or link per day, however many observers hear it. One packet can cross several repeaters, so shares add up to more than 100%.

## Match confidence

A path identifies each repeater by the first 1-3 bytes of its public key, so one hash can match several nodes. On a large mesh every 1-byte hash is shared. Repeaters and rooms are preferred, then nodes of unknown type. Chat and companion nodes are never matched, because they do not relay.

| Status | Meaning |
| --- | --- |
| Exact | Only one known node matches |
| Inferred | Several match, but the rest of the path clearly points to one (see below). On map links and neighbours: only one pair is within `PATH_LINK_MAX_KM` |
| Ambiguous | Several match and cannot be told apart, or the only match is implausibly far away |
| Unknown | No known node matches |

The Repeaters page lists only exact and inferred matches. Turn on "Show ambiguous" or "Show unknown" in its filters to list the other hashes.

Use the Observer filter to count only packets that chosen observers heard through each repeater. Picking an observer region (IATA code) limits the observer list to that region; pick observers as well to narrow it further. The code belongs to the observer, not the repeater, so a repeater heard in two regions appears under both. A packet heard by several of them still counts once. The selection is shared with Adverts and Messages and remembered in the browser. Node pages and the Packets links are not filtered, so they can show more.

"Exact" means exact among **known** nodes: a repeater the hub has never heard of could share the hash.

Links to a node without a location can never be ruled out by distance, and such a node is never inferred from a path, so setting `lat`/`lon` tags on repeaters improves results. Using 2- or 3-byte path hashes on the mesh helps most.

### How repeaters are inferred

Radio links are usually short, so the collector works back from the observer, whose location is known, and finds the chain of repeaters with the shortest hops. A repeater is credited only when it clearly beats every alternative and its hops are within `PATH_LINK_MAX_KM`. Candidates need a location and must have been heard in the 7 days before the packet's day.

In a test on real multi-byte paths cut down to one byte (three 6-hour periods on a mesh of about 2,660 repeaters), 92-93% of inferred matches were correct and about a third of hops could be matched. Expect these limits:

- Counts are minimums. The page states how many packets had a hop that could not be matched.
- Errors are not spread evenly. In the test, about one repeater in eight was wrong more often than right.
- Unusually long links can be credited to a nearer repeater.
- Traffic from a repeater that has no location, or that the hub has never heard, may be credited to another.
- Matches are made while raw packets exist. Nodes discovered later do not change finished days.

## Signal strength

Packets only carry the signal strength of the last hop into an observer. Links between two repeaters are therefore shown as "not measured".

## Limits

- Figures reflect what observers can hear. A busy repeater far from any observer will look quiet.
- Hour-of-day activity comes from raw packets, so it covers at most `RAW_PACKET_RETENTION_DAYS`.
- Figures are summarised shortly after the collector starts, then every `PATH_STATS_INTERVAL_SECONDS`. Packets from the last two minutes wait for the next update, and each day is recounted in full once it ends (UTC). Responses are cached for `REDIS_CACHE_TTL` seconds.
- When a link is seen both in paths and directly by an observer, the larger count is used, because they can be the same packets.

## API

| Endpoint | Parameters |
| --- | --- |
| `GET /api/v1/topology/repeaters` | `days` (1-90, default 7), `limit`, `offset`, `observed_by` (observer public key, repeatable), `include_ambiguous` and `include_unknown` (default false), `search` (name, or start of a key or hash), `sort` (`packets`, `name`, `last_seen`), `order` |
| `GET /api/v1/topology/nodes/{public_key}` | `days` |
| `GET /api/v1/topology/links` | `days`, `min_packets` (default 3) |
| `GET /api/v1/packet-groups` | `path_node`: 2, 4 or 6 hex characters; `source`: 8 to 64 hex characters of the sender's key; `observed_by`: observer public key, repeatable; `route_type`: comma-separated |

Each repeater has a `rank` by packets, which search and sorting do not change.

`path_node` and `source` never match packets on channels the viewer cannot see, because their paths and senders are hidden.

For settings, see [configuration.md](configuration.md).
