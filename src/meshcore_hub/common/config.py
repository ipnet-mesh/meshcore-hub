"""Pydantic Settings for MeshCore Hub configuration."""

from enum import Enum
from typing import Optional

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class LogLevel(str, Enum):
    """Log level enumeration."""

    DEBUG = "DEBUG"
    INFO = "INFO"
    WARNING = "WARNING"
    ERROR = "ERROR"
    CRITICAL = "CRITICAL"


class MQTTTransport(str, Enum):
    """MQTT transport type."""

    TCP = "tcp"
    WEBSOCKETS = "websockets"


class CommonSettings(BaseSettings):
    """Common settings shared by all components."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Data home directory (base for all service data directories)
    data_home: str = Field(
        default="./data",
        description="Base directory for service data (e.g., ./data or /data)",
    )

    # Database connection. PostgreSQL is the only backend since v0.19: either
    # an explicit DATABASE_URL or the DATABASE_* components below.
    database_url: Optional[str] = Field(
        default=None,
        description=(
            "Explicit SQLAlchemy PostgreSQL URL; overrides the DATABASE_* "
            "component vars (managed/external Postgres, tests)"
        ),
    )
    database_host: Optional[str] = Field(
        default=None,
        description="PostgreSQL host (required unless DATABASE_URL is set)",
    )
    database_port: int = Field(default=5432, description="PostgreSQL port")
    database_name: str = Field(
        default="meshcorehub", description="PostgreSQL database name"
    )
    database_schema: str = Field(
        default="meshcorehub",
        description="PostgreSQL schema (namespace); override per instance on a shared cluster",
    )
    database_user: str = Field(
        default="meshcorehub", description="PostgreSQL role/user"
    )
    database_password: Optional[str] = Field(
        default=None,
        description="PostgreSQL password (required unless DATABASE_URL is set)",
    )

    @property
    def effective_database_url(self) -> str:
        """Resolve the SQLAlchemy PostgreSQL URL.

        Precedence: explicit DATABASE_URL > URL assembled from the DATABASE_*
        components. Fails fast when components are missing rather than
        silently falling back to anything.
        """
        if self.database_url:
            return self.database_url
        missing = [
            name
            for name, value in (
                ("DATABASE_HOST", self.database_host),
                ("DATABASE_NAME", self.database_name),
                ("DATABASE_USER", self.database_user),
                ("DATABASE_PASSWORD", self.database_password),
            )
            if not value
        ]
        if missing:
            raise ValueError(
                "PostgreSQL connection is not configured: missing "
                + ", ".join(missing)
                + " (or set DATABASE_URL)"
            )
        from urllib.parse import quote_plus

        user = quote_plus(self.database_user)
        password = quote_plus(self.database_password or "")
        return (
            f"postgresql+psycopg2://{user}:{password}"
            f"@{self.database_host}:{self.database_port}/{self.database_name}"
        )

    @property
    def effective_database_schema(self) -> str:
        """PostgreSQL schema to scope connections to (search_path)."""
        return self.database_schema

    # Logging
    log_level: LogLevel = Field(default=LogLevel.INFO, description="Logging level")

    # Network display name. Shared by all components so both the web tier
    # (SEO/nav) and the API tier (RSS/Atom feed titles) resolve the same
    # NETWORK_NAME; moved here from WebSettings in v0.21.
    network_name: str = Field(
        default="MeshCore Network", description="Network display name"
    )

    # Canonical public URL of the web dashboard (no trailing slash), e.g.
    # "https://hub.example.com". Shared like network_name: the API tier
    # builds absolute RSS/Atom item/self links against it so links stay
    # stable (and public) regardless of how a request reached the API.
    # Unset = derive from the forwarded request host (web proxy) or the
    # request's own base URL.
    web_public_url: Optional[str] = Field(
        default=None,
        description=(
            "Canonical public base URL of the web dashboard used for feed "
            "links (falls back to forwarded request headers when unset)"
        ),
    )

    # MQTT Broker
    mqtt_host: str = Field(default="localhost", description="MQTT broker host")
    mqtt_port: int = Field(default=1883, description="MQTT broker port")
    mqtt_username: Optional[str] = Field(
        default=None, description="MQTT username (optional)"
    )
    mqtt_password: Optional[str] = Field(
        default=None, description="MQTT password (optional)"
    )
    mqtt_prefix: str = Field(default="meshcore", description="MQTT topic prefix")
    mqtt_tls: bool = Field(
        default=False, description="Enable TLS/SSL for MQTT connection"
    )
    mqtt_transport: MQTTTransport = Field(
        default=MQTTTransport.WEBSOCKETS,
        description="MQTT transport protocol (tcp or websockets)",
    )
    mqtt_ws_path: str = Field(
        default="/",
        description="WebSocket path for MQTT transport (used when MQTT_TRANSPORT=websockets)",
    )

    # Spam detection (shared operational switch + display threshold).
    # The collector reads it to decide whether to score; the API reads it to
    # decide whether to hide flagged messages. Bridged from FEATURE_SPAM_DETECTION
    # in Compose so operators set a single var. Both default off (feature dark).
    spam_detection_enabled: bool = Field(
        default=False,
        description=(
            "Operational switch for spam scoring/hiding, read by collector + API "
            "(bridged from FEATURE_SPAM_DETECTION in Compose)"
        ),
    )
    spam_score_threshold: float = Field(
        default=0.65,
        description=(
            "Score at/above which a message is treated as likely spam (hidden by "
            "default in the API; logged at the collector)"
        ),
    )

    # OIDC role-name mapping shared by all components. The web tier resolves
    # session roles against these names (app.state + ENDPOINT_ACCESS proxy);
    # the API tier matches them for authorization, channel visibility, and
    # role-filtered lists. Only the IdP claim parsing (oidc_roles_claim) is
    # web-specific and stays on WebSettings.
    oidc_role_admin: str = Field(
        default="admin", description="IdP role name for admin access"
    )
    oidc_role_operator: str = Field(
        default="operator", description="IdP role name for operator access"
    )
    oidc_role_member: str = Field(
        default="member", description="IdP role name for member access"
    )
    oidc_role_test: str = Field(
        default="test",
        description="IdP role name for test users (excluded from public views)",
    )


class CollectorSettings(CommonSettings):
    """Settings for the Collector component."""

    # Database config (backend selector + connection) is inherited from CommonSettings.

    # Seed home directory - contains initial data files (node_tags.yaml)
    seed_home: str = Field(
        default="./seed",
        description="Directory containing seed data files (default: ./seed)",
    )

    # Webhook URLs (empty = disabled)
    webhook_advertisement_url: Optional[str] = Field(
        default=None, description="Webhook URL for advertisement events"
    )
    webhook_advertisement_secret: Optional[str] = Field(
        default=None, description="Secret/API key for advertisement webhook"
    )
    webhook_message_url: Optional[str] = Field(
        default=None, description="Webhook URL for all message events"
    )
    webhook_message_secret: Optional[str] = Field(
        default=None, description="Secret/API key for message webhook"
    )
    webhook_channel_message_url: Optional[str] = Field(
        default=None,
        description="Webhook URL for channel messages (overrides message_url)",
    )
    webhook_channel_message_secret: Optional[str] = Field(
        default=None, description="Secret for channel message webhook"
    )
    webhook_direct_message_url: Optional[str] = Field(
        default=None,
        description="Webhook URL for direct messages (overrides message_url)",
    )
    webhook_direct_message_secret: Optional[str] = Field(
        default=None, description="Secret for direct message webhook"
    )

    # Global webhook settings
    webhook_timeout: float = Field(default=10.0, description="Webhook request timeout")
    webhook_max_retries: int = Field(default=3, description="Max retry attempts")
    webhook_retry_backoff: float = Field(
        default=2.0, description="Retry backoff multiplier"
    )

    # Data retention / cleanup settings
    data_retention_enabled: bool = Field(
        default=True, description="Enable automatic event data cleanup"
    )
    data_retention_days: int = Field(
        default=30, description="Number of days to retain event data", ge=1
    )
    data_retention_interval_hours: int = Field(
        default=24,
        description="Hours between automatic cleanup runs (applies to both events and nodes)",
        ge=1,
    )

    # Node cleanup settings
    node_cleanup_enabled: bool = Field(
        default=True, description="Enable automatic cleanup of inactive nodes"
    )
    node_cleanup_days: int = Field(
        default=30,
        description="Remove nodes not seen for this many days (last_seen)",
        ge=1,
    )
    channel_refresh_interval_seconds: int = Field(
        default=300,
        description="Seconds between channel key refresh from database",
        ge=10,
    )

    # Raw packet capture settings
    raw_packet_capture_enabled: bool = Field(
        default=False,
        description="Capture every inbound packets-feed packet into raw_packets",
    )
    raw_packet_retention_days: Optional[int] = Field(
        default=2,
        description=(
            "Days to retain raw packets before cleanup (default 2, independent of "
            "DATA_RETENTION_DAYS). Bounds the packet_path_hops table size (hops "
            "cascade-delete with their raw packet) and therefore the cost of the "
            "route evaluator's full-scan query."
        ),
        ge=1,
    )

    # Observer ingestion filtering (allow/deny by observer public key).
    # Stored as raw comma-separated strings (not list[str]) because
    # pydantic-settings parses complex field types from env vars as JSON, which
    # breaks comma-separated input; the *_keys properties split them instead.
    # Allowlist takes precedence over denylist. Empty = no restriction.
    observer_allowlist: str = Field(
        default="",
        description=(
            "Comma-separated observer public keys (or key prefixes) allowed to "
            "ingest. If set, overrides OBSERVER_DENYLIST."
        ),
    )
    observer_denylist: str = Field(
        default="",
        description=(
            "Comma-separated observer public keys (or key prefixes) blocked from "
            "ingesting. Ignored when OBSERVER_ALLOWLIST is set."
        ),
    )

    # Spam scoring tuning (only consulted when SPAM_DETECTION_ENABLED is true).
    # The shared SPAM_DETECTION_ENABLED / SPAM_SCORE_THRESHOLD live on
    # CommonSettings; these collector-only knobs tune the scorer + sweep.
    spam_window_seconds: int = Field(
        default=300,
        description="Sliding window (seconds) for spam frequency counts",
        ge=1,
    )
    spam_path_hops: int = Field(
        default=3,
        description="Number of leading origin-side hops that form the path prefix",
        ge=1,
    )
    spam_min_path_hops: int = Field(
        default=3,
        description=(
            "Minimum path_len before the path signal is applied; below this the "
            "path_prefix is stored null (short local-mesh paths share prefixes)"
        ),
        ge=0,
    )
    spam_path_threshold: int = Field(
        default=6,
        description="Joint path+sender count that saturates the path signal",
        ge=1,
    )
    spam_name_threshold: int = Field(
        default=10,
        description="Sender count that saturates the name signal",
        ge=1,
    )
    spam_weight_path: float = Field(
        default=0.75, description="Weight of the path signal in the combined score"
    )
    spam_weight_name: float = Field(
        default=0.25, description="Weight of the name signal in the combined score"
    )
    spam_rescore_interval_seconds: int = Field(
        default=120,
        description=(
            "Background re-scoring sweep cadence in seconds (0 disables the sweep)"
        ),
        ge=0,
    )
    route_evaluator_interval_seconds: int = Field(
        default=300,
        description=(
            "Route evaluator interval in seconds. Each tick writes the current "
            "snapshot to route_results, upserts today's per-day bucket into "
            "route_result_history, refreshes the rolling quality_avg column, "
            "and rewrites recent_matches_json. 0 disables the evaluator."
        ),
        ge=0,
    )
    route_history_backfill_interval_seconds: int = Field(
        default=3600,
        description=(
            "Cadence in seconds for the slower route-history backfill sweep "
            "that recomputes the full raw_packet_retention_days window into "
            "route_result_history so late-arriving packets and route-config "
            "changes propagate into historical buckets. 0 disables the "
            "backfill (today's bucket is still updated by the regular sweep)."
        ),
        ge=0,
    )

    path_stats_interval_seconds: int = Field(
        default=600,
        description=(
            "Cadence in seconds for summarising packet paths into the daily "
            "relay/link tables behind repeater insights and the topology map. "
            "0 disables the sweep."
        ),
        ge=0,
    )
    path_stats_retention_days: int = Field(
        default=90,
        description="Days to retain daily relay/link summaries",
        ge=1,
    )
    node_activity_retention_days: int = Field(
        default=0,
        description=(
            "Days to retain per-node daily activity, which outlives the nodes "
            "themselves. 0 keeps it forever."
        ),
        ge=0,
    )
    path_link_max_km: float = Field(
        default=150.0,
        description=(
            "Longest plausible radio link in km. Used to rule out candidate "
            "nodes when a path hash matches more than one."
        ),
        gt=0,
    )

    @property
    def effective_raw_packet_retention_days(self) -> int:
        """Resolve raw-packet retention, falling back to the global default."""
        if self.raw_packet_retention_days is not None:
            return self.raw_packet_retention_days
        return self.data_retention_days

    @property
    def observer_allowlist_keys(self) -> list[str]:
        """Parsed OBSERVER_ALLOWLIST entries (empty/blank entries dropped)."""
        return [k.strip() for k in self.observer_allowlist.split(",") if k.strip()]

    @property
    def observer_denylist_keys(self) -> list[str]:
        """Parsed OBSERVER_DENYLIST entries (empty/blank entries dropped)."""
        return [k.strip() for k in self.observer_denylist.split(",") if k.strip()]

    @property
    def collector_data_dir(self) -> str:
        """Get the collector data directory path."""
        from pathlib import Path

        return str(Path(self.data_home) / "collector")

    @property
    def effective_seed_home(self) -> str:
        """Get the effective seed home directory."""
        from pathlib import Path

        return str(Path(self.seed_home))

    @property
    def node_tags_file(self) -> str:
        """Get the path to node_tags.yaml in seed_home."""
        from pathlib import Path

        return str(Path(self.effective_seed_home) / "node_tags.yaml")

    @property
    def channels_file(self) -> str:
        """Get the path to channels.yaml in seed_home."""
        from pathlib import Path

        return str(Path(self.effective_seed_home) / "channels.yaml")

    @property
    def routes_file(self) -> str:
        """Get the path to routes.yaml in seed_home."""
        from pathlib import Path

        return str(Path(self.effective_seed_home) / "routes.yaml")


class APISettings(CommonSettings):
    """Settings for the API component."""

    # Server binding
    api_host: str = Field(default="0.0.0.0", description="API server host")
    api_port: int = Field(default=8000, description="API server port")

    # Database config (backend selector + connection) is inherited from CommonSettings.

    # Authentication
    api_read_key: Optional[str] = Field(default=None, description="Read-only API key")
    api_admin_key: Optional[str] = Field(
        default=None, description="Admin API key (full access)"
    )

    # Metrics endpoint
    metrics_public: bool = Field(
        default=False,
        description=(
            "Allow unauthenticated access to /metrics when no API read key "
            "is configured. Defaults to false (deny): set API_READ_KEY (and "
            "scrape with Basic auth user 'metrics') or set this flag to "
            "expose metrics without authentication."
        ),
    )

    # Redis cache (required infrastructure)
    redis_host: str = Field(default="localhost", description="Redis server host")
    redis_port: int = Field(default=6379, description="Redis server port")
    redis_db: int = Field(default=0, description="Redis database number")
    redis_password: Optional[str] = Field(
        default=None, description="Redis password (optional)"
    )
    redis_key_prefix: str = Field(
        default="hub",
        description="Prefix for all cache keys (isolates multi-instance setups)",
    )
    redis_cache_ttl: int = Field(
        default=30,
        description="Default cache TTL in seconds",
    )
    redis_cache_ttl_dashboard: int = Field(
        default=300,
        description=(
            "Cache TTL in seconds for dashboard endpoints, /routes/{id} detail "
            "and per-route health history. With route health now precomputed "
            "by the background evaluator, misses are cheap and the TTL can be "
            "kept short (5 min) so the UI reflects the latest sweep. The "
            "Recent Adverts / Recent Channel Messages widgets live on a "
            "separate /dashboard/recent-activity endpoint cached at "
            "redis_cache_ttl."
        ),
    )
    redis_cache_ttl_feeds: int = Field(
        default=300,
        description=(
            "Cache TTL in seconds for RSS/Atom feed responses. Also surfaced "
            "as the Cache-Control max-age on feed responses (safe: feed "
            "content is anonymous-pinned)."
        ),
    )

    # RSS/Atom feeds (kill switch; bridged from FEATURE_FEEDS in Compose)
    feeds_enabled: bool = Field(
        default=True,
        description=(
            "Serve RSS/Atom feeds at /api/v1/feeds/* (bridged from "
            "FEATURE_FEEDS in Compose so the web alias and autodiscovery "
            "links track the same switch)"
        ),
    )

    # HTTP Cache-Control headers
    api_cache_control_enabled: bool = Field(
        default=True,
        description=(
            "Emit HTTP Cache-Control headers on /api/v1/* responses and ETag / "
            "If-None-Match handling on @cached endpoints. Disable to suppress "
            "all client-side caching directives."
        ),
    )


class WebSettings(CommonSettings):
    """Settings for the Web Dashboard component."""

    # Server binding
    web_host: str = Field(default="0.0.0.0", description="Web server host")
    web_port: int = Field(default=8080, description="Web server port")

    # Timezone for date/time display (uses standard TZ environment variable)
    tz: str = Field(default="UTC", description="Timezone for displaying dates/times")

    # Theme (dark or light, default dark)
    web_theme: str = Field(
        default="dark",
        description="Default theme for the web dashboard (dark or light)",
    )

    # Locale / language (default: English)
    web_locale: str = Field(
        default="en",
        description="Locale/language for the web dashboard (e.g. 'en')",
    )
    web_datetime_locale: str = Field(
        default="en-US",
        description=(
            "Locale used for date/time formatting in the web dashboard "
            "(e.g. 'en-US', 'en-GB')."
        ),
    )

    # Auto-refresh interval for list pages
    web_auto_refresh_seconds: int = Field(
        default=30,
        description="Auto-refresh interval in seconds for list pages (0 to disable)",
    )
    web_debug: bool = Field(
        default=False,
        description="Enable debug mode in the web dashboard",
    )

    # Security headers / Content-Security-Policy
    web_security_headers: bool = Field(
        default=True,
        description=(
            "Emit security headers (X-Content-Type-Options, X-Frame-Options, "
            "Referrer-Policy, Permissions-Policy) and a nonce-based "
            "Content-Security-Policy on web responses"
        ),
    )
    web_csp_extra: Optional[str] = Field(
        default=None,
        description=(
            "Extra CSP directives appended to the default policy "
            '(e.g. "img-src https://tiles.example.com")'
        ),
    )

    # OIDC / OAuth2 authentication
    oidc_enabled: bool = Field(default=False, description="Enable OIDC authentication")
    oidc_client_id: Optional[str] = Field(default=None, description="OIDC client ID")
    oidc_client_secret: Optional[str] = Field(
        default=None, description="OIDC client secret"
    )
    oidc_discovery_url: Optional[str] = Field(
        default=None, description="OIDC discovery URL"
    )
    oidc_redirect_uri: Optional[str] = Field(
        default=None,
        description="OIDC callback URL (overrides auto-derivation)",
    )
    oidc_post_logout_redirect_uri: Optional[str] = Field(
        default=None,
        description=(
            "OIDC post-logout redirect URI (must match Sign-out redirect URIs "
            "in IdP config). Falls back to OIDC_REDIRECT_URI base or request.base_url."
        ),
    )
    oidc_scopes: str = Field(
        default="openid email profile", description="OAuth scopes to request"
    )
    oidc_roles_claim: str = Field(
        default="roles", description="ID token claim containing user roles"
    )
    # Role-name mapping (oidc_role_admin/operator/member/test) is inherited
    # from CommonSettings — shared with the API tier.
    oidc_session_secret: Optional[str] = Field(
        default=None, description="Secret key for signing session cookies"
    )
    oidc_session_max_age: int = Field(
        default=86400, description="Session cookie lifetime in seconds"
    )
    oidc_cookie_secure: bool = Field(
        default=False, description="HTTPS-only session cookies (enable in production)"
    )

    # API connection
    api_base_url: str = Field(
        default="http://localhost:8000",
        description="API server base URL",
    )
    api_key: Optional[str] = Field(default=None, description="API key for queries")

    # Network information
    network_domain: Optional[str] = Field(
        default=None, description="Network domain name"
    )
    # network_name is inherited from CommonSettings (shared with the API tier
    # for feed titles since v0.21); env name NETWORK_NAME is unchanged.
    network_city: Optional[str] = Field(
        default=None, description="Network city location"
    )
    network_country: Optional[str] = Field(
        default=None, description="Network country (ISO 3166-1 alpha-2)"
    )
    network_radio_profile: str = Field(
        default="EU/UK Narrow", description="Radio profile name"
    )
    network_radio_frequency: float = Field(
        default=869.618, description="Radio frequency (MHz)"
    )
    network_radio_bandwidth: float = Field(
        default=62.5, description="Radio bandwidth (kHz)"
    )
    network_radio_spreading_factor: int = Field(
        default=8, description="Radio spreading factor"
    )
    network_radio_coding_rate: int = Field(default=8, description="Radio coding rate")
    network_radio_tx_power: float = Field(
        default=22.0, description="Radio TX power (dBm)"
    )
    network_contact_email: Optional[str] = Field(
        default=None, description="Contact email address"
    )
    network_contact_discord: Optional[str] = Field(
        default=None, description="Discord server link"
    )
    network_contact_github: Optional[str] = Field(
        default=None, description="GitHub repository URL"
    )
    network_contact_youtube: Optional[str] = Field(
        default=None, description="YouTube channel URL"
    )
    network_welcome_text: Optional[str] = Field(
        default=None, description="Welcome text for homepage"
    )
    network_announcement: Optional[str] = Field(
        default=None,
        description="Markdown announcement text for flash banner (empty = no banner)",
    )
    system_announcement: Optional[str] = Field(
        default=None,
        description="Markdown system announcement banner, non-dismissable, shown "
        "above the network announcement (empty = no banner)",
    )
    system_maintenance: bool = Field(
        default=False,
        description="Enable maintenance mode: disables site functionality and "
        "prevents all API calls",
    )

    # Feature flags (control which pages are visible in the web dashboard)
    feature_dashboard: bool = Field(
        default=True, description="Enable the /dashboard page"
    )
    feature_nodes: bool = Field(default=True, description="Enable the /nodes pages")
    feature_advertisements: bool = Field(
        default=True, description="Enable the /advertisements page"
    )
    feature_messages: bool = Field(
        default=True, description="Enable the /messages page"
    )
    feature_map: bool = Field(
        default=True, description="Enable the /map page and /map/data endpoint"
    )
    feature_members: bool = Field(default=True, description="Enable the /members page")
    feature_channels: bool = Field(
        default=True, description="Enable the /channels page"
    )
    feature_packets: bool = Field(
        default=True, description="Enable the /packets page (on by default)"
    )
    feature_pages: bool = Field(
        default=True, description="Enable custom markdown pages"
    )
    feature_radio_config: bool = Field(
        default=True, description="Enable radio config panel on home page"
    )
    feature_spam_detection: bool = Field(
        default=True,
        description=(
            "Expose the 'show potential spam' toggle on the messages page (on by "
            "default); in Compose this also drives the backend "
            "SPAM_DETECTION_ENABLED switch"
        ),
    )
    feature_routes: bool = Field(
        default=True, description="Enable the /routes page (route health monitoring)"
    )
    feature_topology: bool = Field(
        default=True,
        description="Enable the /repeaters page, relay activity and map links",
    )
    feature_feeds: bool = Field(
        default=True,
        description=(
            "Serve RSS/Atom feeds at /feeds/* and emit autodiscovery link tags "
            "(mirrors the API's FEEDS_ENABLED switch)"
        ),
    )

    # Content directory (contains pages/ and media/ subdirectories)
    content_home: Optional[str] = Field(
        default=None,
        description="Directory containing custom content (pages/, media/) (default: ./content)",
    )

    @property
    def features(self) -> dict[str, bool]:
        """Get feature flags as a dictionary.

        Automatic dependencies:
        - Dashboard requires at least one of nodes/advertisements/messages.
        - Map requires nodes (map displays node locations).
        - Topology requires packets (it is derived from captured paths).
        - Members requires OIDC to be enabled (honours OIDC_ENABLED).
        """
        has_dashboard_content = (
            self.feature_nodes or self.feature_advertisements or self.feature_messages
        )
        return {
            "dashboard": self.feature_dashboard and has_dashboard_content,
            "nodes": self.feature_nodes,
            "advertisements": self.feature_advertisements,
            "messages": self.feature_messages,
            "map": self.feature_map and self.feature_nodes,
            "members": self.feature_members and self.oidc_enabled,
            "channels": self.feature_channels,
            "packets": self.feature_packets,
            "pages": self.feature_pages,
            "radio_config": self.feature_radio_config,
            "spam": self.feature_spam_detection,
            "routes": self.feature_routes,
            "topology": self.feature_topology and self.feature_packets,
            "feeds": self.feature_feeds,
        }

    @property
    def effective_content_home(self) -> str:
        """Get the effective content home directory."""
        from pathlib import Path

        return str(Path(self.content_home or "./content"))

    @property
    def effective_pages_home(self) -> str:
        """Get the effective pages directory (content_home/pages)."""
        from pathlib import Path

        return str(Path(self.effective_content_home) / "pages")

    @property
    def effective_media_home(self) -> str:
        """Get the effective media directory (content_home/media)."""
        from pathlib import Path

        return str(Path(self.effective_content_home) / "media")

    @property
    def web_data_dir(self) -> str:
        """Get the web data directory path."""
        from pathlib import Path

        return str(Path(self.data_home) / "web")


def get_common_settings() -> CommonSettings:
    """Get common settings instance."""
    return CommonSettings()


def get_collector_settings() -> CollectorSettings:
    """Get collector settings instance."""
    return CollectorSettings()


def get_api_settings() -> APISettings:
    """Get API settings instance."""
    return APISettings()


def get_web_settings() -> WebSettings:
    """Get web settings instance."""
    return WebSettings()
