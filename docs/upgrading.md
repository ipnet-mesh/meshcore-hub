# Upgrading MeshCore Hub

This guide covers upgrading from a previous MeshCore Hub release to the current version. Check the relevant version section below before upgrading.

## v0.25.0

### Long-range statistics

On by default and non-breaking. The collector now records a permanent summary of each day's activity, so that it outlives the messages, adverts and packets themselves. The dashboard can show the last 7, 30 or 90 days, a year, or all time. See [statistics.md](statistics.md).

- A migration adds three empty tables, `activity_hourly`, `activity_day` and `node_activity_daily`. The collector fills them with the complete days still held, starting about 15 seconds after it starts.
- History cannot go back further than the data held at the time: about 30 days of messages and adverts, and one day of packets by default. Upgrade early if you want it to build up.
- Node public keys are kept in the statistics after inactive nodes are removed. The new `NODE_ACTIVITY_RETENTION_DAYS` limits this; the default of `0` keeps them for good.
- `RAW_PACKET_RETENTION_DAYS=1` is too short for packets to be recorded.
- **New on the dashboard:** active and new nodes, busiest hours, messages by channel, most active nodes, and all-time records. Figures show the change from the period before, and clicking a chart lists what is behind it.
- **Changed figures:** dashboard charts and totals now cover complete days only, so they no longer include today. They are empty until the collector has recorded its first day.
- **Loading:** each card loads by itself, so one slow or failed request no longer blocks the page.
- **Route history:** the oldest day within raw packet retention was recounted while its packets were being deleted, so its permanent record could be too low. Days already affected stay as they are.

### Going back to v0.24.0

Back up the database before upgrading. v0.24.0 does not recognise the new database revision, so its `migrate` service fails and the other services do not start. To go back, stop the collector, API and web services, then downgrade **using the v0.25.0 image** before switching `IMAGE_VERSION`:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile core run --rm migrate db downgrade --revision a2d0aea36474
```

This deletes the long-range statistics, and days no longer held cannot be recorded again. Nodes, messages, adverts and packets are kept.

## v0.24.0

Site-wide search, more filters, and links between related pages. There are no migrations or settings to change.

- **Sender names:** direct messages now show the sender's node name. Key prefixes were compared with the wrong letter case, so names were rarely found.
- **Packet source:** advert packets now record their sender. Packets captured before the upgrade stay blank until they age out.
- **Lists:** filtering keeps your sorting and page size, rows can be opened by keyboard or in a new tab, and lists no longer go blank while loading.
- **Links:** packets, messages, adverts, nodes, channels, routes, members and the dashboard now link to everything related to them. Path hops and observer counts open a list of the nodes behind them.
- **Route pages:** each monitored route has its own page at `/routes/<id>`.
- **Shareable views:** map settings and the observer filter are now part of the page address. Opening a shared link doesn't change your own saved observers.
- **Search the whole site:** a search button in the top bar, also opened with Ctrl+K or `/`, finds nodes, channels, members and packets.
- **More filters:** Messages, Adverts and Packets can be filtered by date, and Messages by text. Packets can be filtered by sender and route type, and shows the last 7 days unless you choose otherwise. Repeaters can be searched and sorted, and Channels, Members and Routes can be searched as you type.
- **Active filters:** every filter in use is shown above the list with a button to remove it, and readers can choose 20, 50 or 100 rows per page.
- **Faster Packets page:** the list loads several times faster on busy sites. Counts are now worked out only for the packets on the page.
- **Restricted channels:** filtering `GET /api/v1/packets` by `public_key` or `pubkey_prefix` no longer returns packets on channels the viewer can't see, which revealed who sent them.
- **Short node addresses:** `/n/<prefix>` ignores letter case, and lists the matching nodes when there are several.

## v0.23.0

Fixes for the repeater statistics added in v0.22.0, and a smaller main menu. There are no migrations or settings to change.

- **Missing days:** a day could fail to save with a foreign key error if the collector's node cleanup removed an inactive node at the same time, leaving the Repeaters page empty.
- **Slow passes:** each pass recounted the whole of today, which took several minutes on a busy mesh. It now adds only new packets, and recounts each day once after it ends. Today's figures are therefore about two minutes behind, and a repeater that is added or moved is matched from then on, with the rest of that day corrected overnight.
- **Grouped menu:** Nodes, Repeaters and Routes are now under Network; Adverts, Messages, Channels and Packets under Activity; Members and custom pages under Community. Page addresses are unchanged. On desktop, the logo replaces the Home link.

The first pass after upgrading from v0.21.0 or earlier still counts every raw packet held, so it can take several minutes per day.

## v0.22.0

### Repeater insights and map links

On by default and non-breaking. A new **Repeaters** page ranks repeaters by traffic, node pages show relay activity, the map can draw links, and Packets can be filtered by a repeater it passed through. See [topology.md](topology.md).

- Migrations add `nodes.iata` and five empty tables, `path_hop_daily`, `path_node_daily`, `path_hash_observer_daily`, `path_link_daily` and `observer_link_daily`. The collector fills them from captured packets, starting about 15 seconds after it starts and then every 10 minutes. History starts from the raw packets still held (`RAW_PACKET_RETENTION_DAYS`, 2 days by default) and builds from there.
- Repeaters that share a path hash are told apart by the rest of the path. These matches are marked "Inferred" and some will be wrong.
- If you ran a build from before the observer filter was added, the existing ranking history is kept, but filtered rankings start from the raw packets still held.
- Set `FEATURE_TOPOLOGY=false` to hide the UI and `PATH_STATS_INTERVAL_SECONDS=0` to stop the collector work.
- Other new variables: `PATH_STATS_RETENTION_DAYS` (90) and `PATH_LINK_MAX_KM` (150).
- The statistics use extra disk space, depending on traffic and how many observers hear each packet: about 10 MB a day at 110,000 packet receptions a day, and 50 MB at 220,000 (roughly 1 GB and 4 GB at the default retention). Lower `PATH_STATS_RETENTION_DAYS` to use less.

### Observer filters use observer names

Adverts, Messages and Repeaters now list every observer by name instead of grouping them by `area` tag, in one dropdown. With none selected, everything is shown; select one or more to narrow the list. `area` tags are no longer used and can be removed. A choice saved by an older version is not carried over. Nodes also has an "Observers only" filter.

Observers can also be picked by the IATA code in their upload topic (`PACKETCAPTURE_IATA`). A code covers every observer using it and limits the observer list to them; pick observers as well to narrow it further. The code is where packets were heard, not where a repeater is, so one repeater can appear under several codes. Codes appear once observers using at least two different ones have reported since the upgrade. The placeholder `LOC` is ignored.

### Going back to v0.21.0

Back up the database before upgrading. v0.21.0 does not recognise the new database revision, so its `migrate` service fails and the other services do not start. To go back, stop the collector, API and web services, then downgrade **using the v0.22.0 image** before switching `IMAGE_VERSION`:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile core run --rm migrate db downgrade --revision a59611449e2a
```

This deletes the repeater statistics. Nodes, messages and adverts are kept.

## v0.21.0

### Identity headers require the admin key

**⚠️ Breaking for some split-key setups:** when `API_ADMIN_KEY` is set, the API honours the `X-User-Id`, `X-User-Name` and `X-User-Roles` headers only on requests that carry the admin key. Previously the read-only key was accepted too, so anyone holding it could claim any user or role.

- **Bundled compose files:** no action needed; the web service already uses the admin key when one is set.
- **Custom deployments:** if you set the web dashboard's `API_KEY` yourself, make sure it is the admin key. With the read key, logged-in users are treated as anonymous.
- **Only `API_READ_KEY` set, or no keys:** behaviour is unchanged.

### Data retention now prunes `event_observers`

Rows recording which observers heard each event were never removed, so the table grew without limit and inactive observers kept their observer flag. They now follow `DATA_RETENTION_DAYS` like the events they belong to.

The first cleanup after upgrading may delete a large backlog. To see the size first, run `meshcore-hub collector cleanup --retention-days <days> --dry-run` inside the collector container.

### RSS/Atom feeds for public mesh data

Informational — no breaking changes, no required operator actions.

What's new:

- **Subscribable feeds** served at clean public URLs on the web tier (`/feeds/messages.xml`, `/feeds/adverts.xml`, `/feeds/nodes.xml`, `/feeds/channels/{idx}.xml`, plus `.atom` variants) and directly on the API tier (`/api/v1/feeds/...`). Feeds always reflect the logged-out view: community-visibility channels plus the built-in public channel (idx 17), spam excluded, identity headers ignored — member/operator/admin-channel content never appears in a feed. Per-channel feeds 404 unless the channel is community-visibility **and** enabled.
- **Feed auth inherits the API read gate**: public in default keyless deployments, `401` under `API_READ_KEY` (identical to any anonymous API call).
- **Responses are cached** in Redis with ETag/304 revalidation and a `public, max-age` Cache-Control, and are invalidated when messages, adverts, or channels change.

New optional environment variables (defaults shown):

```bash
# Disable feeds entirely (web alias, API endpoints, and autodiscovery links)
FEATURE_FEEDS=true
# Feed cache TTL in seconds (also the Cache-Control max-age)
REDIS_CACHE_TTL_FEEDS=300
# Canonical public site URL for absolute feed links — recommended when the
# API tier is not publicly reachable (it usually isn't); unset derives the
# origin from the forwarded request host
# WEB_PUBLIC_URL=https://hub.example.com
```

Notes:

- `NETWORK_NAME` moved between internal settings classes (web-only → shared) so the API tier can title feeds; the environment variable name and value are unchanged — no action needed.
- The SPA shell `<head>` now emits feature-gated `<link rel="alternate">` autodiscovery tags for the enabled feeds.

## v0.20.0

### Redis is now required

**⚠️ Breaking:** Redis is mandatory infrastructure for the API — the optional-cache mode introduced in v0.13 is removed. Every deployment must be able to reach a Redis server; there is no `REDIS_ENABLED` flag anymore (a leftover value in your environment is ignored and can be removed).

What changed:

