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

A path identifies each repeater by the first 1-3 bytes of its public key, so one hash can match several nodes. Repeaters and rooms are preferred, then nodes of unknown type. Chat and companion nodes are never matched, because they do not relay.

| Status | Meaning |
| --- | --- |
| Exact | Only one known node matches |
| Inferred | Several match, but only one pair is within `PATH_LINK_MAX_KM` |
| Ambiguous | Several match and cannot be told apart, or the only match is implausibly far away |
| Unknown | No known node matches. Hidden on the Repeaters page unless "Show unknown" is on in the filters |

"Exact" means exact among **known** nodes: a repeater the hub has never heard of could share the hash.

A node without a location can never be ruled out by distance, so setting `lat`/`lon` tags on repeaters improves results. Using 2- or 3-byte path hashes on the mesh helps most.

## Signal strength

Packets only carry the signal strength of the last hop into an observer. Links between two repeaters are therefore shown as "not measured".

## Limits

- Figures reflect what observers can hear. A busy repeater far from any observer will look quiet.
- Hour-of-day activity comes from raw packets, so it covers at most `RAW_PACKET_RETENTION_DAYS`.
- Figures are summarised shortly after the collector starts, then every `PATH_STATS_INTERVAL_SECONDS`. Responses are cached for `REDIS_CACHE_TTL` seconds.
- When a link is seen both in paths and directly by an observer, the larger count is used, because they can be the same packets.

## API

| Endpoint | Parameters |
| --- | --- |
| `GET /api/v1/topology/repeaters` | `days` (1-90, default 7), `limit`, `offset`, `include_unknown` (default false) |
| `GET /api/v1/topology/nodes/{public_key}` | `days` |
| `GET /api/v1/topology/links` | `days`, `min_packets` (default 3) |
| `GET /api/v1/packet-groups` | `path_node`: 2, 4 or 6 hex characters |

`path_node` never matches packets on channels the viewer cannot see, because their paths are hidden.

For settings, see [configuration.md](configuration.md).
