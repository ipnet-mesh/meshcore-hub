"""FastAPI application for MeshCore Hub Web Dashboard (SPA)."""

import json
import logging
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Any, AsyncGenerator
from urllib.parse import quote, unquote
from zoneinfo import ZoneInfo

import httpx
from fastapi import FastAPI, Query, Request, Response
from fastapi.responses import JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.sessions import SessionMiddleware

from meshcore_hub import __version__
from meshcore_hub.collector.letsmesh_decoder import LetsMeshPacketDecoder
from meshcore_hub.common.i18n import load_locale, t
from meshcore_hub.common.schemas import RadioConfig
from meshcore_hub.web.middleware import (
    CacheControlMiddleware,
    SecurityHeadersMiddleware,
)
from meshcore_hub.web.oidc import (
    get_session_roles,
    get_session_user,
    init_oidc,
    oauth,
    strip_userinfo,
    validate_discovery,
)
from meshcore_hub.web.pages import PageLoader

logger = logging.getLogger(__name__)

# Directory paths
PACKAGE_DIR = Path(__file__).parent
TEMPLATES_DIR = PACKAGE_DIR / "templates"
STATIC_DIR = PACKAGE_DIR / "static"

# RFC 7230 §3.2.6 forbidden field-value characters: CTL (0x00-0x1F) excluding
# HTAB (0x09) and SP (0x20), plus DEL (0x7F). These must never appear in a
# forwarded header value or httpx rejects the request.
_ILLEGAL_HEADER_CHARS = (
    "".join(chr(c) for c in range(0x00, 0x20) if chr(c) not in "\t ") + "\x7f"
)


def _sanitize_header_value(value: str) -> str:
    """Sanitize a header value for RFC 7230 compliance.

    Strips leading/trailing OWS and removes any CTL/DEL characters that would
    cause httpx to reject the request. Emits debug logs when altering a value.
    """
    stripped = value.strip()
    if stripped != value:
        logger.debug("Stripped whitespace from header value %r -> %r", value, stripped)
    if any(c in _ILLEGAL_HEADER_CHARS for c in stripped):
        clean = "".join(c for c in stripped if c not in _ILLEGAL_HEADER_CHARS)
        logger.debug(
            "Dropped control chars from header value %r -> %r", stripped, clean
        )
        return clean
    return stripped


def _load_asset_manifest() -> dict[str, Any]:
    """Load the asset manifest from dist/assets.json.

    Supports both Vite-generated and legacy esbuild manifest formats.

    Returns:
        Manifest dict with entry names, vendor hashes, and locale version.
        Returns empty dict if manifest is missing or invalid.
    """
    manifest_path = STATIC_DIR / "dist" / "assets.json"
    if not manifest_path.exists():
        return {}
    try:
        data: dict[str, Any] = json.loads(manifest_path.read_text())
        return data
    except (OSError, json.JSONDecodeError):
        return {}


# Pagination bounds for web-tier aggregation fetches (e.g. /map/data).
# List endpoints cap `limit` at 500, so fetching "everything" requires
# following offset pages; MAP_MAX_PAGES is a safety valve against a
# misbehaving API that keeps reporting more data.
MAP_PAGE_SIZE = 500
MAP_MAX_PAGES = 40


async def _fetch_all_pages(
    client: httpx.AsyncClient,
    path: str,
    extra_params: dict[str, str | int] | None = None,
    page_size: int = MAP_PAGE_SIZE,
    max_pages: int = MAP_MAX_PAGES,
) -> tuple[list[dict[str, Any]], int | None, str | None]:
    """Fetch every item from a paginated list endpoint via offset paging.

    List endpoints cap ``limit`` at 500, so a single request only covers the
    first page (e.g. the 500 most recently seen nodes) and silently drops the
    rest. This helper follows ``offset``/``total`` until the collection is
    exhausted.

    Returns:
        ``(items, total, error)``. ``error`` is set only when the FIRST page
        fails; a failure on a later page logs a warning and returns the items
        collected so far. ``total`` is the API-reported total, or None when
        the responses omit it.
    """
    items: list[dict[str, Any]] = []
    total: int | None = None
    params: dict[str, str | int] = dict(extra_params or {})
    params["limit"] = page_size
    offset = 0

    for page in range(max_pages):
        params["offset"] = offset
        response = await client.get(path, params=params)
        if response.status_code != 200:
            if page == 0:
                return [], None, f"API returned status {response.status_code}"
            logger.warning(
                "Pagination of %s aborted at offset %d: API returned status %d "
                "(returning %d items collected so far)",
                path,
                offset,
                response.status_code,
                len(items),
            )
            break
        data = response.json()
        page_items = data.get("items", [])
        if not isinstance(page_items, list):
            break
        items.extend(page_items)
        reported_total = data.get("total")
        if isinstance(reported_total, int):
            total = reported_total
        if not page_items:
            break
        offset += len(page_items)
        if total is not None:
            if offset >= total:
                break
        elif len(page_items) < page_size:
            break
    else:
        logger.warning(
            "Pagination of %s capped at %d pages (%d items); result may be "
            "truncated",
            path,
            max_pages,
            len(items),
        )

    return items, total, None


# Per-endpoint, per-method role access mapping for the API proxy.
# Key: URL path prefix (after /api/), Value: {method -> allowed roles}.
# _OPEN = unconditional access (OIDC on or off, anonymous OK).
# _AUTHENTICATED = any logged-in user with a valid OIDC session (no specific role needed).
# Method not listed = denied. No prefix match = denied.
_OPEN: frozenset[str] = frozenset()
_AUTHENTICATED: frozenset[str] = frozenset({"__any_authenticated__"})