- **`REDIS_ENABLED` is gone.** The API always configures its Redis cache backend from the remaining `REDIS_*` variables (`REDIS_HOST`, `REDIS_PORT`, `REDIS_DB`, `REDIS_PASSWORD`, `REDIS_KEY_PREFIX`, `REDIS_CACHE_TTL*`). Remove `REDIS_ENABLED` from your `.env` / orchestrator config.
- **A Redis outage is a hard failure.** `/health/ready` reports `"redis": "unreachable"` with overall `"status": "not_ready"` (HTTP 503 — the same contract as the database check), and cached endpoints return `503 cache backend unavailable` instead of silently degrading to direct database queries. Cache invalidation after a committed write never fails the request (backend errors log at ERROR).
- **The bundled `redis` container follows the Postgres profile pattern.** It joins the `core` compose profile only via `docker-compose.dev.yml`, so the documented dev workflow starts it automatically. Production (`docker-compose.prod.yml`) deliberately does **not** start it with `core`: point `REDIS_HOST`/`REDIS_PORT`/`REDIS_PASSWORD` at your shared/external Redis instance, or opt into the bundled container explicitly with `--profile cache` (or `--profile all`) — starting it alongside an external instance would shadow a `redis` host on the same network.
- **Bare-metal installs** need a running Redis (e.g. a local `redis-server`; the `localhost` defaults point at it) before starting the API.
- **Tests run against real Redis.** The backend suite requires a reachable Redis (`make test-db-up` starts a throwaway one alongside Postgres; `TEST_REDIS_URL` points at your own). CI uses a `redis:8` service container.

Upgrading:

1. Remove `REDIS_ENABLED` from your environment.
2. Ensure a Redis server is reachable from the `api` service (set `REDIS_*` accordingly — in Docker use the `cache` profile or an external instance).
3. Restart the stack and verify `/health/ready` reports `"redis": "connected"`.

### v0.19 Postgres-transition shims removed

The three upgrade-compatibility items retained through v0.19 (see the v0.19 notes below) are removed:

