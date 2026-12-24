"""Routing (prod):
the platform verification endpoint Traefik's ForwardAuth
middleware calls before letting a request reach a preview container
directly (prod shape only; dev mode's docker-exec proxy route in
`routers/preview_proxy.py` is untouched and does not use this endpoint).

The signed preview token remains the sole credential (ADR 0016 posture
unchanged — only the routing shape changes). Traefik's ForwardAuth does not
forward the original request's query string to its own request against the
configured `address`; it instead sets the original path+query on the
`X-Forwarded-Uri` request header, so the token is read from there rather
than from this endpoint's own query string.

ADR 0016 §Amendment 2026-12-24: only the link a person opens carries `?token=`. The requests its page
then makes (`fetch("items")`, a stylesheet, a link) do not, and every one of them used to be a 403.
Opening the link therefore answers with a redirect to the same address without the token, and hands
the token over in a cookie of the preview's own host; the cookie is accepted from then on. ForwardAuth
returns any non-2xx answer of this endpoint, `Location` and `Set-Cookie` included, to the browser.

Identity-free, like the existing preview/service proxy routes — a signed
token is not tied to a platform user account (pre-SSO posture).
"""

from __future__ import annotations

from urllib.parse import parse_qs

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models.build import Build
from app.services.preview_manager import PreviewAccessError, traefik_preview_base_url, verify_preview_token
from app.services.proxy_request import ProxyRequestError, prepare_query

router = APIRouter(prefix="/internal", tags=["preview-auth"])


def _cookie_name() -> str:
    """`__Host-` where the preview is served over https (the prefix requires `Secure`): a generated
    service on a sibling host cannot then plant a parent-domain cookie of the same name."""
    return f"{'__Host-' if _https() else ''}forge_preview"


def _https() -> bool:
    return settings.service_url_scheme == "https"


@router.get("/preview-auth/{build_id}", response_model=dict[str, str])
def verify_preview_forward_auth(
    build_id: str,
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, str] | Response:
    """Returns 200 (any body Traefik discards) if the request Traefik is
    forwarding carries a valid, unexpired, matching-build signed preview
    token, in its URL or in the preview cookie; 403 otherwise. A `GET` with the
    token in its URL is answered by the redirect that sets the cookie (module docstring).
    Leaks nothing on rejection — same generic 403 +
    the existing `PreviewAccessError` message shapes used by the dev-mode
    preview route, never the token or hash values themselves)."""
    build = db.get(Build, build_id)
    if build is None:
        raise HTTPException(status_code=403, detail="preview not found")

    # Traefik sends path and query only. Split by hand: `urlsplit` raises on a path like `//[`.
    path, _, query = request.headers.get("x-forwarded-uri", "").partition("?")
    url_token = parse_qs(query).get("token", [""])[0]
    cookie_token = request.cookies.get(_cookie_name(), "")

    url_refusal = _refusal(build, url_token)
    if url_refusal is None:
        # Traefik names the original method here; its own call is always a GET. Only a GET can
        # be repeated at another address without losing a body.
        if request.headers.get("x-forwarded-method", "GET").upper() == "GET":
            return _hand_over_as_cookie(build, path, query, url_token)
        return {"status": "ok"}
    if _refusal(build, cookie_token) is None:
        # Also when the URL has a `token` this endpoint does not know: the generated app may use
        # a parameter of that name itself.
        return {"status": "ok"}
    raise HTTPException(status_code=403, detail=url_refusal if url_token else _refusal(build, cookie_token))


def _refusal(build: Build, token: str) -> str | None:
    try:
        verify_preview_token(build.id, token, expected_hash=build.preview_token_hash)
    except PreviewAccessError as exc:
        return str(exc)
    return None


def _hand_over_as_cookie(build: Build, path: str, query: str, token: str) -> Response:
    """The redirect target is absolute (Traefik resolves a relative `Location` against THIS
    endpoint's address) and is built from configuration, never from a forwarded host.

    A session cookie, because the token carries its own expiry. `Lax`: the link is opened from the
    platform's page, another site, and `Strict` would withhold the cookie from the redirect.
    Traefik passes the cookie on to the preview container, as it passed `?token=` before; it opens
    nothing but that preview, and `HttpOnly` keeps it from the page's own scripts."""
    try:
        remaining = prepare_query(query.encode("latin-1"), strip_token=True)
    except ProxyRequestError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    location = f"{traefik_preview_base_url(build.project_id)}{path or '/'}{'?' if remaining else ''}{remaining}"
    response = Response(status_code=307, headers={"Location": location, "Cache-Control": "no-store"})
    response.set_cookie(_cookie_name(), token, path="/", httponly=True, samesite="lax", secure=_https())
    return response
