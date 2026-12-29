"""FastAPI application for MeshCore Hub API."""

import logging
from contextlib import asynccontextmanager
from typing import Any, AsyncGenerator

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from meshcore_hub import __version__
from meshcore_hub.api.auth import IdentityHeaderMiddleware
from meshcore_hub.common.database import DatabaseManager, redact_database_url

logger = logging.getLogger(__name__)

# Global database manager (set during startup)
_db_manager: DatabaseManager | None = None


def get_db_manager() -> DatabaseManager:
    """Get the global database manager."""
    if _db_manager is None:
        raise RuntimeError("Database not initialized")
    return _db_manager


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Application lifespan handler."""
    global _db_manager

    # Get database URL from app state
    database_url = getattr(app.state, "database_url", None)
    if not database_url:
        raise RuntimeError(
            "No database URL configured — pass database_url to create_app "
            "or configure DATABASE_URL / DATABASE_* for the app factory"
        )

    # Initialize database (schema managed by Alembic migrations)
    logger.info(f"Initializing database: {redact_database_url(database_url)}")
    _db_manager = DatabaseManager(database_url)

    # Initialize Redis cache (required infrastructure)
    from meshcore_hub.common.redis import RedisCacheBackend

    redis_cache = RedisCacheBackend(
        host=getattr(app.state, "redis_host", "localhost"),
        port=getattr(app.state, "redis_port", 6379),
        db=getattr(app.state, "redis_db", 0),
        password=getattr(app.state, "redis_password", None),
        key_prefix=getattr(app.state, "redis_key_prefix", "hub"),
    )
    app.state.redis_cache = redis_cache
    if redis_cache.ping():
        logger.info(
            "Redis cache connected: %s:%s/%s",
            getattr(app.state, "redis_host", "localhost"),
            getattr(app.state, "redis_port", 6379),
            getattr(app.state, "redis_db", 0),
        )
    else:
        logger.error(
            "Redis cache unreachable at startup — /health/ready will report "
            "not_ready and cached endpoints will return 503 until it recovers"
        )

    yield

    # Cleanup
    _cache = getattr(app.state, "redis_cache", None)
    if _cache is not None and hasattr(_cache, "close"):
        _cache.close()
    if _db_manager:
        # adispose: the async engine's pooled connections must be closed
        # from this (running) event loop.
        await _db_manager.adispose()
        _db_manager = None
    logger.info("Database connection closed")


def create_app(
    database_url: str | None = None,
    read_key: str | None = None,
    admin_key: str | None = None,
    mqtt_host: str = "localhost",
    mqtt_port: int = 1883,
    mqtt_username: str | None = None,
    mqtt_password: str | None = None,
    mqtt_prefix: str = "meshcore",
    mqtt_tls: bool = False,
    mqtt_transport: str = "websockets",
    mqtt_ws_path: str = "/",
    cors_origins: list[str] | None = None,
    metrics_enabled: bool = True,
    metrics_cache_ttl: int = 60,
    metrics_public: bool = False,
    redis_host: str = "localhost",
    redis_port: int = 6379,
    redis_db: int = 0,
    redis_password: str | None = None,
    redis_key_prefix: str = "hub",
    redis_cache_ttl: int = 30,
    redis_cache_ttl_dashboard: int = 3600,
    redis_cache_ttl_feeds: int = 300,
    feeds_enabled: bool = True,
    network_name: str = "MeshCore Network",
    web_public_url: str | None = None,
    api_cache_control_enabled: bool = True,
    spam_detection_enabled: bool = False,
    spam_score_threshold: float = 0.65,
    oidc_role_admin: str = "admin",
    oidc_role_operator: str = "operator",
    oidc_role_member: str = "member",
) -> FastAPI:
    """Create and configure the FastAPI application.

    Args:
        database_url: Database connection URL
        read_key: Read-only API key
        admin_key: Admin API key
        mqtt_host: MQTT broker host
        mqtt_port: MQTT broker port
        mqtt_username: MQTT username
        mqtt_password: MQTT password
        mqtt_prefix: MQTT topic prefix
        mqtt_tls: Enable TLS/SSL for MQTT connection
        mqtt_transport: MQTT transport protocol (tcp or websockets)
        mqtt_ws_path: WebSocket path (used when transport=websockets)
        cors_origins: Allowed CORS origins
        metrics_enabled: Enable Prometheus metrics endpoint at /metrics
        metrics_cache_ttl: Seconds to cache metrics output
        metrics_public: Allow unauthenticated /metrics when no read key is set
        redis_host: Redis server host
        redis_port: Redis server port
        redis_db: Redis database number
        redis_password: Redis password (optional)
        redis_key_prefix: Prefix for all cache keys
        redis_cache_ttl: Default cache TTL in seconds
        redis_cache_ttl_dashboard: Cache TTL in seconds for dashboard endpoints,
            /routes/{id} detail, and per-route health history
        redis_cache_ttl_feeds: Cache TTL in seconds for RSS/Atom feeds (also
            the Cache-Control max-age on feed responses)
        feeds_enabled: Serve RSS/Atom feeds at /api/v1/feeds/*
        network_name: Network display name used in feed titles
        web_public_url: Canonical public base URL used for feed item/self
            links (falls back to forwarded request headers)
        api_cache_control_enabled: Emit HTTP Cache-Control on /api/v1/* and
            ETag/If-None-Match handling on @cached endpoints.
        spam_detection_enabled: Hide spam-flagged messages in API responses.
        spam_score_threshold: Score at/above which messages are treated as spam.
        oidc_role_admin: IdP role name mapping to admin access.
        oidc_role_operator: IdP role name mapping to operator access.
        oidc_role_member: IdP role name mapping to member access.

    Returns:
        Configured FastAPI application
    """
    app = FastAPI(
        title="MeshCore Hub API",
        description="REST API for querying MeshCore network data and sending commands",
        version=__version__,
        lifespan=lifespan,
        docs_url="/api/docs",
        redoc_url="/api/redoc",
        openapi_url="/api/openapi.json",
    )

    # Store configuration in app state
    app.state.database_url = database_url
    app.state.read_key = read_key
    app.state.admin_key = admin_key
    app.state.mqtt_host = mqtt_host
    app.state.mqtt_port = mqtt_port
    app.state.mqtt_username = mqtt_username
    app.state.mqtt_password = mqtt_password
    app.state.mqtt_prefix = mqtt_prefix
    app.state.mqtt_tls = mqtt_tls
    app.state.mqtt_transport = mqtt_transport
    app.state.mqtt_ws_path = mqtt_ws_path
    app.state.metrics_cache_ttl = metrics_cache_ttl
    app.state.metrics_public = metrics_public
    app.state.redis_host = redis_host
    app.state.redis_port = redis_port
    app.state.redis_db = redis_db
    app.state.redis_password = redis_password
    app.state.redis_key_prefix = redis_key_prefix
    app.state.redis_cache_ttl = redis_cache_ttl
    app.state.redis_cache_ttl_dashboard = redis_cache_ttl_dashboard
    app.state.redis_cache_ttl_feeds = redis_cache_ttl_feeds
    app.state.feeds_enabled = feeds_enabled
    app.state.network_name = network_name
    app.state.web_public_url = web_public_url
    app.state.api_cache_control_enabled = api_cache_control_enabled
    app.state.spam_detection_enabled = spam_detection_enabled
    app.state.spam_score_threshold = spam_score_threshold
    # OIDC role-name mapping used by auth/channel-visibility/tag/adoption
    # authorization (mirrors the web tier's app.state.oidc_role_*).
    app.state.oidc_role_admin = oidc_role_admin
    app.state.oidc_role_operator = oidc_role_operator
    app.state.oidc_role_member = oidc_role_member

    # Configure CORS. An unset CORS_ORIGINS keeps the wildcard default for
    # compatibility with external API consumers, but wildcard origins are
    # never valid with credentials (browsers reject credentialed requests
    # under Access-Control-Allow-Origin: *), so allow_credentials is only
    # enabled for explicitly configured origin lists.
    allow_credentials = True
    if cors_origins is None:
        cors_origins = ["*"]
        allow_credentials = False
        logger.warning(
            "CORS_ORIGINS not configured; allowing all origins WITHOUT "
            "credentials. Set CORS_ORIGINS to restrict cross-origin access."
        )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_credentials=allow_credentials,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.add_middleware(IdentityHeaderMiddleware)

    @app.middleware("http")
    async def api_cache_middleware(request: Request, call_next: Any) -> Any:
        """Apply X-Cache observability + HTTP Cache-Control / ETag headers.

        Buckets (only when ``app.state.api_cache_control_enabled`` is True):
          * ``@cached`` endpoints (``request.state.cache_control_ttl`` set by
            the decorator): ``private, no-cache`` + ``ETag`` echoed back.
          * Other GETs under ``/api/v1``: ``private, no-cache`` as well.
          * Mutating methods (POST/PUT/DELETE/PATCH): ``no-store``.
          * ``/health*`` endpoints: ``no-store``.

        ``private`` is used everywhere because several cached endpoints are
        role-aware — their response shape/redaction varies by trusted-proxy
        ``X-User-Id`` / ``X-User-Roles`` headers, so shared/CDN caches must
        never store them.

        ``no-cache`` (i.e. ``max-age=0, must-revalidate``) is used uniformly
        for GETs under ``/api/`` rather than ``max-age=<ttl>`` because the
        server-side cache invalidation in ``api.cache_invalidation`` cannot
        reach the browser's HTTP cache. Any ``max-age>0`` would let the
        browser reuse a stale response after a mutation until the freshness
        window expires. ``no-cache`` forces a conditional request
        (``If-None-Match``) on every navigation, so the server can answer
        304 when nothing changed (cheap — no body) or 200 after a mutation.
        The Redis cache layer (TTL-bounded by ``cache_control_ttl``) still
        shields the database; only the browser's local reuse window goes
        away.
        """
        response = await call_next(request)

        # Hardening: block MIME-type sniffing on all API responses.
        response.headers.setdefault("X-Content-Type-Options", "nosniff")

        # X-Cache observability header (always emitted, even when the kill
        # switch is on, so monitoring can still see hit/miss ratios).
        cache_status = getattr(request.state, "cache_status", None)
        if cache_status is not None:
            response.headers["X-Cache"] = cache_status

        # ETag from the @cached decorator (304 responses already carry it;
        # this branch covers the 200 path where the decorator returned a
        # plain model and FastAPI serialized it).
        etag = getattr(request.state, "api_etag", None)
        if etag is not None and "etag" not in response.headers:
            response.headers["ETag"] = etag

        if not getattr(app.state, "api_cache_control_enabled", True):
            return response

        # Don't overwrite a Cache-Control header set explicitly by a handler
        # or by the @cached decorator's 304 Response.
        if "cache-control" in response.headers:
            return response

        method = request.method.upper()
        path = request.url.path

        if method in ("POST", "PUT", "DELETE", "PATCH"):
            response.headers["Cache-Control"] = "no-store"
        elif path.startswith("/health"):
            response.headers["Cache-Control"] = "no-store"
        elif path.startswith("/api/"):
            # Force revalidation: server-side cache invalidation can't reach
            # the browser's HTTP cache, so any max-age>0 would serve stale
            # data after a mutation. ETag/If-None-Match still gives us cheap
            # 304s on the hot path; the Redis cache layer still protects DB.
            response.headers["Cache-Control"] = "private, no-cache"

        return response

    # Include routers
    from meshcore_hub.api.routes import api_router

    app.include_router(api_router, prefix="/api/v1")

    # Include Prometheus metrics endpoint
    if metrics_enabled:
        from meshcore_hub.api.metrics import router as metrics_router

        app.include_router(metrics_router)

    # Health check endpoints
    @app.get("/health", tags=["Health"])
    def health() -> dict:
        """Basic health check."""
        return {"status": "healthy", "version": __version__}

    @app.get("/health/ready", tags=["Health"])
    def health_ready() -> JSONResponse:
        """Readiness check including database and Redis.

        Redis is required infrastructure: an unreachable backend flips the
        overall status to ``not_ready``. Returns 503 when not ready so
        Docker/Kubernetes readiness probes (which judge by HTTP status
        code) pull the instance from rotation.
        """
        try:
            db = get_db_manager()
            with db.session_scope() as session:
                session.execute(text("SELECT 1"))
            result: dict[str, str] = {"status": "ready", "database": "connected"}
        except Exception as e:
            result = {"status": "not_ready", "database": type(e).__name__}

        redis_cache = getattr(app.state, "redis_cache", None)
        if redis_cache is not None and redis_cache.ping():
            result["redis"] = "connected"
        else:
            result["redis"] = "unreachable"
            result["status"] = "not_ready"

        status_code = 200 if result.get("status") == "ready" else 503
        return JSONResponse(content=result, status_code=status_code)

    return app


def create_app_from_env() -> FastAPI:
    """Build the application purely from environment configuration.

    This factory is used when running multiple uvicorn workers: each forked
    worker re-imports and calls it with no arguments, so all configuration
    must come from the environment (CLI flags do not propagate to workers).
    It mirrors the resolution the ``api`` CLI command performs for its
    single-process path, drawing structured config from ``APISettings`` plus
    the few env vars the CLI handles directly (CORS / metrics).
    """
    import os

    from meshcore_hub.common.config import get_api_settings

    settings = get_api_settings()

    cors_env = os.environ.get("CORS_ORIGINS")
    cors_origins = [o.strip() for o in cors_env.split(",")] if cors_env else None

    def _env_bool(name: str, default: bool) -> bool:
        raw = os.environ.get(name)
        if raw is None:
            return default
        return raw.strip().lower() in ("1", "true", "yes", "on")

    metrics_enabled = _env_bool("METRICS_ENABLED", True)
    metrics_cache_ttl = int(os.environ.get("METRICS_CACHE_TTL", "60"))
    metrics_public = settings.metrics_public

    # mqtt_transport is an enum on the settings object; create_app wants a str.
    mqtt_transport = getattr(settings.mqtt_transport, "value", settings.mqtt_transport)

    return create_app(
        database_url=settings.effective_database_url,
        read_key=settings.api_read_key,
        admin_key=settings.api_admin_key,
        mqtt_host=settings.mqtt_host,
        mqtt_port=settings.mqtt_port,
        mqtt_username=settings.mqtt_username,
        mqtt_password=settings.mqtt_password,
        mqtt_prefix=settings.mqtt_prefix,
        mqtt_tls=settings.mqtt_tls,
        mqtt_transport=mqtt_transport,
        mqtt_ws_path=settings.mqtt_ws_path,
        cors_origins=cors_origins,
        metrics_enabled=metrics_enabled,
        metrics_cache_ttl=metrics_cache_ttl,
        metrics_public=metrics_public,
        redis_host=settings.redis_host,
        redis_port=settings.redis_port,
        redis_db=settings.redis_db,
        redis_password=settings.redis_password,
        redis_key_prefix=settings.redis_key_prefix,
        redis_cache_ttl=settings.redis_cache_ttl,
        redis_cache_ttl_dashboard=settings.redis_cache_ttl_dashboard,
        redis_cache_ttl_feeds=settings.redis_cache_ttl_feeds,
        feeds_enabled=settings.feeds_enabled,
        network_name=settings.network_name,
        web_public_url=settings.web_public_url,
        api_cache_control_enabled=settings.api_cache_control_enabled,
        spam_detection_enabled=settings.spam_detection_enabled,
        spam_score_threshold=settings.spam_score_threshold,
        oidc_role_admin=settings.oidc_role_admin,
        oidc_role_operator=settings.oidc_role_operator,
        oidc_role_member=settings.oidc_role_member,
    )