- **The `meshcore-hub db migrate-to-postgres` command** (and its `common/db_migrate.py` module) — the in-place SQLite→Postgres data copy. **Still on SQLite?** Upgrade to v0.19 first and run the migration there (see the [v0.19 runbook](#migrating-an-existing-sqlite-deployment-in-place)), then upgrade to v0.20 — or copy the data manually.
- **The `database_backend` settings field** — a leftover `DATABASE_BACKEND` in your environment is now **silently ignored** (previously `sqlite` failed with a targeted upgrade error; any other value than `postgres` was rejected). Remove the variable — it has had no effect since v0.19.
- **The `[postgres]` pip extra** — a deprecated no-op since v0.19 (the Postgres drivers are core dependencies). Update external scripts that install `meshcore-hub[postgres]` to drop the extra.

## v0.19.0

### PostgreSQL-only (SQLite support removed)

**⚠️ Breaking:** SQLite is no longer a supported database backend. PostgreSQL is the only backend — announced in v0.14 and removed here. Existing SQLite deployments must migrate their data (runbook below) before upgrading.

What changed:

- **The bundled `postgres` container is a development convenience — it joins the `core` compose profile only via `docker-compose.dev.yml`.** With the dev override, a plain `docker compose up` still starts PostgreSQL alongside the app services — zero-config, including a working default password (`meshcorehub`, overridable via `DATABASE_PASSWORD`). Production (`docker-compose.prod.yml`) deliberately does **not** start it with `core`/`migrate` profiles: its `postgres` network alias would shadow a shared instance of the same name on the same Docker network. Point `DATABASE_*` at your shared/managed instance, or opt in explicitly with `--profile postgres` (or `--profile all`). **Production deployments must override `DATABASE_PASSWORD`** — the default is dev-only (the container is not published outside the compose network, but don't rely on that).
- **`DATABASE_BACKEND` is rejected, not ignored.** A leftover `DATABASE_BACKEND=sqlite` in your environment now fails at startup with a targeted error pointing at the migration command; `DATABASE_BACKEND=postgres` is accepted as a no-op. Remove the variable — the field itself is removed in v0.20.
- **Missing database configuration fails fast.** With neither `DATABASE_URL` nor the `DATABASE_*` components (`DATABASE_HOST`, `DATABASE_NAME`, `DATABASE_USER`, `DATABASE_PASSWORD`) set, services refuse to start with an error naming the missing variables — no silent fallback.
- **Tests run against PostgreSQL.** The backend suite requires a Postgres instance (`make test-db-up` starts a throwaway one; `TEST_POSTGRES_URL` points at your own). CI uses a `postgres:17` service container.
- The `sqlite3` CLI was removed from the Docker image, and `aiosqlite` is no longer a dependency (the retained migration command reads SQLite via Python's stdlib driver only).

#### Migrating an existing SQLite deployment in place

Downtime is required while writers are stopped; the source SQLite file is never modified.

1. **Back up first.** Copy your `meshcore.db` (or back up the `hub_data` volume — see [Backup & Restore](maintenance.md)).
2. **Stop the writers** (collector and api):
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.dev.yml stop collector api
   ```
3. **Bring up Postgres and create the schema** (on the v0.19 image; with the dev override the bundled container joins the `core` profile):
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres
   docker compose -f docker-compose.yml -f docker-compose.dev.yml run --rm migrate
   ```
   `migrate` runs `db upgrade`, creating the schema, all tables (with correct native types — `boolean`, `json`, `timestamptz`), and stamping `alembic_version`.
4. **Copy the data** with the built-in command:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.dev.yml \
     run --rm migrate meshcore-hub db migrate-to-postgres
   ```
   It defaults the source to `sqlite:///{DATA_HOME}/collector/meshcore.db` and the target to your configured `DATABASE_*` connection. It copies every table in foreign-key order through the ORM (so SQLite's dynamically typed values are converted correctly — `0/1` → `boolean`, JSON text → `json`, naive datetimes → UTC `timestamptz`), then prints a per-table source-vs-target row-count reconciliation and fails on any mismatch. Use `--dry-run` to preview counts first, and `--truncate` to overwrite a non-empty target.
5. **Remove `DATABASE_BACKEND` from your `.env`** (any value) and bring the stack back up:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile core up -d
   ```

> **Managed Postgres / non-superuser roles:** the migration disables foreign-key triggers during the copy via `session_replication_role = replica`, which requires a superuser. When the target role is not a superuser (typical for managed Postgres), the command automatically falls back to copying in parent-first order instead. Pass `--no-replication-role` to force the fallback explicitly.

#### One-time cleanup: remove a previously started bundled Postgres (production)

If you ran a v0.19 pre-release with `docker-compose.prod.yml` while pointing `DATABASE_HOST` at a shared/external instance, the bundled `postgres` container also started (it was wrongly part of the `core` profile) and may have been intercepting the `postgres` hostname. After upgrading:

1. **Confirm which Postgres your stack uses** — if `DATABASE_HOST` points at a shared instance but a container named `${COMPOSE_PROJECT_NAME:-hub}-postgres` is running, it was shadowing the shared service:
   ```bash
   docker ps --filter name=hub-postgres
   ```
2. **Remove it once with a full `down`** (a plain `up` won't remove a service that no longer belongs to the active profile set; the `postgres_data` volume is retained by `down` without `-v`):
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile all down --remove-orphans
   ```
3. **Bring the stack back up** with your usual profiles — the bundled container no longer starts, and `DATABASE_HOST` resolves to your shared instance:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile core up -d
   ```

> If you intended to keep the bundled container as this deployment's database, start it explicitly with `--profile postgres` instead of relying on `core`.

## v0.18.0

### Security hardening (fail-closed defaults)

Four behaviour changes tighten default security. **Two are potentially breaking for existing deployments — read before upgrading.**

**⚠️ Breaking: `OIDC_SESSION_SECRET` is now mandatory when `OIDC_ENABLED=true`.** Previously the web tier silently fell back to a hard-coded `insecure-dev-secret`, meaning session cookies were forgeable by anyone who knew it. The web service now refuses to start without a real secret. Generate one with `python -c "import secrets; print(secrets.token_urlsafe(48))"` and set `OIDC_SESSION_SECRET` in your environment / `.env`.

**⚠️ Breaking: `/metrics` denies unauthenticated access by default.** Previously, when no `API_READ_KEY` was configured, the Prometheus endpoint was public (it exports node names, public keys, and role counts, and is often exposed via reverse proxy). Now: set `API_READ_KEY` and scrape with Basic auth (username `metrics`, password = the read key), or explicitly opt back in with `METRICS_PUBLIC=true`. Existing scrapers will start seeing 401s until reconfigured.

**Proxy-injected identity headers are now key-validated.** `GET /api/v1/user/profile/me` and the owner branch of `GET /api/v1/user/profile/{id}` no longer trust a bare `X-User-Id` header: when API keys are configured, the header is only honoured alongside a valid bearer key (exactly how the web proxy already sends it). This closes an OIDC subject-identifier leak to anyone with direct API port access.

**`/map/data` follows the endpoint access model.** The server-side map aggregation now resolves the viewer's OIDC session and applies the same per-endpoint access mapping as the API proxy. Deployments that restrict `v1/user/profiles` no longer leak profile data (names, callsigns, roles) through `/map/data`, and the response is served `Cache-Control: private` when OIDC is enabled since the payload can vary by viewer.

**Security headers + CSP.** The web tier now emits `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and a nonce-based `Content-Security-Policy`; the API emits `nosniff`. Custom map tile hosts or other CSP exceptions can be added via `WEB_CSP_EXTRA`; set `WEB_SECURITY_HEADERS=false` to disable (not recommended). **Note for reverse-proxy deployments:** if you strip response headers or inject inline scripts at the proxy, verify the CSP nonce still matches.

**CORS credentials tightened.** An unset `CORS_ORIGINS` still allows all origins for compatibility with external API consumers, but no longer advertises `allow-credentials` (wildcard origins are never valid with credentials in browsers anyway). Explicit origin lists are unchanged.

### Route evaluator performance remediation

The background route evaluator was triggering a multi-second `packet_path_hops` scan per route per sweep, flooding the slow-query log and blocking route saves on the same scan. This release reduces load across four orthogonal levers. **Two are destructive / behaviour-changing — read before upgrading.**

**Defaults changed (review before upgrading):**

- `ROUTE_EVALUATOR_INTERVAL_SECONDS`: `60` → **`300`** (5× less frequent sweeps).
- `RAW_PACKET_RETENTION_DAYS`: `7` → **`2`** (⚠️ **destructive** — on the next cleanup run, raw packets and their cascaded `packet_path_hops` rows older than 2 days are permanently purged; 5 days of historical packet/hop data is lost). Raise the env var if you need to keep longer history. Must stay ≥ your largest route `window_hours` (in days) so route windows don't extend past purged data.
- `Route.window_hours`: default `48` → **`6`**, max `720` → **`12`** (⚠️ pre-existing routes with `window_hours > 12` are **clamped to 12** by the migration; clamped route IDs are printed during upgrade).

**Behaviour change — no synchronous re-evaluation on save:** creating or updating a route no longer runs the evaluator inline. The write returns immediately with the route's direct fields and whatever `route_result` snapshot the last sweep wrote (`null` for a brand-new route). `state` / `quality` / `matched_count` / `quality_avg` / the recent-matches card refresh on the next sweep (within `ROUTE_EVALUATOR_INTERVAL_SECONDS`). This keeps saves fast; the trade-off is up-to-5-min staleness after a config change.

**Database migration required** (revision `a59611449e2a`): clamps `routes.window_hours` to 12 and rebuilds `ix_packet_path_hops_raw_packet_id_position` as a covering index (`INCLUDE node_hash, packet_hash, event_hash, received_at, observer_node_id`) on PostgreSQL so the evaluator's outer scan becomes index-only. The index rebuild runs `CONCURRENTLY` (no write blocking). SQLite is unchanged (no `INCLUDE` support). The `window_hours` clamp is one-way (original values not recoverable on downgrade).

**Performance rationale:** EXPLAIN analysis showed both candidate query plans (Merge Join full scan and forced Nested Loop) cost ~10–15 s at 6.4 M `packet_path_hops` rows; no SQL rewrite, stats change, or CTE trick could avoid the scan. The fix is purely data-volume pressure: smaller table (retention), smaller candidate set (window cap), index-only scan (covering index), and less frequent sweeps. See `docs/routes.md` for the updated evaluator contract.

### Operational hardening (health probes, maintenance mode, webhooks)

A set of correctness fixes around readiness, maintenance mode, and webhook delivery. **One change affects monitoring setups — read before upgrading.**

**⚠️ Monitoring change: `/health/ready` now returns 503 when not ready.** Both the API and web tiers previously answered HTTP 200 with a `{"status": "not_ready", ...}` body while the database/API backend was down — probes that judge by status code (Docker healthchecks, Kubernetes readiness, most load balancers) kept the instance in rotation. The endpoint now returns **503** when not ready and 200 when ready. **Action:** only needed if you run a custom probe that parsed the response body while relying on the 200 — switch it to status-code semantics. The body also no longer echoes raw backend error text (just the exception type).

**Maintenance mode now actually blocks API calls.** `SYSTEM_MAINTENANCE=true` was documented to "prevent all API calls", but only the React UI was gated — the web tier's `/api/*` proxy kept forwarding to the backend. The proxy now returns `503 {"detail": "Site is in maintenance mode", "code": "MAINTENANCE"}` for every API request while maintenance mode is on. **Action:** scripts or automation that call the API through the web tier during maintenance windows will now see 503s — which is the intended behaviour; schedule them outside the window.

**Webhook delivery: fail-fast on permanent errors, bounded queue.**

- Permanent client errors (any 4xx except `408`/`429` — e.g. a mistyped URL, expired auth, or rejected payload) are **no longer retried**. Previously every non-2xx response burned the full retry cycle (up to 4 attempts with backoff), so one misconfigured endpoint stalled the dispatch pipeline for ~14–45 s per event. Server errors (5xx), timeouts, and transport failures are still retried as before.
- The internal webhook queue is now **capped at 1000 events**. When endpoints are down or too slow, the oldest queued events are dropped with a `WARNING` log (including the dropped count) instead of growing memory without bound. Nothing changes on healthy meshes.

**Channel changes invalidate dependent caches.** Creating, updating, or deleting a channel now also drops the cached `messages`, `packets`, `packet-groups`, and dashboard responses (previously only the channels list itself). A channel demoted from community to member visibility — or deleted — no longer serves its messages to lower-privileged roles for up to the remaining cache TTL (up to 1 h for the dashboard). No action required.

**API survives Postgres restarts (async engine hardening).** The API's async connection pool now matches the sync engine's sizing (`pool_size=20`, `max_overflow=30`) and uses `pool_pre_ping`, so a Postgres restart or failover no longer leaves stale pooled connections that error as 500s until they churn. Shutdown also correctly closes async-pooled connections (previously leaked). No action required; SQLite deployments are unchanged.

**Web UI fixes.** Dashboard chart date labels and route-match timestamps now render in the configured timezone — chart labels were off by one day for users in negative UTC offsets, and route-match times were off by the user's UTC offset. Expired OIDC sessions now redirect to the login flow on any API GET (previously only writes did; reads spun forever). No action required.

## v0.17.0

### React Web UI

The web dashboard frontend has been rewritten from lit-html ES modules to **React 19 + TypeScript + Vite**. The entire UI — navbar, footer, banners, theme toggle, and all pages — is now rendered by React. The Jinja2 shell (`spa.html`) is now a thin bootstrap: it renders only SEO `<head>` meta, `window.__APP_CONFIG__`, font preloads, and the early theme-init script.

**No configuration changes, no database migration, no `.env` changes required.** All existing env vars (`FEATURE_*`, `WEB_*`, `SYSTEM_ANNOUNCEMENT`, etc.) work identically. The upgrade is purely a frontend swap — the API, collector, and all backend behaviour are unchanged.

What changed alongside the rewrite:

- The `markdown` Python dependency was removed — announcements and custom pages now ship raw markdown to the client, rendered by `react-markdown`.
- Vendor JS libraries (Chart.js, Leaflet, react-qr-code) are bundled by Vite into `static/dist/`; only fonts remain vendored in `static/vendor/`.
- The old `src/meshcore_hub/web/static/js/spa/` directory has been removed. The Vite build (`npm run build`) is required — there is no fallback bundle.
- Custom CSS overrides and themes are unaffected (Tailwind/DaisyUI unchanged; `app.css` still loaded).

## v0.16.0

### Route Health Monitoring

A new **Routes** page lets operators define monitored multi-hop mesh routes (an ordered list of two or more nodes) and track each one's health. A background evaluator on the collector matches captured packet paths against each route's configured node sequence within a configurable time window and rolls the result up into a traffic-light **quality** band (`clear` / `marginal` / `failing` / `unknown`) plus a **state** (`healthy` / `unhealthy` / `no_coverage`). Routes carry the same role-based visibility levels as channels (`community` / `member` / `operator` / `admin`), can be scoped to specific observers, and are matched in both directions by default (`reversible`). Define them via `routes.yaml` in `SEED_HOME` (see [seeding.md → Routes](seeding.md#routes)) or the `/api/v1/routes` API; see [routes.md](routes.md) for the feature overview.

**On by default** and non-breaking — the page renders and the evaluator runs with no configuration. Hide the page with `FEATURE_ROUTES=false`; stop the evaluator with `ROUTE_EVALUATOR_INTERVAL_SECONDS=0`.

**Database migration required:**

```
meshcore-hub db upgrade
```

This creates seven tables — `routes`, `route_nodes`, `route_observers`, `route_results`, `packet_path_hops`, `route_result_history`, `route_recent_matches` — plus a nullable `quality_avg` column on `route_results` and a nullable `event_hash` column on `raw_packets` / `packet_path_hops` (the latter denormalizes the underlying structured event's identity so the evaluator can deduplicate matches by event rather than by per-transmission wire hash). It also backfills `packet_path_hops` from existing `raw_packets.decoded`. Route health therefore relies on **Raw Packet Capture** being enabled (`FEATURE_PACKETS=true`, the default) so packet paths continue to be captured. The migration runs automatically on Docker startup; the schema change is additive and safe on both SQLite and Postgres.

**Precomputed route health.** The 60 s background evaluator writes the route snapshot, the 7-day rolling `quality_avg`, and the top-3 recent matches (normalized into `route_recent_matches`) on every sweep; an hourly backfill (`ROUTE_HISTORY_BACKFILL_INTERVAL_SECONDS`) recomputes completed-day buckets across the retention window. The dashboard strip and `/routes/{id}/history` read from `route_result_history` (single bulk SELECT for all visible routes), and `/routes/{id}` detail reads recent matches via a JOIN with a live-compute fallback for the moments between sweeps.

**New optional environment variables (all safe to omit):**

| Variable                                    | Default | Description                                                                                                                            |
| ------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `FEATURE_ROUTES`                            | `true`  | Show the `/routes` page and nav entry. On by default.                                                                                  |
| `ROUTE_EVALUATOR_INTERVAL_SECONDS`          | `300`   | Collector background evaluator cadence in seconds. `0` disables the evaluator (cards stay `unknown`).                                  |
| `ROUTE_HISTORY_BACKFILL_INTERVAL_SECONDS`   | `3600`  | Collector hourly history backfill cadence (recomputes completed-day buckets). `0` disables the backfill; strips reflect only live sweeps. |

### Observer Ingestion Filters (allow/deny remote observers)

Remote observers contribute to the Hub by publishing decoded packets to your MQTT broker, and anyone with broker access can do so. You can now restrict which observers are ingested by their public key with two new **optional** collector variables:

| Variable | Default | Description |
| --- | --- | --- |
| `OBSERVER_ALLOWLIST` | _(none)_ | Comma-separated observer public keys (or prefixes) permitted to ingest. If set, only matching observers are accepted and `OBSERVER_DENYLIST` is ignored. |
| `OBSERVER_DENYLIST` | _(none)_ | Comma-separated observer public keys (or prefixes) blocked from ingesting. Applies only when `OBSERVER_ALLOWLIST` is unset. |

- **Non-breaking:** both default to empty, which preserves the existing accept-all behaviour. No action is required to keep current behaviour.
- The allowlist **takes precedence** over the denylist, and matching is **case-insensitive prefix** matching (a full 64-char key or a shorter prefix both work).
- A blocked observer's packets are dropped at ingest, **before** any decode or database write — nothing is persisted or forwarded for them.

In Docker Compose, set `OBSERVER_ALLOWLIST` / `OBSERVER_DENYLIST` in your `.env`; they are wired into the collector service. See [configuration.md → Observer Ingestion Filters](configuration.md#observer-ingestion-filters) and [observer.md](observer.md).

### HTTP Cache-Control on API responses

The API now emits HTTP `Cache-Control` headers on every `/api/v1/*` response and supports `ETag` / `If-None-Match` → `304 Not Modified` on Redis-cached endpoints. **On by default**, non-breaking, no migration required.

- `@cached` GET endpoints get `Cache-Control: private, max-age=<redis_ttl>` (matching their existing Redis TTL) plus a strong `ETag`. On a matching `If-None-Match`, the server returns `304 Not Modified` with an empty body — saving bandwidth on cache hits.
- Uncached GETs under `/api/v1/*` get `Cache-Control: private, max-age=0, must-revalidate` so browsers may store but always revalidate.
- `POST`/`PUT`/`DELETE`/`PATCH` and `/health*` get `Cache-Control: no-store`.
- All API responses are `private` (browser cache only) because several `@cached` endpoints are role-aware — their response shape varies by `X-User-Id`/`X-User-Roles`. Shared/CDN caches must not store them.

Existing Redis entries written in the legacy bare-JSON format are still read; they're transparently upgraded to the new `{"body": ..., "etag": ...}` envelope on the next cache miss. No manual Redis flush is required; old entries expire within one TTL period (≤ 300 s by default).

To suppress all client-side caching directives (e.g. for debugging):

| Variable | Default | Description |
| --- | --- | --- |
| `API_CACHE_CONTROL_ENABLED` | `true` | Emit `Cache-Control` on `/api/v1/*` + `ETag`/`If-None-Match` on `@cached` endpoints. Set `false` to disable. |

The `X-Cache: HIT|MISS` observability header is unaffected — it is still emitted whenever a request flows through the `@cached` decorator, regardless of this setting.

### API endpoint reorganization (route-detail TTL removed, recent-activity split)

Two related changes to the Redis cache layer:

1. **`REDIS_CACHE_TTL_ROUTE_DETAIL` removed.** The dedicated 300 s TTL for `/routes/{id}` detail has been folded into `REDIS_CACHE_TTL_DASHBOARD` (default 300 s), so the route detail page now uses the same TTL as the dashboard aggregates. Operators who had set `REDIS_CACHE_TTL_ROUTE_DETAIL` explicitly should delete that line from their `.env` — the variable is now ignored.

2. **`GET /dashboard/recent-activity` split out of `GET /dashboard/stats`.** The Recent Adverts and Recent Channel Messages widgets used to live as fields inside `/dashboard/stats`, so they inherited the dashboard TTL and went stale for the full window. They now have their own endpoint, `/dashboard/recent-activity`, which is cached at the **default** `REDIS_CACHE_TTL` (30 s) — so the Recent panels stay fresh even while the aggregate counts alongside them are cached at the dashboard TTL. The two fields were **removed from the `/dashboard/stats` response**:

   | Field                       | Old location              | New location                          |
   | --------------------------- | ------------------------- | ------------------------------------- |
   | `recent_advertisements`     | `/dashboard/stats` field  | `/dashboard/recent-activity` field    |
   | `channel_messages`          | `/dashboard/stats` field  | `/dashboard/recent-activity` field    |

   `/dashboard/stats` still returns `channel_message_counts` (the per-channel counts); only the message bodies moved. The SPA's dashboard page now fires one extra parallel request to `/dashboard/recent-activity`. `home.js` only used the counts and needs no change — it silently benefits from the `/dashboard/stats` cache.

| Variable                      | Old default | New default |
| ----------------------------- | ----------- | ----------- |
| `REDIS_CACHE_TTL_ROUTE_DETAIL`| `300`       | _(removed)_ |

- **Operators who set `REDIS_CACHE_TTL_ROUTE_DETAIL`:** delete the line — the variable is now ignored; the route detail page uses `REDIS_CACHE_TTL_DASHBOARD` like everything else in this group.
- **Existing Redis entries at deploy time:** keep their original TTL and expire naturally. No flush is required.
- **Browser `max-age`:** the HTTP `Cache-Control: max-age=<ttl>` emitted by the middleware follows the Redis TTL on each endpoint. The Recent Adverts / Recent Channel Messages widgets stay at the short default TTL via `/dashboard/recent-activity`; the aggregates and route detail use the dashboard TTL.
- **External API consumers** reading `recent_advertisements` / `channel_messages` from `/dashboard/stats`: switch to `/dashboard/recent-activity` (same field shapes, same role-visibility filtering).

## v0.15.0

### Spam Detection (score, hide, and toggle likely-spam messages)

Each message is now scored for spam likelihood **at ingest** and the score is stored on the row. Likely-spam messages are **hidden by default** on the Messages page, with a "show potential spam" toggle to reveal them. Nothing is ever dropped — scoring is purely additive and the display layer filters on the stored score, so the feature is fully reversible. Scoring runs on both SQLite and PostgreSQL.

The scorer combines two windowed signals over a sliding time window: a **path signal** (joint count of the same origin-side path prefix + normalised sender) and a **name signal** (count of the same normalised sender, after stripping a trailing digit/space suffix so rotating `bob1`/`bob2`/`Bob 3` collapse to `bob`). When the path is too short to be useful — including the **zero-hop case** where an observer sits right next to the sender — the name signal stands on its own at full weight, so local/zero-hop spam can still be flagged. A background sweep re-scores recent rows with hindsight (a symmetric window) so the leading edge of a burst is caught once its peers arrive.

**On by default.** After upgrading, the collector scores new messages and the API hides likely-spam from the Messages page automatically — operators get protection without any configuration. To opt out, set `FEATURE_SPAM_DETECTION=false` and recreate the `collector`, `api`, and `web` services. Existing messages ingested before the upgrade keep null scores and are never hidden (no backfill), so only newly-ingested traffic is affected.

**Database migration required:**

```
meshcore-hub db upgrade
```

This adds three nullable columns to the `messages` table — `path_prefix`, `sender_normalized`, `spam_score` — plus two composite indexes (`ix_messages_path_prefix_received_at`, `ix_messages_sender_normalized_received_at`). The migration is batch-mode and runs on both SQLite and Postgres. On Docker deployments it runs automatically on startup. **No backfill:** only messages ingested *after* enabling are scored; historical rows keep null scores and are never hidden.

**New optional environment variables (all safe to omit):**

| Variable                  | Default | Description                                                                                                                  |
| ------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `FEATURE_SPAM_DETECTION`  | `true`  | The single operator switch. Shows the "show potential spam" toggle on the Messages page. In Compose this **derives** the backend `SPAM_DETECTION_ENABLED` for the collector and api. Set to `false` to opt out. |
| `SPAM_DETECTION_ENABLED`  | `true`  | Backend operational switch read by the collector (scoring + sweep) and api (hide-filter). In Compose derived from `FEATURE_SPAM_DETECTION`; set directly only when running without Compose. |
| `SPAM_SCORE_THRESHOLD`    | `0.65`  | Score at/above which a message is treated as likely spam — hidden by default in the API, logged at WARNING by the collector. Read by collector + api. |

**Scoring tuning (collector only; consulted only when detection is enabled):**

| Variable                        | Default | Description                                                        |
| ------------------------------- | ------- | ------------------------------------------------------------------ |
| `SPAM_WINDOW_SECONDS`           | `300`   | Sliding window for the frequency counts                            |
| `SPAM_PATH_HOPS`                | `3`     | Leading origin-side hops that form the path prefix                 |
| `SPAM_MIN_PATH_HOPS`            | `3`     | Minimum `path_len` before the path signal applies                  |
| `SPAM_PATH_THRESHOLD`           | `6`     | Joint path+sender count that saturates the path signal             |
| `SPAM_NAME_THRESHOLD`           | `10`    | Sender count that saturates the name signal                        |
| `SPAM_WEIGHT_PATH`              | `0.75`  | Weight of the path signal                                          |
| `SPAM_WEIGHT_NAME`              | `0.25`  | Weight of the name signal                                          |
| `SPAM_RESCORE_INTERVAL_SECONDS` | `120`   | Background re-scoring sweep cadence (`0` disables the sweep)       |

**Feature ↔ backend split:** the UI toggle is served by the `web` app while scoring runs in the `collector` and the hide-filter in the `api` — separate processes with separate settings. Docker Compose links them: `FEATURE_SPAM_DETECTION` (default `true`) drives scoring + sweep on the collector, the hide-filter on the api (both via `SPAM_DETECTION_ENABLED=${FEATURE_SPAM_DETECTION}`), and the toggle in the web UI. Operators running the processes directly can set `SPAM_DETECTION_ENABLED` independently.

**API:** message endpoints gain a `spam_score` field and an `include_spam` query parameter. By default the API hides rows scoring at/above `SPAM_SCORE_THRESHOLD`; `include_spam=true` returns them (rows with a null score — i.e. ingested before the upgrade, or while the feature was opted out — are always shown). With the feature opted out the filter is a no-op.

The feature is on by default and all variables are passed through `docker-compose.yml` automatically — no configuration is needed to adopt it. To opt out, set `FEATURE_SPAM_DETECTION=false` in your `.env` and recreate the `collector`, `api`, and `web` services.

### Docker Compose `pull_policy` removed from base

A `pull_policy: daily` that had been added to the five hub services (`collector`, `api`, `web`, `migrate`, `seed`) in the base `docker-compose.yml` has been removed. It caused `up` to pull the published image over a freshly built local image in development, clobbering local builds.

- **Base** (`docker-compose.yml`) now sets **no** `pull_policy`, falling back to Compose's default `missing` (pull only when the image is absent).
- **Dev** (`docker-compose.dev.yml`) sets `pull_policy: build` on all five hub services, so `make build && make up` always (re)builds from local source and never pulls.
- **Prod** (`docker-compose.prod.yml`) is unchanged and inherits the default `missing` policy.

**No action required** beyond pulling the updated compose files. **Production note:** image refreshes are no longer automatic on `up` — to move prod to a newer published image run `docker compose -f docker-compose.yml -f docker-compose.prod.yml pull` followed by `up -d`.

## v0.14.0

### Optional PostgreSQL Backend

MeshCore Hub can now run on **PostgreSQL** as an alternative to the default SQLite database. SQLite remains the zero-config default — Postgres is entirely opt-in and **no action is required** to keep using SQLite. Switch to Postgres to scale writes and run the stack across multiple hosts (SQLite's file locking does not work over network filesystems and caps you at a single host).

> [!NOTE]
> As of v0.14, SQLite is **deprecated** in favour of PostgreSQL. SQLite continues to work as the default, but support will be removed in a future release (at least 3 months out). Existing SQLite deployments can migrate with the command below.

For the **backend setup reference** — the `DATABASE_*` environment variables, the bundled Docker `postgres` profile, production role/database provisioning, managed/external Postgres (`DATABASE_URL`), and schema-per-instance (`search_path`) isolation for multiple instances sharing one cluster — see [database.md](database.md). The remainder of this section covers the upgrade-time migration of live SQLite data into Postgres.

#### Migrating an existing SQLite database to Postgres

Downtime is required while writers are stopped; the source SQLite file is never modified.

1. **Back up first.** Copy your `meshcore.db` (or back up the `hub_data` volume — see [Backup & Restore](maintenance.md)).
2. **Stop the writers** (collector and api):
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.dev.yml stop collector api
   ```
3. **Bring up Postgres** and create the schema:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile postgres up -d postgres
   docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile postgres run --rm migrate
   ```
   `migrate` runs `db upgrade` against Postgres, creating the schema, all tables (with correct native types — `boolean`, `json`, `timestamptz`), and stamping `alembic_version`.
4. **Copy the data** with the built-in command:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile postgres \
     run --rm migrate meshcore-hub db migrate-to-postgres
   ```
   It defaults the source to `sqlite:///{DATA_HOME}/collector/meshcore.db` and the target to your configured `DATABASE_*` connection. It copies every table in foreign-key order through the ORM (so SQLite's dynamically typed values are converted correctly — `0/1` → `boolean`, JSON text → `json`, naive datetimes → UTC `timestamptz`), then prints a per-table source-vs-target row-count reconciliation and fails on any mismatch. Use `--dry-run` to preview counts first, and `--truncate` to overwrite a non-empty target.
5. **Start the stack on Postgres** with `DATABASE_BACKEND=postgres` set (see [database.md](database.md) for the env vars and `postgres` compose profile).

> **Managed Postgres / non-superuser roles:** the migration disables foreign-key triggers during the copy via `session_replication_role = replica`, which requires a superuser. When the target role is not a superuser (typical for managed Postgres), the command automatically falls back to copying in parent-first order instead. Pass `--no-replication-role` to force the fallback explicitly.

### Dashboard Chart Fix (Postgres)

After enabling Postgres, the dashboard charts (activity, message-activity, node-count) may render as flat zeros. This is a known issue caused by a dialect mismatch in the date-bucketing query — `func.date()` returns a `str` on SQLite but a `datetime.date` on Postgres, causing the dict lookup to miss. A fix normalizes the key to a canonical `"%Y-%m-%d"` string and pins the Postgres session timezone to UTC.

The fix takes effect **after one `REDIS_CACHE_TTL_DASHBOARD` period** (default 30 seconds) — stale all-zero cached responses expire automatically. For operators who have configured a substantially longer TTL, either wait one TTL period or flush the three dashboard cache key prefixes:

```bash
redis-cli -h <redis-host> DEL \
  "$(echo -n 'hub:dashboard:activity*' | xargs redis-cli KEYS)" \
  "$(echo -n 'hub:dashboard:message-activity*' | xargs redis-cli KEYS)" \
  "$(echo -n 'hub:dashboard:node-count*' | xargs redis-cli KEYS)"
```

No database migration or configuration change is required — the fix is automatic.

## v0.13.0

### Raw Packets (capture, browse, and search wire packets)

A new **Raw Packets** feature captures every inbound MeshCore packet exactly as it arrives over the LetsMesh `packets` feed into a dedicated `raw_packets` table, independent of how the collector later classifies it. A new `/packets` API and a SPA **Packets** page (table on desktop, cards on mobile) let operators browse, filter, and search the raw traffic.

**Database migration required:**

```
meshcore-hub db upgrade
```

This creates the `raw_packets` table and its indexes. On Docker deployments the migration runs automatically on startup.

**New optional environment variables (all safe to omit):**

| Variable                     | Default                | Description                                                                                  |
| ---------------------------- | ---------------------- | -------------------------------------------------------------------------------------------- |
| `FEATURE_PACKETS`            | `true`                 | Show the Packets page and nav entry. On by default.                                           |
| `RAW_PACKET_CAPTURE_ENABLED` | `false`                | Collector-side capture of raw packets. In Compose this is **derived from `FEATURE_PACKETS`**. |
| `RAW_PACKET_RETENTION_DAYS`  | `7`                    | Days to retain raw packets, independent of the global retention window.                       |

**Capture ↔ page split:** capture runs in the collector while the page is served by the web app — two separate processes with separate settings. Docker Compose links them: setting `FEATURE_PACKETS=true` enables **both** capture (`RAW_PACKET_CAPTURE_ENABLED=${FEATURE_PACKETS}` on the collector) and the page. Advanced operators running the processes directly can set the two flags independently.

**No backfill:** only packets captured *after* enabling appear — historical traffic is not reconstructed.

**Storage:** `raw_packets` grows fastest of all tables (one row per packet per observer). On busy meshes or constrained storage, lower `RAW_PACKET_RETENTION_DAYS`. Retention cleanup runs regardless of whether capture is currently enabled, so turning capture off lets existing rows drain. Restricted-channel packets are stored in full but returned **metadata-only (redacted)** to roles that cannot see the channel.

**Caching:** `/packets` responses are cached in Redis (when enabled) using a **role-aware** cache key and honour the existing `REDIS_CACHE_TTL`, so redacted responses are never served across roles.

The `advertisements` and `messages` tables gain a nullable `packet_hash` column (added by the same `db upgrade`) so each event can link to its captured raw packets. When `FEATURE_PACKETS` is on, the entire Adverts/Messages list row links to that transmission's deduplicated packet-detail page (see below). Only events ingested while capture was enabled carry the hash (no backfill), so non-capturing rows are not clickable.

**On by default:** as of v0.13.0 `FEATURE_PACKETS` defaults to `true` (was `false`). To keep the page hidden and capture off, set `FEATURE_PACKETS=false`.

### Finer-Grained Packet Classification

Packets the collector previously could not categorise were all emitted as a single `letsmesh_packet` event. They are now classified by their MeshCore payload type — `req`, `response`, `ack`, `encrypted_direct`, `encrypted_channel`, `grp_data`, `anon_req`, `multipart`, `control`, `raw_custom`, plus `advert`/`path`/`trace` for malformed variants. `letsmesh_packet` remains only as a safety net for packets whose payload type can't be resolved.

**Action only if you consume `event_type`:** any external webhook filter, saved query, or dashboard keyed on `letsmesh_packet` should be updated to the specific type(s) it cares about. No database migration or config change is involved.

### Deduplicated Packet Detail & Node Path Lookup

The Packets experience is now centred on a **deduplicated packet-detail page** (`/packets/hash/:hash`, backed by `GET /api/v1/packet-groups`): one entry per `packet_hash`, listing every observer reception with its SNR and full routing path. Each hop renders as a **path-hash badge**; clicking a badge opens a popover that looks up the node(s) whose public key starts with that 1–3 byte hex prefix (via the new `pubkey_prefix` query param on `GET /api/v1/nodes`) and links to each node's detail page, capped at 8 with a link through to the prefix-filtered Nodes page.

Adverts and Messages list rows (desktop and mobile) now link **directly** to this packet-detail page instead of a filtered packet list. The old per-row packet icon, the inline observer-expansion row, and the `/packets` packet-hash filter chip have been removed; the observer-count column remains.

**Defaults changed in this release:**

- `FEATURE_PACKETS` now defaults to `true` (page on, and capture on in Compose).
- `RAW_PACKET_RETENTION_DAYS` now defaults to `7` days, independent of `DATA_RETENTION_DAYS` (previously fell back to it). Lower it on busy meshes or constrained storage.

Because raw packets are pruned after 7 days, opening an old advert/message's packet link may 404 once the underlying packets have been cleaned up; the detail page now shows a friendly "Packet not found — it may have been cleaned up due to data retention" message instead of a generic error.

**No migration or action required** beyond the defaults above; override either variable in your `.env` to restore prior behaviour.

### System Announcement Banner & Maintenance Mode

Two new operator-only web settings, both applied at startup (set the variable, then restart the `web` service):

| Variable              | Default | Description                                                                                                   |
| --------------------- | ------- | ------------------------------------------------------------------------------------------------------------- |
| `SYSTEM_ANNOUNCEMENT` | _(none)_ | Markdown system notice shown as a **non-dismissable** banner above the existing `NETWORK_ANNOUNCEMENT` banner. |
| `SYSTEM_MAINTENANCE`  | `false` | Maintenance mode: nav shows only Home, the profile menu is hidden, and every page renders a maintenance notice. |

**`SYSTEM_ANNOUNCEMENT`** stacks above `NETWORK_ANNOUNCEMENT` (order: navbar → system → network). Unlike the network banner it has no close button and cannot be dismissed — it stays until you unset the variable and restart. Use it for downtime/maintenance windows and alerts. Markdown (bold, italic, links, inline code) is supported, same as `NETWORK_ANNOUNCEMENT`.

**`SYSTEM_MAINTENANCE=true`** disables almost all site functionality so that the dashboard makes **no backend API calls**. This lets you take the API service and database offline for upgrades/maintenance while leaving the `web` component running to show users a friendly "Site Under Maintenance" page (site logo, name, and a translatable message). Set it before maintenance, restart `web`, and unset it (or `false`) + restart when done.

**No migration or action required** — both variables are optional and default to off. They are passed through in `docker-compose.yml` automatically; just add them to your `.env`.

## v0.12.0

### Multi-Worker API (`API_WORKERS`)

The API can now run multiple worker processes in a single container for multi-core concurrency, controlled by a new `API_WORKERS` environment variable (default `1`, unchanged behaviour). Each worker is an independent process sharing one listening socket.

**New environment variable:**

| Variable      | Default | Description                                                         |
| ------------- | ------- | ------------------------------------------------------------------- |
| `API_WORKERS` | `1`     | Number of API worker processes (increase for multi-core concurrency) |

**No action required to upgrade** — the default of `1` preserves the previous single-process behaviour. To use it, set `API_WORKERS` in your `.env` and recreate the `api` service.

**Important:** with more than one worker, configuration must come from **environment variables** — CLI flags passed to `meshcore-hub api` are not propagated to forked worker processes. Docker Compose deployments already configure everything via env, so they are unaffected. Enabling Redis (`REDIS_ENABLED=true`) is recommended so all workers share one response cache.

While on SQLite, all workers share the same database file on the same host (WAL mode allows concurrent reads alongside the collector's single writer). Writes do not scale and this does not extend across multiple hosts; switch `DATABASE_URL` to PostgreSQL to scale beyond a single host. See [Scaling the API](deployment.md#scaling-the-api) for details.

### Read-Path Query Optimisations

Several read-heavy endpoints had their query patterns optimised (node `is_observer` filtering, dashboard node-count history, message/dashboard sender-name resolution, and consolidation of the `dashboard/stats` count queries into conditional aggregates). These are internal performance improvements with no API or configuration changes — responses are unchanged. The `is_observer` change ships an Alembic migration that is applied automatically on startup (Docker) or via `meshcore-hub db upgrade`.

### Dashboard Navigation Responsiveness

The web dashboard now cancels in-flight API requests when you navigate between pages. Previously, rapidly switching pages could leave slow requests (such as the homepage statistics) running in the background, holding connections and delaying the page you actually opened. This is a front-end behaviour fix only — no configuration or action is required.

### Optional Redis API Cache

A new optional Redis-backed caching layer reduces database load for read-heavy API endpoints (nodes, advertisements, messages, channels, dashboard). Redis is entirely optional — the API works identically without it.

**New optional dependency:** `redis[hiredis]` is installed automatically with `pip install -e .`. No manual action needed.

**New environment variables:**

| Variable                    | Default     | Description                                                      |
| --------------------------- | ----------- | ---------------------------------------------------------------- |
| `REDIS_ENABLED`             | `false`     | Enable Redis API response caching                                |
| `REDIS_HOST`                | `localhost` | Redis server host (`redis` in Docker)                            |
| `REDIS_PORT`                | `6379`      | Redis server port                                                |
| `REDIS_DB`                  | `0`         | Redis database number                                            |
| `REDIS_PASSWORD`            | _(none)_    | Redis password (optional)                                        |
| `REDIS_KEY_PREFIX`          | `hub`       | Cache key prefix (change per instance for multi-instance setups) |
| `REDIS_CACHE_TTL`           | `30`        | Default cache TTL in seconds                                     |
| `REDIS_CACHE_TTL_DASHBOARD` | `30`        | Cache TTL for dashboard endpoints                                |
| `REDIS_CACHE_TTL_ROUTE_DETAIL` | `300`   | Cache TTL for `/routes/{id}` detail endpoint                     |

**Docker Compose:** Redis is available via the `cache` profile:

```bash
docker compose --profile cache up    # Start with bundled Redis
docker compose --profile core up     # Start without Redis (default)
```

`REDIS_ENABLED` defaults to `false` everywhere (code and Docker Compose). Cache TTL defaults to 30 seconds (matching the web dashboard auto-refresh interval).

## v0.11.0

### Radio Config Split Into Individual Environment Variables

The single `NETWORK_RADIO_CONFIG` comma-delimited environment variable has been replaced with six individual variables. The legacy variable and its `from_config_string` parsing have been removed entirely. Each variable defaults to the EU/UK Narrow profile when unset.

Frequency, bandwidth, and TX power are now configured as raw numbers without unit suffixes. Units (`MHz`, `kHz`, `dBm`) are applied automatically on display.

**Migration example:**

Before:

```
NETWORK_RADIO_CONFIG=EU/UK Narrow,869.618MHz,62.5kHz,8,8,22dBm
```

After:

```
NETWORK_RADIO_PROFILE=EU/UK Narrow
NETWORK_RADIO_FREQUENCY=869.618
NETWORK_RADIO_BANDWIDTH=62.5
NETWORK_RADIO_SPREADING_FACTOR=8
NETWORK_RADIO_CODING_RATE=8
NETWORK_RADIO_TX_POWER=22
```

**Note:** Radio config is now "always on" with EU/UK Narrow defaults. To hide the radio config panel entirely, set `FEATURE_RADIO_CONFIG=false`.

### Channel Visibility Rename: "public" → "community"

The channel visibility level `"public"` has been renamed to `"community"` to avoid confusion with MeshCore's concept of public channels. All MeshCore channels are private (encrypted) in protocol terms, so "community" better reflects the access level.

The Alembic migration automatically updates existing `visibility='public'` rows to `visibility='community'`. No manual database changes are required.

API consumers that filter channels by `visibility=public` must update to `visibility=community`.

### Database-Backed Channel Keys

Channel decryption keys are now managed via the `channels` database table instead of the `COLLECTOR_CHANNEL_KEYS` environment variable. This enables runtime key management, permission-based visibility, and a Channels dashboard page.

**New database table: `channels`**

| Column                     | Type                   | Description                                   |
| -------------------------- | ---------------------- | --------------------------------------------- |
| `id`                       | `VARCHAR(36), PK`      | UUID primary key                              |
| `name`                     | `VARCHAR(100), UNIQUE` | Channel display name                          |
| `key_hex`                  | `VARCHAR(64), UNIQUE`  | Uppercase hex key (32 or 64 chars)            |
| `channel_hash`             | `VARCHAR(2)`           | First byte of SHA-256 of key                  |
| `visibility`               | `VARCHAR(20)`          | `community`, `member`, `operator`, or `admin` |
| `enabled`                  | `BOOLEAN`              | Whether the channel is active                 |
| `created_at`, `updated_at` | `DATETIME`             | Timestamps                                    |

**Removed environment variables:**

- `COLLECTOR_CHANNEL_KEYS` — replaced by database channels table
- `COLLECTOR_INCLUDE_TEST_CHANNEL` — replaced by presence of a `test` channel row in the database

**New environment variables:**

- `CHANNEL_REFRESH_INTERVAL_SECONDS` — seconds between key refresh (default: `300`)
- `FEATURE_CHANNELS` — enable/disable the /channels page (default: `true`)

**Migration steps:**

1. Run `meshcore-hub db upgrade` to create the `channels` table and update visibility values
2. Convert any `COLLECTOR_CHANNEL_KEYS` values to either:
   - A `channels.yaml` seed file in `SEED_HOME` (see `docs/seeding.md`)
   - Database rows via CLI: `meshcore-hub collector channel add --name X --key HEX`
3. Remove `COLLECTOR_CHANNEL_KEYS` and `COLLECTOR_INCLUDE_TEST_CHANNEL` from your `.env`
4. If you previously relied on test channel messages, add a test channel: `meshcore-hub collector channel add --name test --key 9CD8FCF22A47333B591D96A2B848B73F`

**Test channel behavior change:** Test channel messages (channel_idx 217) are now discarded by default unless a `test` channel row exists in the database with `enabled=true`. Previously this was controlled by `COLLECTOR_INCLUDE_TEST_CHANNEL`.

### Advertisement Route Type & Deduplication

Advertisement route type tracking and improved deduplication are included. New `route_type` and `advert_timestamp` columns are added to the `advertisements` table automatically by the migration. The API defaults to showing flood advertisements only. Deduplication uses a 5-minute bucket with node timestamps when available.

### Async SQLite Foreign Key Fix

The async SQLAlchemy engine now enables `PRAGMA foreign_keys=ON` for SQLite databases, matching the behavior of the sync engine. Previously, cascade deletes (`ondelete="CASCADE"`) were silently ignored when the collector deleted inactive nodes via the async engine, leaving orphaned rows in `user_profile_nodes`, `event_observers`, and `node_tags`.

**This is an automatic fix** — no configuration changes are required. The orphaned rows that may have accumulated in existing databases can be cleaned up with:

```bash
# Dry run to preview
meshcore-hub collector cleanup --node-cleanup --dry-run

# Live cleanup
meshcore-hub collector cleanup --node-cleanup
```

The collector's scheduled cleanup cycle now also runs orphan cleanup automatically after node deletion when `NODE_CLEANUP_ENABLED=true`.

### CLI Changes

The `meshcore-hub collector cleanup` command now accepts:

| Flag                  | Default | Description                                       |
| --------------------- | ------- | ------------------------------------------------- |
| `--node-cleanup`      | `false` | Also delete inactive nodes and orphaned relations |
| `--node-cleanup-days` | `30`    | Inactivity threshold for node deletion            |

## v0.10.0

This release introduces OIDC authentication, user profiles with node adoption, removes the Members system, replaces `role=infra` tags with adoption-based infrastructure detection, and replaces the admin tag editor with an inline editor on the node detail page.

### Breaking Changes

| Area                     | Before                                      | After                                                            |
| ------------------------ | ------------------------------------------- | ---------------------------------------------------------------- |
| Admin auth               | `WEB_ADMIN_ENABLED=true` (open access)      | OIDC/OAuth2 authentication via identity provider                 |
| Network Members          | `members` table + CRUD API + YAML seed      | Removed — replaced by `UserProfile` roles                        |
| Infrastructure detection | `role=infra` NodeTag                        | `user_profile_nodes` adoption records                            |
| Tag editing              | `/admin/node-tags` dedicated page           | Inline editor on node detail page                                |
| Tag API auth             | `RequireAdmin` (API key with open fallback) | `RequireOperatorOrAdmin` (OIDC role-based, always requires auth) |
| Admin UI                 | `/admin/` routes with SPA pages             | Removed entirely                                                 |
| Map API field            | `infra_center`                              | `adopted_center`                                                 |
| Map API field            | `is_infra` (on node objects)                | `is_adopted`                                                     |
| Prometheus label         | `role="infra"` / `role=""`                  | `adopted="true"` / `adopted="false"`                             |
| Profile endpoint         | `GET /api/v1/user/profile/{user_id}`        | `GET /api/v1/user/profile/{profile_id}` (UUID)                   |
| Node cleanup default     | 7 days                                      | 30 days                                                          |
| Python                   | 3.13                                        | 3.14                                                             |

### Removed API Endpoints

| Method   | Path                                    | Replacement                                       |
| -------- | --------------------------------------- | ------------------------------------------------- |
| `GET`    | `/nodes/{pk}/tags/{key}`                | Use `GET /nodes/{pk}` and filter tags client-side |
| `PUT`    | `/nodes/{pk}/tags/{key}/move`           | No replacement (delete + recreate)                |
| `POST`   | `/nodes/{pk}/tags/copy-to/{dest}`       | No replacement (create tags individually)         |
| `DELETE` | `/nodes/{pk}/tags` (bulk)               | No replacement (delete tags individually)         |
| `POST`   | `/api/v1/commands/send-message`         | Removed                                           |
| `POST`   | `/api/v1/commands/send-channel-message` | Removed                                           |
| `POST`   | `/api/v1/commands/send-advertisement`   | Removed                                           |
| All      | `/api/v1/members/*`                     | Use `/api/v1/user/profiles`                       |

### Removed Schemas

- `NodeTagMove`
- `NodeTagsCopyResult`

### Removed CLI Commands

- `meshcore-hub collector import-members`
- `--members` flag on `meshcore-hub collector truncate`

### Removed Files

- `src/meshcore_hub/web/static/js/spa/pages/admin/index.js`
- `src/meshcore_hub/web/static/js/spa/pages/admin/node-tags.js`
- `tests/test_web/test_admin.py`
- `seed/members.yaml`
- `example/seed/members.yaml`

### Upgrade Actions

1. **Set up an OIDC identity provider** (LogTo, Keycloak, etc.) and configure these environment variables:

   ```bash
   OIDC_ENABLED=true
   OIDC_CLIENT_ID=your-client-id
   OIDC_CLIENT_SECRET=your-client-secret
   OIDC_DISCOVERY_URL=https://your-idp.example.com/.well-known/openid-configuration
   OIDC_SESSION_SECRET=$(openssl rand -hex 32)
   ```

2. **Remove obsolete variables** from your `.env`:
   - `WEB_ADMIN_ENABLED` (replaced by `OIDC_ENABLED`)
   - `OIDC_ADMIN_ROLE` → renamed to `OIDC_ROLE_ADMIN`
   - `OIDC_MEMBER_ROLE` → renamed to `OIDC_ROLE_MEMBER`

3. **Remove `members.yaml`** from your seed directory (no longer used)

4. **Remove `member_id` tag keys** from `node_tags.yaml` (replaced by node adoption)

5. **Run database migration** — the migration:
   - Adds `roles` column to `user_profiles`
   - Creates `user_profiles` and `user_profile_nodes` tables (if not present)
   - Drops `members` table
   - Deletes obsolete `role=infra` and `member_id` tags from `node_tags`

6. **Update Prometheus alerting rules** that reference `role="infra"` to use `adopted="true"` (see `etc/prometheus/alerts.yml`)

7. **Update Grafana dashboards** that query `meshcore_node_last_seen_timestamp_seconds{role="infra"}` to use `adopted="true"`

8. **If you relied on the 7-day node cleanup default**, set it explicitly:
   ```bash
   NODE_CLEANUP_DAYS=7
   ```

### OIDC-Disabled Deployments

When `OIDC_ENABLED=false`:

- Tag writes require OIDC authentication → 401 on direct API access (tags are read-only via web UI)
- The inline tag editor is hidden on the node detail page
- `adopted_center` is always `null`, all nodes have `is_adopted: false`
- The map shows no "Infrastructure Only" filter, no legend — all nodes render as green markers
- The web proxy only allows GET access to known API endpoints; writes are blocked

### Tag Editor Authorization

Tag write endpoints now use `RequireOperatorOrAdmin` (OIDC role-based). The previous `RequireAdmin` had a fallback allowing open access when no admin key was configured. The new system always requires OIDC authentication:

- Operators can edit tags on their adopted nodes only
- Admins can edit tags on any node
- The admin API key no longer grants tag write access

### New Variables

| Variable             | Default    | Description                         |
| -------------------- | ---------- | ----------------------------------- |
| `OIDC_ROLE_ADMIN`    | `admin`    | IdP role name granting admin access |
| `OIDC_ROLE_OPERATOR` | `operator` | IdP role name for operator access   |
| `OIDC_ROLE_MEMBER`   | `member`   | IdP role name for member access     |

See `.env.example` for the full list of OIDC environment variables.

## v0.9.0

This release includes **breaking changes** to the MQTT broker, packet capture service, data ingestion pipeline, and public key handling.

### Overview of Changes

| Area             | Before                                    | After                                                                                                     |
| ---------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| MQTT broker      | Eclipse Mosquitto (TCP)                   | [meshcore-mqtt-broker](https://github.com/michaelhart/meshcore-mqtt-broker) (WebSocket, JWT auth)         |
| Packet capture   | Proprietary `interface-receiver` service  | [meshcore-packet-capture](https://github.com/agessaman/meshcore-packet-capture) (LetsMesh Observer model) |
| Auth model       | MQTT username/password for publishing     | JWT signed by device hardware public key                                                                  |
| Collector MQTT   | Anonymous subscriber                      | Subscriber account (admin-level) with credentials                                                         |
| Decoder          | Node.js `meshcore-decoder` CLI subprocess | Native Python `meshcoredecoder` library                                                                   |
| Python           | 3.13                                      | 3.14                                                                                                      |
| DB columns       | `receiver_node_id`                        | `observer_node_id`                                                                                        |
| DB table         | `event_receivers`                         | `event_observers`                                                                                         |
| API commands     | `/api/v1/commands/*`                      | Removed                                                                                                   |
| Compose profiles | `receiver`, `sender`, `mock`              | `observer`                                                                                                |
| Compose files    | Single `docker-compose.yml`               | Base + environment overrides (`.dev.yml`, `.prod.yml`)                                                    |
| Container names  | `meshcore-*`                              | Parameterized via `COMPOSE_PROJECT_NAME` (default: `hub-*`)                                               |
| Volume names     | `meshcore_*`                              | Parameterized via `COMPOSE_PROJECT_NAME` (default: `hub_*`)                                               |
| Public key case  | Mixed (uppercase/lowercase)               | Normalized to **lowercase**                                                                               |

### Public Key Case Normalization

Previously, the tag importer stored `public_key` as lowercase while the LetsMesh packet normalizer stored it as UPPERCASE. This could create duplicate nodes for the same physical device — with tags linked to one node and mesh events linked to another.

An Alembic migration (`b1c2d3e4f5a6`) automatically:

1. Merges duplicate nodes (keeping the one with the earliest `first_seen`)
2. Re-points all foreign key references to the surviving node
3. Deletes the duplicate node
4. Normalizes all remaining `public_key` values to lowercase

**No manual action is required** — the migration runs as part of `meshcore-hub db upgrade` (or the `migrate` Docker Compose service).

### Step 1: Backup

**Do not skip this step.** Back up all data volumes before proceeding.

Back up the database volume. Volume names use the old `meshcore_*` prefix:

```bash
mkdir -p backup
docker run --rm -v meshcore_hub_data:/data -v $(pwd)/backup:/backup \
  alpine tar czf /backup/meshcore_hub_data-$(date +%Y%m%d-%H%M%S).tar.gz -C / data
```

To restore from backup if needed:

```bash
# Extract the volume name from the backup filename
docker run --rm -v meshcore_hub_data:/data -v $(pwd)/backup:/backup \
  alpine sh -c "cd / && tar xzf /backup/meshcore_hub_data-YYYYMMDD-HHMMSS.tar.gz"
```

### Step 2: Stop and Remove Containers

Stop all services and remove orphaned containers from the old configuration:

```bash
docker compose --profile all down --remove-orphans
```

> **Important:** Do NOT use `--volumes` / `-v`. That would delete your database. The `--remove-orphans` flag cleans up old services (like `interface-receiver`, `interface-sender`) that no longer exist in the new compose file.

### Step 3: Rename Docker Volumes

Container and volume names are now parameterized via `COMPOSE_PROJECT_NAME`. The default is `hub`, so volumes are renamed from `meshcore_*` to `hub_*`.

First, check which volumes you have:

```bash
docker volume ls | grep meshcore
```

#### Volumes to migrate

These volumes always need migrating:

| Old Name            | New Name   |
| ------------------- | ---------- |
| `meshcore_hub_data` | `hub_data` |

> **Note:** `observer_data` and `mqtt_data` are new — they are created automatically on first run and do not need migrating.

#### Option A: Rename (Docker Engine 23.0+)

> **Note:** `docker volume rename` is not available in all Docker builds (e.g., Docker Desktop). If the command is not found, use Option B instead.

```bash
docker volume rename meshcore_hub_data hub_data
```

#### Option B: Copy (all Docker versions)

If `docker volume rename` is not available in your Docker build:

```bash
# Create new volume, copy data, remove old
docker volume create hub_data
docker run --rm -v meshcore_hub_data:/from -v hub_data:/to alpine sh -c "cp -a /from/. /to/"

# Verify the new volume has data, then remove old one
docker volume rm meshcore_hub_data
```

> **Note:** If any volumes show "in use", remove any stopped containers first: `docker rm -f <container_id>`.

> **Note:** If setting up a multi-instance deployment (e.g., `hub-prod`, `hub-beta`), use that project name instead of `hub`.

> **Note:** After migrating volumes, you may see warnings like `volume "hub_data" already exists but was not created by Docker Compose. Use \`external: true\` to use an existing volume`. This is safe to ignore — it appears because the volumes were created manually during migration rather than by Docker Compose. Fresh deployments will not see this warning.

### Step 4: Update Configuration Files

Download the latest configuration files:

```bash
# Download the base compose file and environment overrides
wget -O docker-compose.yml https://raw.githubusercontent.com/ipnet-mesh/meshcore-hub/main/docker-compose.yml
wget -O docker-compose.dev.yml https://raw.githubusercontent.com/ipnet-mesh/meshcore-hub/main/docker-compose.dev.yml
wget -O docker-compose.prod.yml https://raw.githubusercontent.com/ipnet-mesh/meshcore-hub/main/docker-compose.prod.yml

# Download the new .env.example for reference
wget -O .env.example https://raw.githubusercontent.com/ipnet-mesh/meshcore-hub/main/.env.example
```

Then compare your existing `.env` against the new `.env.example` and update it (see Step 5).

### Step 5: Migrate Your `.env` File

#### Variables to Remove

These variables no longer exist and should be removed from your `.env`:

```bash
# Removed: ingest mode is now always LetsMesh upload
COLLECTOR_INGEST_MODE=native

# Removed: decoder is now a native Python library, always enabled
COLLECTOR_LETSMESH_DECODER_ENABLED=true
COLLECTOR_LETSMESH_DECODER_COMMAND=meshcore-decoder
COLLECTOR_LETSMESH_DECODER_TIMEOUT_SECONDS=2.0

# Removed: serial baud is handled by meshcore-packet-capture
SERIAL_BAUD=115200

# Removed: sender service no longer exists
SERIAL_PORT_SENDER=/dev/ttyUSB1
NODE_ADDRESS_SENDER=

# Removed: device name/address now handled by meshcore-packet-capture
MESHCORE_DEVICE_NAME=
NODE_ADDRESS=

# Removed: contact cleanup was specific to the proprietary receiver
CONTACT_CLEANUP_ENABLED=true
CONTACT_CLEANUP_DAYS=7

# Removed: Mosquitto-specific ports
MQTT_EXTERNAL_PORT=1883
MQTT_WS_PORT=9001
```

#### Variables to Update

| Variable         | Old Value        | New Value           | Notes                                                                                                 |
| ---------------- | ---------------- | ------------------- | ----------------------------------------------------------------------------------------------------- |
| `MQTT_TRANSPORT` | `tcp`            | `websockets`        | Required by the new JWT-based broker                                                                  |
| `MQTT_WS_PATH`   | `/mqtt`          | `/`                 | New broker accepts connections on `/`                                                                 |
| `MQTT_USERNAME`  | (empty/optional) | Subscriber username | Now **required** for collector subscriber auth. Set to match your broker's `SUBSCRIBER_1` config.     |
| `MQTT_PASSWORD`  | (empty/optional) | Subscriber password | Now **required** for collector subscriber auth. Generate a secure password: `openssl rand -base64 32` |

> **Note:** The Python-level defaults for `MQTT_TRANSPORT` and `MQTT_WS_PATH` are now `websockets` and `/`, matching the Docker Compose and `.env.example` values. No additional configuration is needed for non-Docker users.

#### Variables to Add

```bash
# Docker Compose project name (container and volume prefix)
COMPOSE_PROJECT_NAME=hub

# JWT audience claim for packet capture authentication tokens
# Must match AUTH_EXPECTED_AUDIENCE on the broker
MQTT_TOKEN_AUDIENCE=mqtt.localhost

# IATA airport code for your observer location (required for packet capture)
# Use the 3-letter code for the nearest airport.
# Look up your code: https://www.iata.org/en/publications/directories/code-search/
PACKETCAPTURE_IATA=LOC
```

All other `PACKETCAPTURE_*` variables have sensible defaults in `docker-compose.yml` and only need to be set in `.env` if you want to override them. See `.env.example` for the full list.

### Step 6: Run Database Migration

The migration renames `receiver_node_id` → `observer_node_id` across all event tables, `event_receivers` → `event_observers`, and `received_at` → `observed_at` in the event observers table:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile core run --rm migrate
```

This runs automatically as part of the `core` profile, but can also be run standalone with the `migrate` profile:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile migrate run --rm migrate
```

### Step 7: Start Services

#### With local MQTT broker (single-host deployment)

```bash
# Start everything including the MQTT broker
docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile mqtt --profile core up -d

# Or include packet capture on the same host
docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile mqtt --profile core --profile observer up -d
```

#### With external MQTT broker

```bash
# Start core services only (broker runs elsewhere)
docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile core up -d
```

#### Verify

```bash
# Check all containers are running
docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile all ps

# Check collector connected to MQTT
docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile all logs collector | grep -i "connected to mqtt"

# Check the web dashboard
open http://localhost:8080
```

### Notes

#### JWT-Based Packet Capture Authentication

The new packet capture service ([meshcore-packet-capture](https://github.com/agessaman/meshcore-packet-capture)) uses the LetsMesh Observer model:

- **No custom MQTT credentials needed for publishing.** Authentication is handled via JWT tokens signed by the capture device's hardware public key. The MQTT broker validates the JWT and authorizes publishing automatically.
- The collector connects as a **subscriber** to read all published events, including `/internal` topics. Configure `MQTT_USERNAME` and `MQTT_PASSWORD` to match the broker's subscriber account.

#### Production MQTT Configuration

In production, the MQTT WebSocket server should be hosted behind a TLS/SSL-terminated reverse proxy (e.g., Nginx Proxy Manager, Caddy, Traefik) under the `/mqtt` path. The proxy handles TLS termination and forwards plain WebSocket connections to the broker on port 1883.

**Local / development (default):**

```bash
MQTT_PORT=1883
MQTT_TRANSPORT=websockets
MQTT_WS_PATH=/
MQTT_TLS=false
MQTT_TOKEN_AUDIENCE=mqtt.localhost
```

**Production (behind reverse proxy):**

```bash
MQTT_PORT=443
MQTT_TRANSPORT=websockets
MQTT_WS_PATH=/mqtt
MQTT_TLS=true
MQTT_TOKEN_AUDIENCE=mqtt.example.com   # your public domain
```

#### Existing LetsMesh Observer Installs

If you already run [meshcore-packet-capture](https://github.com/agessaman/meshcore-packet-capture) separately, configure **MQTT server #3** to point at your MeshCore Hub MQTT broker. Servers #1 and #2 are reserved for Let's Mesh US (`mqtt-us-v1.letsmesh.net`) and Let's Mesh EU (`mqtt-eu-v1.letsmesh.net`) respectively.

```bash
# In your packet-capture .env or docker-compose environment:
PACKETCAPTURE_MQTT3_ENABLED=true
PACKETCAPTURE_MQTT3_SERVER=your-meshcore-hub-host
PACKETCAPTURE_MQTT3_PORT=1883
PACKETCAPTURE_MQTT3_TRANSPORT=websockets
PACKETCAPTURE_MQTT3_USE_TLS=false
PACKETCAPTURE_MQTT3_USE_AUTH_TOKEN=true
PACKETCAPTURE_MQTT3_TOKEN_AUDIENCE=mqtt.localhost
```

#### Removed Services

The following Docker Compose services have been removed:

| Old Service               | Replacement                      |
| ------------------------- | -------------------------------- |
| `interface-receiver`      | `observer` (profile: `observer`) |
| `interface-sender`        | None (removed)                   |
| `interface-mock-receiver` | None (removed)                   |

The `observer` service uses the [meshcore-packet-capture](https://github.com/agessaman/meshcore-packet-capture) image and is included in `docker-compose.yml` under the `observer` profile for an easy transition.

#### New Docker Compose File Structure

The Docker Compose configuration is now split into multiple files:

| File                         | Purpose                                                            |
| ---------------------------- | ------------------------------------------------------------------ |
| `docker-compose.yml`         | Base shared config (services, profiles, healthchecks, environment) |
| `docker-compose.dev.yml`     | Development overrides (port mappings for direct access)            |
| `docker-compose.prod.yml`    | Production overrides (external proxy network, no exposed ports)    |
| `docker-compose.traefik.yml` | Optional Traefik auto-discovery labels                             |

All `docker compose` commands now require explicit file selection:

```bash
# Development (exposes ports for local access)
docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile all up -d

# Production (connects to reverse proxy network)
docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile all up -d

# Production with Traefik
docker compose -f docker-compose.yml -f docker-compose.prod.yml -f docker-compose.traefik.yml --profile all up -d
```

Container and volume names are parameterized via `COMPOSE_PROJECT_NAME` in `.env`. This enables multiple instances (e.g., `hub-prod`, `hub-beta`) on the same Docker host.

#### Removed API Endpoints

The command dispatch API endpoints have been removed:

- `POST /api/v1/commands/send-message`
- `POST /api/v1/commands/send-channel-message`
- `POST /api/v1/commands/send-advertisement`

#### Native Python Decoder

The Node.js `meshcore-decoder` CLI tool has been replaced by the native Python `meshcoredecoder` library. This means:

- No Node.js runtime is needed in the Docker image
- The decoder is always enabled (no toggle)
- The `COLLECTOR_LETSMESH_DECODER_*` configuration variables have been removed
- `COLLECTOR_LETSMESH_DECODER_KEYS` has been renamed to `COLLECTOR_CHANNEL_KEYS`
- New `COLLECTOR_INCLUDE_TEST_CHANNEL` variable controls whether built-in test channel messages are collected (default: `false`)