def _build_endpoint_access(
    role_admin: str,
    role_operator: str = "operator",
    role_member: str = "member",
) -> dict[str, dict[str, frozenset[str]]]:
    """Build the per-endpoint access mapping using configured role names.

    Uses three access levels:
      - _OPEN: unconditional access, anonymous OK.
      - _AUTHENTICATED: any logged-in OIDC user (regardless of roles).
      - Specific roles: requires OIDC with one of the listed roles.

    Args:
        role_admin: The IdP role name that grants admin access.
        role_operator: The IdP role name that grants operator access.
        role_member: The IdP role name that grants member access.

    Returns:
        Endpoint access mapping dict.
    """
    operator_admin = frozenset({role_admin, role_operator})
    return {
        "v1/nodes": {
            "GET": _OPEN,
        },
        "v1/nodes/": {
            "GET": _OPEN,
            "POST": operator_admin,
            "PUT": operator_admin,
            "DELETE": operator_admin,
        },
        "v1/user/profiles": {
            "GET": _OPEN,
        },
        "v1/messages": {
            "GET": _OPEN,
        },
        "v1/advertisements": {
            "GET": _OPEN,
        },
        "v1/packets": {
            "GET": _OPEN,
        },
        "v1/packet-groups": {
            "GET": _OPEN,
        },
        "v1/dashboard": {
            "GET": _OPEN,
        },
        "v1/trace-paths": {
            "GET": _OPEN,
        },
        "v1/telemetry": {
            "GET": _OPEN,
        },
        "v1/adoptions": {
            "POST": operator_admin,
            "DELETE": operator_admin,
        },
        "v1/user/profile": {
            "GET": _OPEN,
            "PUT": _AUTHENTICATED,
        },
        "v1/channels": {
            "GET": _OPEN,
            "POST": frozenset({role_admin}),
        },
        "v1/channels/": {
            "POST": frozenset({role_admin}),
            "PUT": frozenset({role_admin}),
            "DELETE": frozenset({role_admin}),
        },
        "v1/routes": {
            "GET": _OPEN,
            "POST": operator_admin,
        },
        "v1/routes/": {
            "GET": _OPEN,
            "PUT": operator_admin,
            "DELETE": operator_admin,
        },
        "v1/routes/preview": {
            "POST": _OPEN,
        },
        # Public feeds (RSS/Atom). GET-only; feeds are anonymous-pinned in
        # the API tier (identity headers are ignored there). Longest-prefix
        # matching covers the v1/feeds/channels/{idx}.* sub-paths.
        "v1/feeds": {
            "GET": _OPEN,
        },
    }


def check_api_access(
    path: str,
    method: str,
    oidc_enabled: bool,
    user_roles: frozenset[str],
    user_id: str | None = None,
    mapping: dict[str, dict[str, frozenset[str]]] | None = None,
) -> bool:
    """Check if user has required access for the given API path + method.

    Three access levels defined by the mapping value:
      - _OPEN (empty frozenset): unconditional access, anonymous OK.
      - _AUTHENTICATED (sentinel frozenset): any logged-in OIDC user.
      - Specific roles: requires OIDC enabled + user has at least one matching role.

    Longest prefix wins. Method must be explicitly listed.
    """
    if mapping is None:
        return False
    for prefix in sorted(mapping, key=len, reverse=True):
        if path.startswith(prefix):
            required = mapping[prefix].get(method)
            if required is None:
                return False
            if not required:
                return True  # _OPEN
            if required is _AUTHENTICATED:  # any logged-in user
                return oidc_enabled and bool(user_id)
            if not oidc_enabled:
                return False
            return bool(user_roles & required)
    return False


def _build_channel_labels() -> dict[str, str]:
    """Build UI channel labels from built-in + database channel keys."""
    decoder = LetsMeshPacketDecoder(channel_keys=[])
    labels = decoder.channel_labels_by_index()

    try:
        from meshcore_hub.common.config import get_collector_settings

        settings = get_collector_settings()
        from meshcore_hub.common.database import DatabaseManager

        db = DatabaseManager(settings.effective_database_url)
        try:
            from meshcore_hub.common.models.channel import Channel

            with db.session_scope() as session:
                channels = (
                    session.query(Channel).filter(Channel.enabled.is_(True)).all()
                )
                db_decoder = LetsMeshPacketDecoder(
                    channel_keys=[f"{ch.name}={ch.key_hex}" for ch in channels]
                )
                db_labels = db_decoder.channel_labels_by_index()
                labels.update(db_labels)
        finally:
            db.dispose()
    except Exception as e:
        logger.warning("Failed to load channel labels from database: %s", e)

    return {str(idx): label for idx, label in sorted(labels.items())}


def _resolve_logo(media_home: Path) -> tuple[str, bool, Path | None]:
    """Resolve logo URL and whether light-mode inversion should be applied.

    Returns:
        tuple of (logo_url, invert_in_light_mode, resolved_path)
    """
    custom_logo_candidates = (
        ("logo-invert.svg", "/media/images/logo-invert.svg", True),
        ("logo.svg", "/media/images/logo.svg", False),
    )
    for filename, url, invert_in_light_mode in custom_logo_candidates:
        path = media_home / "images" / filename
        if path.exists():
            cache_buster = int(path.stat().st_mtime)
            return f"{url}?v={cache_buster}", invert_in_light_mode, path

    # Default packaged logo is monochrome and needs darkening in light mode.
    return "/static/img/logo.svg", True, None


def _has_dot_segments(path: str) -> bool:
    """Whether a proxied path contains ``.``/``..`` segments in any encoding.

    httpx collapses dot segments when it builds the upstream URL, so a path
    containing them would not be the path the access check approved. Encoded
    and backslash forms are rejected too, so no later hop can reinterpret
    them.
    """
    while True:
        segments = path.replace("\\", "/").split("/")
        if any(segment in (".", "..") for segment in segments):
            return True
        decoded = unquote(path)
        if decoded == path:
            return False
        path = decoded


def _safe_next_url(next_url: str | None) -> str:
    """Return a post-login redirect target limited to paths on this site.

    Browsers treat ``//host`` and ``/\\host`` as other origins and ignore
    tabs/newlines while parsing, so those forms fall back to ``/`` too.
    """
    if (
        not next_url
        or not next_url.startswith("/")
        or next_url.startswith("//")
        or "\\" in next_url
        or any(ord(c) < 0x20 or ord(c) == 0x7F for c in next_url)
    ):
        return "/"
    return next_url


