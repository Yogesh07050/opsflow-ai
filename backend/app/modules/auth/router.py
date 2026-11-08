from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import APIRouter, Request, Response, status

from app.api.deps import CurrentUser, DbSession, RequestMetaDep, SettingsDep, TokenPayload
from app.core.config import Settings
from app.core.exceptions import AuthenticationError
from app.core.permissions import permissions_for
from app.core.rate_limit import RateLimit
from app.core.schemas import ErrorResponse, OrganizationBrief
from app.modules.auth.models import User
from app.modules.auth.schemas import (
    LoginRequest,
    MembershipRead,
    MeResponse,
    RefreshRequest,
    RegisterRequest,
    SwitchOrganizationRequest,
    TokenResponse,
    UserRead,
)
from app.modules.auth.service import AuthService, TokenBundle

router = APIRouter(prefix="/auth", tags=["auth"])

_ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorResponse},
    403: {"model": ErrorResponse},
    409: {"model": ErrorResponse},
    422: {"model": ErrorResponse},
}


def _cookie_path(settings: Settings) -> str:
    return f"{settings.api_v1_prefix}/auth"


def set_refresh_cookie(
    response: Response, token: str, expires_at: datetime, settings: Settings
) -> None:
    response.set_cookie(
        key=settings.refresh_cookie_name,
        value=token,
        expires=expires_at,
        path=_cookie_path(settings),
        domain=settings.cookie_domain,
        secure=settings.cookie_secure,
        httponly=True,
        samesite="lax",
    )


def clear_refresh_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        key=settings.refresh_cookie_name,
        path=_cookie_path(settings),
        domain=settings.cookie_domain,
        secure=settings.cookie_secure,
        httponly=True,
        samesite="lax",
    )


def _token_response(user: User, bundle: TokenBundle) -> TokenResponse:
    return TokenResponse(
        access_token=bundle.access_token,
        expires_in=bundle.expires_in,
        refresh_token=bundle.refresh_token,
        refresh_expires_at=bundle.refresh_expires_at,
        user=UserRead.model_validate(user),
        organization=OrganizationBrief.model_validate(bundle.organization)
        if bundle.organization
        else None,
        role=bundle.role,
    )


def _refresh_token_from_request(
    request: Request, body: RefreshRequest | None, settings: Settings
) -> str | None:
    if body is not None and body.refresh_token:
        return body.refresh_token
    return request.cookies.get(settings.refresh_cookie_name)


@router.post(
    "/register",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    responses={**_ERRORS, 429: {"model": ErrorResponse}},
    summary="Create an account",
    dependencies=[
        RateLimit("register", per_ip="register_rate_limit_per_ip", per_account=None),
    ],
)
async def register(
    data: RegisterRequest,
    response: Response,
    db: DbSession,
    settings: SettingsDep,
    meta: RequestMetaDep,
) -> TokenResponse:
    user, bundle = await AuthService(db, settings=settings).register(data, meta)
    set_refresh_cookie(response, bundle.refresh_token, bundle.refresh_expires_at, settings)
    return _token_response(user, bundle)


@router.post(
    "/login",
    response_model=TokenResponse,
    responses={**_ERRORS, 429: {"model": ErrorResponse}},
    summary="Obtain tokens",
    dependencies=[
        RateLimit(
            "login", per_ip="auth_rate_limit_per_ip", per_account="login_rate_limit_per_account"
        )
    ],
)
async def login(
    data: LoginRequest,
    response: Response,
    db: DbSession,
    settings: SettingsDep,
    meta: RequestMetaDep,
) -> TokenResponse:
    user, bundle = await AuthService(db, settings=settings).authenticate(
        str(data.email), data.password, meta, organization_id=data.organization_id
    )
    set_refresh_cookie(response, bundle.refresh_token, bundle.refresh_expires_at, settings)
    return _token_response(user, bundle)


@router.post(
    "/refresh",
    response_model=TokenResponse,
    responses={**_ERRORS, 429: {"model": ErrorResponse}},
    summary="Rotate the refresh token and obtain a new access token",
    dependencies=[RateLimit("refresh", per_ip="auth_rate_limit_per_ip")],
)
async def refresh(
    request: Request,
    response: Response,
    db: DbSession,
    settings: SettingsDep,
    meta: RequestMetaDep,
    body: RefreshRequest | None = None,
) -> TokenResponse:
    raw = _refresh_token_from_request(request, body, settings)
    if not raw:
        clear_refresh_cookie(response, settings)
        raise AuthenticationError("Refresh token missing", code="refresh_missing")
    user, bundle = await AuthService(db, settings=settings).refresh(raw, meta)
    set_refresh_cookie(response, bundle.refresh_token, bundle.refresh_expires_at, settings)
    return _token_response(user, bundle)


@router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Revoke the current refresh token",
)
async def logout(
    request: Request,
    response: Response,
    db: DbSession,
    settings: SettingsDep,
    meta: RequestMetaDep,
    body: RefreshRequest | None = None,
) -> Response:
    raw = _refresh_token_from_request(request, body, settings)
    await AuthService(db, settings=settings).logout(raw, meta)
    clear_refresh_cookie(response, settings)
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.get(
    "/me",
    response_model=MeResponse,
    responses=_ERRORS,
    summary="Current user, organisation and permissions",
)
async def me(
    user: CurrentUser, payload: TokenPayload, db: DbSession, settings: SettingsDep
) -> MeResponse:
    service = AuthService(db, settings=settings)
    memberships = await service.list_memberships(user.id)
    active = next(
        (m for m in memberships if m.organization_id == payload.org and m.is_active), None
    )
    return MeResponse(
        user=UserRead.model_validate(user),
        organization=OrganizationBrief.model_validate(active.organization) if active else None,
        role=active.role if active else None,
        permissions=sorted(permissions_for(active.role)) if active else [],
        organizations=[MembershipRead.model_validate(m) for m in memberships],
    )


@router.post(
    "/switch-organization",
    response_model=TokenResponse,
    responses=_ERRORS,
    summary="Issue tokens scoped to another organisation the user belongs to",
)
async def switch_organization(
    data: SwitchOrganizationRequest,
    request: Request,
    response: Response,
    user: CurrentUser,
    db: DbSession,
    settings: SettingsDep,
    meta: RequestMetaDep,
) -> TokenResponse:
    current_refresh = request.cookies.get(settings.refresh_cookie_name)
    bundle = await AuthService(db, settings=settings).switch_organization(
        user, data.organization_id, current_refresh_token=current_refresh, meta=meta
    )
    set_refresh_cookie(response, bundle.refresh_token, bundle.refresh_expires_at, settings)
    return _token_response(user, bundle)
