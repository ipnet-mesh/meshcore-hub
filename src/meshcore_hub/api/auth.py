"""Authentication middleware for the API."""

import hmac
import logging
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from starlette.types import ASGIApp, Receive, Scope, Send

logger = logging.getLogger(__name__)

# Security scheme
security = HTTPBearer(auto_error=False)

# Header constants for proxy-injected user identity
X_USER_ID_HEADER = "X-User-Id"
X_USER_NAME_HEADER = "X-User-Name"
X_USER_ROLES_HEADER = "X-User-Roles"

_IDENTITY_HEADERS = frozenset(
    name.lower().encode("ascii")
    for name in (X_USER_ID_HEADER, X_USER_NAME_HEADER, X_USER_ROLES_HEADER)
)


class IdentityHeaderMiddleware:
    """Drop ``X-User-*`` identity headers from callers not trusted to set them.

    The web proxy asserts the logged-in user through these headers. A read-only
    API key may be handed to third parties, so it must not be able to claim an
    identity or role when a stronger key exists:

      - admin key configured: only the admin key is trusted
      - only a read key configured: the read key is trusted
      - no keys configured: open mode, headers pass through

    Stripping here covers every reader of the headers, including role lookups
    and cache keys on endpoints that only require read access.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] in ("http", "websocket"):
            state = scope["app"].state
            trusted_key = getattr(state, "admin_key", None) or getattr(
                state, "read_key", None
            )
            headers: list[tuple[bytes, bytes]] = scope["headers"]
            if trusted_key and not self._has_bearer(headers, trusted_key):
                scope = {
                    **scope,
                    "headers": [h for h in headers if h[0] not in _IDENTITY_HEADERS],
                }
        await self.app(scope, receive, send)

    @staticmethod
    def _has_bearer(headers: list[tuple[bytes, bytes]], key: str) -> bool:
        auth = next((v for k, v in headers if k == b"authorization"), b"")
        scheme, _, token = auth.partition(b" ")
        return scheme.lower() == b"bearer" and hmac.compare_digest(
            token.strip(), key.encode("utf-8")
        )


def get_api_keys(request: Request) -> tuple[str | None, str | None]:
    """Get API keys from app state.

    Args:
        request: FastAPI request

    Returns:
        Tuple of (read_key, admin_key)
    """
    return (
        getattr(request.app.state, "read_key", None),
        getattr(request.app.state, "admin_key", None),
    )


async def get_current_token(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(security)],
) -> str | None:
    """Extract bearer token from request.

    Args:
        credentials: HTTP authorization credentials

    Returns:
        Token string or None
    """
    if credentials is None:
        return None
    return credentials.credentials


async def require_read(
    request: Request,
    token: Annotated[str | None, Depends(get_current_token)],
) -> str | None:
    """Require read-level authentication.

    Allows access if:
    - No API keys are configured (open access)
    - Token matches read key
    - Token matches admin key

    Args:
        request: FastAPI request
        token: Bearer token

    Returns:
        Token string

    Raises:
        HTTPException: If authentication fails
    """
    read_key, admin_key = get_api_keys(request)

    # If no keys configured, allow access
    if not read_key and not admin_key:
        return token

    # Require token if keys are configured
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Check if token matches any key
    if (read_key and hmac.compare_digest(token, read_key)) or (
        admin_key and hmac.compare_digest(token, admin_key)
    ):
        return token

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid API key",
        headers={"WWW-Authenticate": "Bearer"},
    )


async def require_admin(
    request: Request,
    token: Annotated[str | None, Depends(get_current_token)],
) -> str:
    """Require admin-level authentication.

    Allows access if:
    - No admin key is configured (open access)
    - Token matches admin key

    Args:
        request: FastAPI request
        token: Bearer token

    Returns:
        Token string

    Raises:
        HTTPException: If authentication fails
    """
    read_key, admin_key = get_api_keys(request)

    # If no admin key configured, allow access
    if not admin_key:
        return token or ""

    # Require token
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Check if token matches admin key
    if hmac.compare_digest(token, admin_key):
        return token

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Admin access required",
    )


async def optional_user_identity(
    request: Request,
    token: Annotated[str | None, Depends(get_current_token)],
) -> str | None:
    """Optionally resolve a proxy-injected user identity via X-User-Id header.

    Same trust model as :func:`require_user_owner` — when API keys are
    configured, the bearer key must be valid for the header to be trusted.
    Unlike ``require_user_owner``, a missing header is not an error: it
    returns ``None`` so public endpoints can fall back to anonymous access.

    Returns:
        The user_id string from the X-User-Id header, or None.

    Raises:
        HTTPException: 401 if a key is required but missing/invalid.
    """
    read_key, admin_key = get_api_keys(request)

    if read_key or admin_key:
        if not token:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication required",
                headers={"WWW-Authenticate": "Bearer"},
            )
        key_valid = (read_key and hmac.compare_digest(token, read_key)) or (
            admin_key and hmac.compare_digest(token, admin_key)
        )
        if not key_valid:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid API key",
                headers={"WWW-Authenticate": "Bearer"},
            )

    return request.headers.get(X_USER_ID_HEADER) or None


# Dependency types for use in routes
RequireRead = Annotated[str | None, Depends(require_read)]
RequireAdmin = Annotated[str, Depends(require_admin)]


async def require_user_owner(
    request: Request,
    token: Annotated[str | None, Depends(get_current_token)],
) -> str:
    """Require an authenticated user identity via X-User-Id header.

    The web proxy injects X-User-Id when an OIDC user is authenticated.
    The header is trusted because :class:`IdentityHeaderMiddleware` drops it
    unless the request carries the proxy's API key.

    Returns:
        The user_id string from the X-User-Id header.

    Raises:
        HTTPException: 401 if no valid API key or no X-User-Id header.
    """
    read_key, admin_key = get_api_keys(request)

    if read_key or admin_key:
        if not token:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication required",
                headers={"WWW-Authenticate": "Bearer"},
            )
        key_valid = (read_key and hmac.compare_digest(token, read_key)) or (
            admin_key and hmac.compare_digest(token, admin_key)
        )
        if not key_valid:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid API key",
                headers={"WWW-Authenticate": "Bearer"},
            )

    user_id = request.headers.get(X_USER_ID_HEADER)
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User identity required",
        )

    return user_id


async def require_operator(
    request: Request,
    token: Annotated[str | None, Depends(get_current_token)],
) -> tuple[str, list[str]]:
    """Require an authenticated user with the operator role.

    Checks X-User-Roles header (comma-separated) for the operator role.
    Also validates API key and X-User-Id header.

    Returns:
        Tuple of (user_id, roles_list).

    Raises:
        HTTPException: 401 if not authenticated, 403 if not operator.
    """
    user_id = await require_user_owner(request, token)

    roles_header = request.headers.get(X_USER_ROLES_HEADER, "")
    roles = [r.strip() for r in roles_header.split(",") if r.strip()]

    operator_role = getattr(request.app.state, "oidc_role_operator", "operator")
    if operator_role not in roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operator role required",
        )

    return user_id, roles


async def require_operator_or_admin(
    request: Request,
    token: Annotated[str | None, Depends(get_current_token)],
) -> tuple[str, list[str]]:
    """Require an authenticated user with operator or admin role.

    Returns:
        Tuple of (user_id, roles_list).

    Raises:
        HTTPException: 401 if not authenticated, 403 if not operator or admin.
    """
    user_id = await require_user_owner(request, token)

    roles_header = request.headers.get(X_USER_ROLES_HEADER, "")
    roles = [r.strip() for r in roles_header.split(",") if r.strip()]

    operator_role = getattr(request.app.state, "oidc_role_operator", "operator")
    admin_role = getattr(request.app.state, "oidc_role_admin", "admin")
    if operator_role not in roles and admin_role not in roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operator or admin role required",
        )

    return user_id, roles


RequireUserOwner = Annotated[str, Depends(require_user_owner)]
RequireOperator = Annotated[tuple[str, list[str]], Depends(require_operator)]
RequireOperatorOrAdmin = Annotated[
    tuple[str, list[str]], Depends(require_operator_or_admin)
]
OptionalUserIdentity = Annotated[str | None, Depends(optional_user_identity)]