async def _proxy_api_request(request: Request, api_path: str) -> Response:
    """Proxy a request to the backend API at ``/api/{api_path}``.

    Shared by the ``/api/{path}`` proxy route and the public ``/feeds/{path}``
    alias (which rewrites to ``v1/feeds/{path}``), so the alias inherits
    maintenance-mode gating and access checks automatically.

    Forwards the conditional-request header (``If-None-Match``) so the API's
    ETag/304 machinery works end-to-end through the public origin (also for
    the SPA), and the ``X-Forwarded-Host``/``X-Forwarded-Proto`` headers so
    the API can build absolute URLs matching the public origin (feed item
    links).
    """
    if getattr(request.app.state, "system_maintenance", False):
        return JSONResponse(
            {"detail": "Site is in maintenance mode", "code": "MAINTENANCE"},
            status_code=503,
        )
    if _has_dot_segments(api_path):
        return JSONResponse(
            {"detail": "Invalid path", "code": "INVALID_PATH"},
            status_code=400,
        )
    oidc_enabled = getattr(request.app.state, "oidc_enabled", False)
    user_roles: frozenset[str] = frozenset()
    user_id: str | None = None
    user: dict[str, Any] | None = None
    roles_claim = getattr(request.app.state, "oidc_roles_claim", "roles")
    if oidc_enabled:
        user = get_session_user(request)
        user_id = user.get("sub") if user else None
        user_roles = frozenset(get_session_roles(request, roles_claim))
    if not check_api_access(
        api_path,
        request.method,
        oidc_enabled,
        user_roles,
        user_id=user_id,
        mapping=request.app.state.endpoint_access,
    ):
        return JSONResponse(
            {"detail": "Access denied", "code": "AUTH_REQUIRED"},
            status_code=403,
        )

    client: httpx.AsyncClient = request.app.state.http_client
    # Starlette has already percent-decoded the path. Re-encode it so decoded
    # delimiters ("?", "#") stay part of the path that was access-checked.
    url = "/api/" + quote(api_path, safe="/:@!$&'()*+,;=")

    # Forward query parameters. Use multi_items() (a list of (key, value)
    # tuples) rather than dict(...), which would collapse repeated keys to
    # the last value and drop all but one value of multi-valued filters such
    # as observed_by (?observed_by=A&observed_by=B).
    params = request.query_params.multi_items()

    # Forward body for write methods
    body = None
    if request.method in ("POST", "PUT", "PATCH"):
        body = await request.body()

    # Forward content-type header
    headers: dict[str, str] = {}
    if "content-type" in request.headers:
        headers["content-type"] = request.headers["content-type"]

    # Conditional requests + public origin: lets the API answer 304s
    # through the proxy and build absolute URLs (feed links) that match
    # the origin the visitor actually used. Forwarded headers sent by an
    # outer reverse proxy are passed through; otherwise they are
    # synthesized from this request's own Host/scheme so the API never
    # falls back to its internal service URL (e.g. http://api:8000).
    if "if-none-match" in request.headers:
        headers["if-none-match"] = request.headers["if-none-match"]
    forwarded_host = request.headers.get("x-forwarded-host") or request.headers.get(
        "host"
    )
    if forwarded_host:
        headers["x-forwarded-host"] = forwarded_host
    headers["x-forwarded-proto"] = (
        request.headers.get("x-forwarded-proto") or request.url.scheme
    )

    # Inject authenticated user identity when OIDC is enabled
    if oidc_enabled and user and user.get("sub"):
        headers["X-User-Id"] = user["sub"]
        if user.get("name"):
            sanitized = _sanitize_header_value(user["name"])
            if sanitized:
                headers["X-User-Name"] = sanitized
        roles = get_session_roles(request, roles_claim)
        if roles:
            headers["X-User-Roles"] = ",".join(roles)

    try:
        response = await client.request(
            method=request.method,
            url=url,
            params=params,
            content=body,
            headers=headers,
        )

        # Filter response headers (remove hop-by-hop headers)
        resp_headers: dict[str, str] = {}
        for k, v in response.headers.items():
            if k.lower() not in (
                "transfer-encoding",
                "connection",
                "keep-alive",
                "content-encoding",
            ):
                resp_headers[k] = v

        if (
            response.status_code < 300
            and api_path.startswith("v1/channels")
            and request.method in ("POST", "PUT", "DELETE")
        ):
            request.app.state.channel_labels = _build_channel_labels()

        return Response(
            content=response.content,
            status_code=response.status_code,
            headers=resp_headers,
        )
    except httpx.ConnectError:
        return JSONResponse(
            {"detail": "API server unavailable"},
            status_code=502,
        )
    except Exception as e:
        logger.error(f"API proxy error: {e}")
        return JSONResponse(
            {"detail": "API proxy error"},
            status_code=502,
        )


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Application lifespan handler."""
    # Create HTTP client for API calls
    api_url = getattr(app.state, "api_url", "http://localhost:8000")
    api_key = getattr(app.state, "api_key", None)

    headers = {}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    app.state.http_client = httpx.AsyncClient(
        base_url=api_url,
        headers=headers,
        timeout=30.0,
    )

    if getattr(app.state, "oidc_enabled", False):
        ok = await validate_discovery()
        if not ok:
            logger.warning(
                "OIDC discovery failed — login will not work until IdP is reachable"
            )

    logger.info(f"Web dashboard started, API URL: {api_url}")

    yield

    # Cleanup
    await app.state.http_client.aclose()
    logger.info("Web dashboard stopped")


def _build_feed_links(app: FastAPI) -> list[dict[str, str]]:
    """Autodiscovery ``<link rel="alternate">`` tags for the SPA shell head.

    Gating policy (FR-8): the feed *endpoints* gate on FEATURE_FEEDS only,
    but the autodiscovery links additionally gate per feed — a disabled UI
    page (e.g. FEATURE_MESSAGES=false) doesn't advertise a feed for itself.
    Per-channel feeds have no fixed URL list and are discovered from the
    channels page, so they are not linked here.
    """
    features = app.state.features
    if not features.get("feeds", True):
        return []
    network_name = getattr(app.state, "network_name", "MeshCore Network")
    feeds = (
        ("messages", "Public Messages", "/feeds/messages"),
        ("advertisements", "Node Adverts", "/feeds/adverts"),
        ("nodes", "New Nodes", "/feeds/nodes"),
    )
    links: list[dict[str, str]] = []
    for feature, label, feed_path in feeds:
        if not features.get(feature, True):
            continue
        links.append(
            {
                "type": "application/rss+xml",
                "title": f"{network_name} — {label} (RSS)",
                "href": f"{feed_path}.xml",
            }
        )
        links.append(
            {
                "type": "application/atom+xml",
                "title": f"{network_name} — {label} (Atom)",
                "href": f"{feed_path}.atom",
            }
        )
    return links


def _build_config_json(app: FastAPI, request: Request) -> str:
    """Build the JSON config object to embed in the SPA shell.

    Args:
        app: The FastAPI application instance.
        request: The current HTTP request.

    Returns:
        JSON string with app configuration.
    """
    radio_config = RadioConfig(
        profile=app.state.network_radio_profile,
        frequency=app.state.network_radio_frequency,
        bandwidth=app.state.network_radio_bandwidth,
        spreading_factor=app.state.network_radio_spreading_factor,
        coding_rate=app.state.network_radio_coding_rate,
        tx_power=app.state.network_radio_tx_power,
    )
    radio_config_dict = radio_config.format_for_display()

    # Get feature flags
    features = app.state.features

    # Get custom pages for navigation (empty when pages feature is disabled)
    page_loader = app.state.page_loader
    custom_pages = (
        [
            {
                "slug": p.slug,
                "title": p.title,
                "url": p.url,
                "menu_order": p.menu_order,
            }
            for p in page_loader.get_menu_pages()
        ]
        if features.get("pages", True)
        else []
    )

    config = {
        "network_name": app.state.network_name,
        "network_city": app.state.network_city,
        "network_country": app.state.network_country,
        "network_radio_config": radio_config_dict,
        "network_contact_email": app.state.network_contact_email,
        "network_contact_discord": app.state.network_contact_discord,
        "network_contact_github": app.state.network_contact_github,
        "network_contact_youtube": app.state.network_contact_youtube,
        "network_welcome_text": app.state.network_welcome_text,
        "features": features,
        "custom_pages": custom_pages,
        "logo_url": app.state.logo_url,
        "version": __version__,
        "timezone": app.state.timezone_abbr,
        "timezone_iana": app.state.timezone,
        "default_theme": app.state.web_theme,
        "locale": app.state.web_locale,
        "datetime_locale": app.state.web_datetime_locale,
        "auto_refresh_seconds": app.state.auto_refresh_seconds,
        "channel_labels": app.state.channel_labels,
        "logo_invert_light": app.state.logo_invert_light,
        "debug": app.state.web_debug,
        "locale_version": getattr(app.state, "locale_version", ""),
        "system_maintenance": app.state.system_maintenance,
        "spam_score_threshold": app.state.spam_score_threshold,
        "system_announcement": app.state.system_announcement,
        "network_announcement": app.state.network_announcement,
    }

    role_names = {
        "admin": app.state.oidc_role_admin,
        "operator": app.state.oidc_role_operator,
        "member": app.state.oidc_role_member,
        "test": app.state.oidc_role_test,
    }

    if getattr(app.state, "oidc_enabled", False):
        user = get_session_user(request)
        roles = get_session_roles(request, app.state.oidc_roles_claim)
        config.update(
            oidc_enabled=True,
            user=user,
            roles=roles,
            role_names=role_names,
        )
    else:
        config.update(
            oidc_enabled=False,
            user=None,
            roles=[],
            role_names=role_names,
        )

    # Escape "</script>" sequences to prevent XSS breakout from the
    # <script> block where this JSON is embedded via |safe in the
    # Jinja2 template.  "<\/" is valid JSON per the spec and parsed
    # correctly by JavaScript's JSON.parse().
    return json.dumps(config).replace("</", "<\\/")


def create_app(
    api_url: str | None = None,
    api_key: str | None = None,
    network_name: str | None = None,
    network_city: str | None = None,
    network_country: str | None = None,
    network_radio_profile: str | None = None,
    network_radio_frequency: float | None = None,
    network_radio_bandwidth: float | None = None,
    network_radio_spreading_factor: int | None = None,
    network_radio_coding_rate: int | None = None,
    network_radio_tx_power: float | None = None,
    network_contact_email: str | None = None,
    network_contact_discord: str | None = None,
    network_contact_github: str | None = None,
    network_contact_youtube: str | None = None,
    network_welcome_text: str | None = None,
    network_announcement: str | None = None,
    system_announcement: str | None = None,
    system_maintenance: bool | None = None,
    features: dict[str, bool] | None = None,
) -> FastAPI:
    """Create and configure the web dashboard application.

    When called without arguments (e.g., in reload mode), settings are loaded
    from environment variables via the WebSettings class.

    Args:
        api_url: Base URL of the MeshCore Hub API
        api_key: API key for authentication
        network_name: Display name for the network
        network_city: City where the network is located
        network_country: Country where the network is located
        network_radio_profile: Radio profile name
        network_radio_frequency: Radio frequency in MHz
        network_radio_bandwidth: Radio bandwidth in kHz
        network_radio_spreading_factor: Radio spreading factor
        network_radio_coding_rate: Radio coding rate
        network_radio_tx_power: Radio TX power in dBm
        network_contact_email: Contact email address
        network_contact_discord: Discord invite/server info
        network_contact_github: GitHub repository URL
        network_contact_youtube: YouTube channel URL
        network_welcome_text: Welcome text for homepage
        network_announcement: Markdown announcement text for flash banner
        system_announcement: Markdown text for the non-dismissable system banner
        system_maintenance: Enable maintenance mode (disables functionality)
        features: Feature flags dict (default: all enabled from settings)

    Returns:
        Configured FastAPI application

    When OIDC is enabled via environment variables (OIDC_ENABLED=true),
    the app adds SessionMiddleware and registers auth routes (/auth/login,
    /auth/callback, /auth/logout, /auth/user). Write methods through the
    API proxy require admin session when OIDC is enabled.
    """
    # Load settings from environment if not provided
    from meshcore_hub.common.config import get_web_settings

    settings = get_web_settings()

    app = FastAPI(
        title="MeshCore Hub Dashboard",
        description="Web dashboard for MeshCore network visualization",
        version=__version__,
        lifespan=lifespan,
        docs_url=None,  # Disable docs for web app
        redoc_url=None,
    )

    # Add cache control headers based on resource type
    app.add_middleware(CacheControlMiddleware)
    # Security headers + nonce-based CSP (kill switch via WEB_SECURITY_HEADERS)
    app.add_middleware(
        SecurityHeadersMiddleware,
        enabled=settings.web_security_headers,
        csp_extra=settings.web_csp_extra,
    )

    # OIDC / session middleware
    if settings.oidc_enabled:
        if not settings.oidc_session_secret:
            raise RuntimeError(
                "OIDC_SESSION_SECRET must be set when OIDC is enabled "
                "(OIDC_ENABLED=true). Generate one with: "
                'python -c "import secrets; print(secrets.token_urlsafe(48))"'
            )
        app.add_middleware(
            SessionMiddleware,
            secret_key=settings.oidc_session_secret,
            session_cookie="meshcore-session",
            max_age=settings.oidc_session_max_age,
            same_site="lax",
            https_only=settings.oidc_cookie_secure,
        )
        init_oidc(
            client_id=settings.oidc_client_id or "",
            client_secret=settings.oidc_client_secret or "",
            discovery_url=settings.oidc_discovery_url or "",
            scopes=settings.oidc_scopes,
        )
        app.state.oidc_enabled = True
        app.state.oidc_client_id = settings.oidc_client_id
        app.state.oidc_redirect_uri = settings.oidc_redirect_uri
        app.state.oidc_post_logout_redirect_uri = settings.oidc_post_logout_redirect_uri
        app.state.oidc_roles_claim = settings.oidc_roles_claim
        app.state.oidc_role_admin = settings.oidc_role_admin
        app.state.oidc_role_operator = settings.oidc_role_operator
        app.state.oidc_role_member = settings.oidc_role_member
        app.state.oidc_role_test = settings.oidc_role_test
    else:
        app.state.oidc_enabled = False
        app.state.oidc_role_admin = settings.oidc_role_admin
        app.state.oidc_role_operator = settings.oidc_role_operator
        app.state.oidc_role_member = settings.oidc_role_member
        app.state.oidc_role_test = settings.oidc_role_test

    app.state.endpoint_access = _build_endpoint_access(
        role_admin=settings.oidc_role_admin,
        role_operator=settings.oidc_role_operator,
        role_member=settings.oidc_role_member,
    )

    # Load i18n translations
    app.state.web_locale = settings.web_locale or "en"
    app.state.web_datetime_locale = settings.web_datetime_locale or "en-US"
    load_locale(app.state.web_locale)

    # Auto-refresh interval
    app.state.auto_refresh_seconds = settings.web_auto_refresh_seconds
    app.state.web_debug = settings.web_debug
    app.state.channel_labels = _build_channel_labels()

    # Store configuration in app state (use args if provided, else settings)
    app.state.web_theme = (
        settings.web_theme if settings.web_theme in ("dark", "light") else "dark"
    )
    app.state.api_url = api_url or settings.api_base_url
    app.state.api_key = api_key or settings.api_key
    app.state.network_name = network_name or settings.network_name
    app.state.network_city = network_city or settings.network_city
    app.state.network_country = network_country or settings.network_country
    app.state.network_radio_profile = (
        network_radio_profile or settings.network_radio_profile
    )
    app.state.network_radio_frequency = (
        network_radio_frequency
        if network_radio_frequency is not None
        else settings.network_radio_frequency
    )
    app.state.network_radio_bandwidth = (
        network_radio_bandwidth
        if network_radio_bandwidth is not None
        else settings.network_radio_bandwidth
    )
    app.state.network_radio_spreading_factor = (
        network_radio_spreading_factor
        if network_radio_spreading_factor is not None
        else settings.network_radio_spreading_factor
    )
    app.state.network_radio_coding_rate = (
        network_radio_coding_rate
        if network_radio_coding_rate is not None
        else settings.network_radio_coding_rate
    )
    app.state.network_radio_tx_power = (
        network_radio_tx_power
        if network_radio_tx_power is not None
        else settings.network_radio_tx_power
    )
    app.state.network_contact_email = (
        network_contact_email or settings.network_contact_email
    )
    app.state.network_contact_discord = (
        network_contact_discord or settings.network_contact_discord
    )
    app.state.network_contact_github = (
        network_contact_github or settings.network_contact_github
    )
    app.state.network_contact_youtube = (
        network_contact_youtube or settings.network_contact_youtube
    )
    app.state.network_welcome_text = (
        network_welcome_text or settings.network_welcome_text
    )
    raw_announcement = (
        network_announcement
        if network_announcement is not None
        else settings.network_announcement
    )
    app.state.network_announcement = (
        raw_announcement.strip() if raw_announcement else None
    )

    raw_system_announcement = (
        system_announcement
        if system_announcement is not None
        else settings.system_announcement
    )
    app.state.system_announcement = (
        raw_system_announcement.strip() if raw_system_announcement else None
    )

    app.state.system_maintenance = (
        system_maintenance
        if system_maintenance is not None
        else settings.system_maintenance
    )

    # Threshold the SPA uses to badge a row as likely spam. Must match the API's
    # SPAM_SCORE_THRESHOLD so a row is badged exactly when the API would hide it;
    # otherwise rows scored between the two thresholds appear flagged but are
    # never hidden by the "show potential spam" toggle.
    app.state.spam_score_threshold = settings.spam_score_threshold

    # Store feature flags with automatic dependencies:
    # - Dashboard requires at least one of nodes/advertisements/messages
    # - Map requires nodes (map displays node locations)
    # - Members requires OIDC to be enabled
    effective_features = features if features is not None else settings.features
    overrides: dict[str, bool] = {}
    has_dashboard_content = (
        effective_features.get("nodes", True)
        or effective_features.get("advertisements", True)
        or effective_features.get("messages", True)
    )
    if not has_dashboard_content:
        overrides["dashboard"] = False
    if not effective_features.get("nodes", True):
        overrides["map"] = False
    if not settings.oidc_enabled:
        overrides["members"] = False
    if overrides:
        effective_features = {**effective_features, **overrides}
    # Maintenance mode disables every feature so the server-rendered nav
    # collapses to just the static Home link and no API-backed page is exposed.
    if app.state.system_maintenance:
        effective_features = dict.fromkeys(effective_features, False)
    app.state.features = effective_features

    # Set up templates (for SPA shell only)
    templates = Jinja2Templates(directory=str(TEMPLATES_DIR))
    templates.env.trim_blocks = True
    templates.env.lstrip_blocks = True
    templates.env.globals["t"] = t
    app.state.templates = templates

    # --- Error handlers ---
    def _is_api_request(request: Request) -> bool:
        return request.url.path.startswith("/api/")

    def _render_error_html(
        request: Request, status_code: int, message: str, detail: str = ""
    ) -> Response:
        tmpl: Jinja2Templates = request.app.state.templates
        return tmpl.TemplateResponse(
            request,
            "error.html",
            {
                "status_code": status_code,
                "message": message,
                "detail": detail,
                "theme": getattr(request.app.state, "web_theme", "dark"),
                "network_name": getattr(
                    request.app.state, "network_name", "MeshCore Hub"
                ),
                "version": __version__,
            },
            status_code=status_code,
        )

    @app.exception_handler(StarletteHTTPException)
    async def http_exception_handler(
        request: Request, exc: StarletteHTTPException
    ) -> Response:
        if _is_api_request(request):
            return JSONResponse(
                {"detail": exc.detail},
                status_code=exc.status_code,
            )
        message_map = {
            404: "Page not found",
            405: "Method not allowed",
        }
        return _render_error_html(
            request,
            exc.status_code,
            message_map.get(exc.status_code, "Something went wrong"),
            str(exc.detail) if exc.detail else "",
        )

    @app.exception_handler(Exception)
    async def generic_exception_handler(request: Request, exc: Exception) -> Response:
        logger.exception("Unhandled exception on %s: %s", request.url.path, exc)
        if _is_api_request(request):
            return JSONResponse(
                {"detail": "Internal server error"},
                status_code=500,
            )
        return _render_error_html(
            request,
            500,
            "Internal server error",
            "",
        )

    # Compute timezone
    app.state.timezone = settings.tz
    try:
        tz = ZoneInfo(settings.tz)
        app.state.timezone_abbr = datetime.now(tz).strftime("%Z")
    except Exception:
        app.state.timezone_abbr = "UTC"

    # Initialize page loader for custom markdown pages
    page_loader = PageLoader(settings.effective_pages_home)
    page_loader.load_pages()
    app.state.page_loader = page_loader

    # Load asset manifest for cache-busted filenames (Vite or legacy esbuild)
    manifest = _load_asset_manifest()
    app.state.asset_manifest = manifest
    app.state.asset_app_js = manifest.get("app.js", "")
    app.state.asset_app_css = manifest.get("app.css", "")
    app.state.vendor_hashes = manifest.get("vendor", {})
    app.state.locale_version = manifest.get("locale_version", "")

    # Check for custom logo and store media path
    media_home = Path(settings.effective_media_home)
    logo_url, logo_invert_light, logo_path = _resolve_logo(media_home)
    app.state.logo_url = logo_url
    app.state.logo_invert_light = logo_invert_light
    if logo_path is not None:
        logger.info("Using custom logo from %s", logo_path)

    # Mount static files
    if STATIC_DIR.exists():
        app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

    # Mount custom media files if directory exists
    if media_home.exists() and media_home.is_dir():
        app.mount("/media", StaticFiles(directory=str(media_home)), name="media")

    # --- API Proxy ---
    @app.api_route(
        "/api/{path:path}",
        methods=["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
        tags=["API Proxy"],
    )
    async def api_proxy(request: Request, path: str) -> Response:
        """Proxy API requests to the backend API server."""
        return await _proxy_api_request(request, path)

    # --- Public Feeds Alias ---
    @app.get("/feeds/{path:path}", tags=["Feeds"])
    async def feeds_alias(request: Request, path: str) -> Response:
        """Serve clean public feed URLs (e.g. /feeds/messages.xml).

        Delegates to the shared proxy helper against ``v1/feeds/{path}``,
        so maintenance-mode 503 gating and the endpoint access map apply
        exactly as for the API proxy. 404s when feeds are disabled (FR-7).
        """
        if not request.app.state.features.get("feeds", True):
            return JSONResponse(
                {"detail": "Feeds feature is disabled"}, status_code=404
            )
        return await _proxy_api_request(request, f"v1/feeds/{path}")

    # --- Map Data Endpoint (server-side aggregation) ---
    @app.get("/map/data", tags=["Map"])
    async def map_data(
        request: Request,
        adopted_by: str | None = Query(
            None, description="Filter by adopting user profile UUID"
        ),
    ) -> JSONResponse:
        """Return node location data as JSON for the map."""
        if not request.app.state.features.get("map", True):
            return JSONResponse({"detail": "Map feature is disabled"}, status_code=404)

        # Resolve the viewer's identity/roles exactly like the API proxy so
        # the per-endpoint access mapping applies to this server-side
        # profiles fetch too. Without this, /map/data would leak profile
        # data to viewers the proxy would deny at /api/v1/user/profiles.
        oidc_enabled = getattr(request.app.state, "oidc_enabled", False)
        viewer_user_id: str | None = None
        viewer_roles: frozenset[str] = frozenset()
        if oidc_enabled:
            user = get_session_user(request)
            viewer_user_id = user.get("sub") if user else None
            roles_claim = getattr(request.app.state, "oidc_roles_claim", "roles")
            viewer_roles = frozenset(get_session_roles(request, roles_claim))
        profiles_allowed = check_api_access(
            "v1/user/profiles",
            "GET",
            oidc_enabled,
            viewer_roles,
            user_id=viewer_user_id,
            mapping=request.app.state.endpoint_access,
        )

        nodes_with_location: list[dict[str, Any]] = []
        profiles_by_id: dict[str, dict[str, Any]] = {}
        error: str | None = None
        total_nodes = 0
        nodes_with_coords = 0

        try:
            if profiles_allowed:
                profile_items, _, _ = await _fetch_all_pages(
                    request.app.state.http_client, "/api/v1/user/profiles"
                )
                for profile in profile_items:
                    profiles_by_id[profile["id"]] = {
                        "id": profile.get("id"),
                        "name": profile.get("name"),
                        "callsign": profile.get("callsign"),
                        "roles": profile.get("roles", []),
                    }

            # Fetch all nodes from the API, following pagination. The API caps
            # limit at 500 and sorts last_seen desc, so a single request only
            # covered the 500 most recently seen nodes and silently hid
            # stale/offline nodes — including adopted infrastructure — from
            # the unfiltered map.
            nodes_params: dict[str, str | int] = {}
            if adopted_by:
                nodes_params["adopted_by"] = adopted_by
            nodes, nodes_total, fetch_error = await _fetch_all_pages(
                request.app.state.http_client, "/api/v1/nodes", nodes_params
            )
            if fetch_error is not None:
                error = fetch_error
            else:
                total_nodes = (
                    nodes_total if isinstance(nodes_total, int) else len(nodes)
                )

                for node in nodes:
                    tags = node.get("tags", [])
                    tag_lat = None
                    tag_lon = None
                    friendly_name = None
                    role = None

                    for tag in tags:
                        key = tag.get("key")
                        if key == "lat":
                            try:
                                tag_lat = float(tag.get("value"))
                            except (ValueError, TypeError):
                                pass
                        elif key == "lon":
                            try:
                                tag_lon = float(tag.get("value"))
                            except (ValueError, TypeError):
                                pass
                        elif key == "friendly_name":
                            friendly_name = tag.get("value")
                        elif key == "role":
                            role = tag.get("value")

                    lat = tag_lat if tag_lat is not None else node.get("lat")
                    lon = tag_lon if tag_lon is not None else node.get("lon")

                    if lat is None or lon is None:
                        continue
                    if lat == 0.0 and lon == 0.0:
                        continue

                    nodes_with_coords += 1
                    display_name = (
                        friendly_name
                        or node.get("name")
                        or node.get("public_key", "")[:12]
                    )
                    public_key = node.get("public_key")

                    adopted_info = node.get("adopted_by")
                    owner = None
                    if adopted_info:
                        owner = {
                            "name": adopted_info.get("name"),
                            "callsign": adopted_info.get("callsign"),
                        }

                    nodes_with_location.append(
                        {
                            "public_key": public_key,
                            "name": display_name,
                            "adv_type": node.get("adv_type"),
                            "lat": lat,
                            "lon": lon,
                            "last_seen": node.get("last_seen"),
                            "role": role,
                            "is_adopted": adopted_info is not None,
                            "owner": owner,
                        }
                    )

        except Exception as e:
            error = str(e)
            logger.warning(f"Failed to fetch nodes for map: {e}")

        adopted_nodes = [n for n in nodes_with_location if n.get("is_adopted")]
        adopted_count = len(adopted_nodes)

        center_lat = 0.0
        center_lon = 0.0
        if nodes_with_location:
            center_lat = sum(n["lat"] for n in nodes_with_location) / len(
                nodes_with_location
            )
            center_lon = sum(n["lon"] for n in nodes_with_location) / len(
                nodes_with_location
            )

        adopted_center: dict[str, float] | None = None
        if adopted_nodes:
            adopted_center = {
                "lat": sum(n["lat"] for n in adopted_nodes) / len(adopted_nodes),
                "lon": sum(n["lon"] for n in adopted_nodes) / len(adopted_nodes),
            }

        response = JSONResponse(
            {
                "nodes": nodes_with_location,
                "profiles": list(profiles_by_id.values()),
                "center": {"lat": center_lat, "lon": center_lon},
                "adopted_center": adopted_center,
                "debug": {
                    "total_nodes": total_nodes,
                    "nodes_with_coords": nodes_with_coords,
                    "adopted_nodes": adopted_count,
                    "error": error,
                },
            }
        )
        # With OIDC enabled the payload can vary by viewer (profiles are
        # access-gated), so shared caches must not store it. The middleware
        # honors an explicitly preset Cache-Control header.
        if oidc_enabled:
            response.headers["cache-control"] = "private, max-age=300"
        return response

    # --- Custom Pages API ---
    @app.get("/spa/pages/{slug}", tags=["SPA"])
    async def get_custom_page(request: Request, slug: str) -> JSONResponse:
        """Get a custom page by slug."""
        if not request.app.state.features.get("pages", True):
            return JSONResponse(
                {"detail": "Pages feature is disabled"}, status_code=404
            )
        page_loader = request.app.state.page_loader
        page = page_loader.get_page(slug)
        if not page:
            return JSONResponse({"detail": "Page not found"}, status_code=404)
        return JSONResponse(
            {
                "slug": page.slug,
                "title": page.title,
                "content_markdown": page.content_markdown,
            }
        )

    # --- Health Endpoints ---
    @app.get("/health", tags=["Health"])
    async def health() -> dict:
        """Basic health check."""
        return {"status": "healthy", "version": __version__}

    @app.get("/health/ready", tags=["Health"])
    async def health_ready(request: Request) -> JSONResponse:
        """Readiness check including API connectivity.

        Returns 503 when not ready so Docker/Kubernetes readiness probes
        (which judge by HTTP status code) pull the instance from rotation.
        """
        try:
            response = await request.app.state.http_client.get("/health")
            if response.status_code == 200:
                return JSONResponse({"status": "ready", "api": "connected"})
            return JSONResponse(
                {"status": "not_ready", "api": f"status {response.status_code}"},
                status_code=503,
            )
        except Exception as e:
            return JSONResponse(
                {"status": "not_ready", "api": type(e).__name__},
                status_code=503,
            )

    # --- SEO Endpoints ---
    def _get_https_base_url(request: Request) -> str:
        """Get base URL, ensuring HTTPS is used for public-facing URLs."""
        base_url = str(request.base_url).rstrip("/")
        if base_url.startswith("http://"):
            base_url = "https://" + base_url[7:]
        return base_url

    @app.get("/robots.txt", response_class=PlainTextResponse)
    async def robots_txt(request: Request) -> str:
        """Serve robots.txt."""
        base_url = _get_https_base_url(request)
        features = request.app.state.features

        # Always disallow message and node detail pages
        disallow_lines = [
            "Disallow: /messages",
            "Disallow: /nodes/",
        ]

        # Add disallow for disabled features
        feature_paths = {
            "dashboard": "/dashboard",
            "nodes": "/nodes",
            "advertisements": "/advertisements",
            "map": "/map",
            "members": "/members",
            "pages": "/pages",
        }
        for feature, path in feature_paths.items():
            if not features.get(feature, True):
                line = f"Disallow: {path}"
                if line not in disallow_lines:
                    disallow_lines.append(line)

        disallow_block = "\n".join(disallow_lines)
        return f"User-agent: *\n{disallow_block}\n\nSitemap: {base_url}/sitemap.xml\n"

    @app.get("/sitemap.xml")
    async def sitemap_xml(request: Request) -> Response:
        """Generate dynamic sitemap."""
        base_url = _get_https_base_url(request)
        features = request.app.state.features

        # Home is always included; other pages depend on feature flags
        all_static_pages = [
            ("", "daily", "1.0", None),
            ("/dashboard", "hourly", "0.9", "dashboard"),
            ("/nodes", "hourly", "0.9", "nodes"),
            ("/advertisements", "hourly", "0.8", "advertisements"),
            ("/channels", "daily", "0.7", "channels"),
            ("/map", "daily", "0.7", "map"),
            ("/members", "weekly", "0.6", "members"),
        ]

        static_pages = [
            (path, freq, prio)
            for path, freq, prio, feature in all_static_pages
            if feature is None or features.get(feature, True)
        ]

        urls = []
        for path, changefreq, priority in static_pages:
            urls.append(
                f"  <url>\n"
                f"    <loc>{base_url}{path}</loc>\n"
                f"    <changefreq>{changefreq}</changefreq>\n"
                f"    <priority>{priority}</priority>\n"
                f"  </url>"
            )

        if features.get("pages", True):
            page_loader = request.app.state.page_loader
            for page in page_loader.get_menu_pages():
                urls.append(
                    f"  <url>\n"
                    f"    <loc>{base_url}{page.url}</loc>\n"
                    f"    <changefreq>weekly</changefreq>\n"
                    f"    <priority>0.6</priority>\n"
                    f"  </url>"
                )

        xml = (
            '<?xml version="1.0" encoding="UTF-8"?>\n'
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
            + "\n".join(urls)
            + "\n</urlset>"
        )

        return Response(content=xml, media_type="application/xml")

    # --- Auth Routes (OIDC) ---
    @app.get("/auth/login", tags=["Auth"])
    async def auth_login(request: Request) -> Response:
        """Initiate OIDC login flow."""
        if not request.app.state.oidc_enabled:
            return JSONResponse({"detail": "OIDC not enabled"}, status_code=400)
        request.session["next"] = _safe_next_url(request.query_params.get("next"))
        redirect_uri = getattr(request.app.state, "oidc_redirect_uri", None) or str(
            request.url_for("auth_callback")
        )
        response: Response = await oauth.oidc.authorize_redirect(request, redirect_uri)
        return response

    @app.get("/auth/callback", tags=["Auth"], name="auth_callback")
    async def auth_callback(request: Request) -> Response:
        """Handle OIDC callback and store user in session."""
        if not request.app.state.oidc_enabled:
            return JSONResponse({"detail": "OIDC not enabled"}, status_code=400)
        token = await oauth.oidc.authorize_access_token(request)
        logger.info(
            "OIDC callback: token keys=%s, granted scope=%s",
            list(token.keys()),
            token.get("scope"),
        )

        userinfo = token.get("userinfo") or {}

        if not userinfo.get("name") and not userinfo.get("email"):
            try:
                userinfo = await oauth.oidc.userinfo(token=token)
            except Exception:
                logger.exception(
                    "OIDC userinfo fetch failed, using ID token claims only"
                )
        roles_claim = request.app.state.oidc_roles_claim
        session_user = strip_userinfo(userinfo, roles_claim)

        request.session["user"] = session_user
        request.session["id_token"] = token.get("id_token")

        try:
            profile_headers: dict[str, str] = {
                "X-User-Id": session_user.get("sub", ""),
                "X-User-Roles": ",".join(get_session_roles(request, roles_claim)),
            }
            if session_user.get("name"):
                sanitized = _sanitize_header_value(session_user["name"])
                if sanitized:
                    profile_headers["X-User-Name"] = sanitized
            await request.app.state.http_client.get(
                "/api/v1/user/profile/me", headers=profile_headers
            )
        except Exception:
            logger.exception("Failed to ensure user profile exists")

        next_url = _safe_next_url(request.session.pop("next", None))
        from starlette.responses import RedirectResponse

        return RedirectResponse(url=next_url)

    @app.get("/auth/logout", tags=["Auth"])
    async def auth_logout(request: Request) -> Response:
        """Clear session and redirect to IdP end_session_endpoint."""
        if not request.app.state.oidc_enabled:
            return JSONResponse({"detail": "OIDC not enabled"}, status_code=400)
        from starlette.responses import RedirectResponse

        id_token_hint = request.session.get("id_token")
        client_id = request.app.state.oidc_client_id

        post_logout_uri = request.app.state.oidc_post_logout_redirect_uri
        if not post_logout_uri:
            redirect_uri = getattr(request.app.state, "oidc_redirect_uri", None)
            if redirect_uri:
                base = redirect_uri.rsplit("/auth/callback", 1)[0]
                post_logout_uri = base.rstrip("/") + "/"
            else:
                post_logout_uri = str(request.base_url).rstrip("/")

        logger.info(
            "OIDC logout: client_id=%s, id_token_hint=%s, post_logout_redirect_uri=%s",
            client_id,
            "present" if id_token_hint else "MISSING",
            post_logout_uri,
        )

        try:
            response: Response = await oauth.oidc.logout_redirect(
                request,
                post_logout_redirect_uri=post_logout_uri,
                id_token_hint=id_token_hint,
                client_id=client_id,
            )
        except Exception:
            logger.exception("OIDC logout_redirect failed, redirecting to /")
            response = RedirectResponse(url="/")

        request.session.clear()
        return response

    @app.get("/auth/user", tags=["Auth"])
    async def auth_user(request: Request) -> JSONResponse:
        """Return current user JSON or 401 when not logged in."""
        if not request.app.state.oidc_enabled:
            return JSONResponse({"detail": "OIDC not enabled"}, status_code=400)
        user = get_session_user(request)
        if not user:
            return JSONResponse({"detail": "Not authenticated"}, status_code=401)
        roles = get_session_roles(
            request,
            request.app.state.oidc_roles_claim,
        )
        return JSONResponse({"user": user, "roles": roles})

    # --- SPA Catch-All (MUST be last) ---
    @app.api_route("/{path:path}", methods=["GET"], tags=["SPA"], response_model=None)
    async def spa_catchall(request: Request, path: str = "") -> Response:
        """Serve the SPA shell for all non-API routes.

        The shell is pure bootstrap: SEO <head>, theme-init, the embedded
        ``__APP_CONFIG__`` JSON, and the Vite bundle mount point. All visual
        UI (navbar, banners, pages, footer) is rendered client-side by React
        from ``__APP_CONFIG__``.
        """
        templates_inst: Jinja2Templates = request.app.state.templates
        config_json = _build_config_json(request.app, request)

        return templates_inst.TemplateResponse(
            request,
            "spa.html",
            {
                "network_name": request.app.state.network_name,
                "network_welcome_text": request.app.state.network_welcome_text,
                "logo_url": request.app.state.logo_url,
                "logo_invert_light": request.app.state.logo_invert_light,
                "version": __version__,
                "default_theme": request.app.state.web_theme,
                "config_json": config_json,
                "asset_app_js": request.app.state.asset_app_js,
                "asset_app_css": request.app.state.asset_app_css,
                "csp_nonce": getattr(request.state, "csp_nonce", None),
                "feed_links": _build_feed_links(request.app),
            },
        )

    return app
