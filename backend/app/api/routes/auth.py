"""Routes d'authentification OIDC : session courante, connexion,
callback de l'IdP, déconnexion.

Toutes sous le préfixe `/v1` (voir app/main.py). Le flux complet :
`GET /auth/login` → IdP → `GET /auth/callback` → cookie de session →
frontend. En mode invité (OIDC non configuré), `/auth/session` renvoie
simplement `configured: false, user: null`.
"""

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from sqlmodel.ext.asyncio.session import AsyncSession

from app import models
from app.core import auth
from app.core.config import settings
from app.core.db import get_session
from app.logging_config import logger
from app.models import User

router = APIRouter()


def _frontend_redirect(param: str | None = None) -> RedirectResponse:
    """Redirection vers le frontend, avec éventuellement ?auth=ok|error."""
    url = settings.FRONTEND_URL.rstrip("/") + "/"
    if param:
        url += f"?auth={param}"
    return RedirectResponse(url)


@router.get("/auth/session", response_model=models.SessionInfo)
async def read_session(
    user: User | None = Depends(auth.get_current_user),
) -> models.SessionInfo:
    """État de la connexion : disponibilité de l'OIDC + compte connecté."""
    return models.SessionInfo(
        configured=settings.oidc_enabled,
        user=models.SessionUser.model_validate(user) if user else None,
    )


@router.get("/auth/login")
async def login() -> RedirectResponse:
    """Démarre la connexion : redirection vers l'IdP (state + PKCE)."""
    if not settings.oidc_enabled:
        raise HTTPException(
            status_code=503,
            detail="Authentification non configurée (OIDC_ISSUER_URL vide).",
        )
    try:
        url, state, verifier = await auth.build_login_redirect()
    except (httpx.HTTPError, KeyError) as exc:
        logger.error("Fournisseur d'identité injoignable : %s", exc)
        raise HTTPException(
            status_code=502,
            detail="Fournisseur d'identité injoignable — réessayez dans un instant.",
        ) from exc

    response = RedirectResponse(url)
    response.set_cookie(
        auth.STATE_COOKIE,
        auth.state_cookie_value(state, verifier),
        max_age=int(auth.STATE_MAX_AGE.total_seconds()),
        httponly=True,
        samesite="lax",
        path="/",
    )
    return response


@router.get("/auth/callback")
async def callback(
    request: Request,
    code: str,
    state: str,
    db: AsyncSession = Depends(get_session),
) -> RedirectResponse:
    """Retour de l'IdP : échange du code, cookie de session, retour frontend."""
    if not settings.oidc_enabled:
        raise HTTPException(
            status_code=503,
            detail="Authentification non configurée (OIDC_ISSUER_URL vide).",
        )
    try:
        _user, session_token = await auth.complete_login(
            code=code,
            state=state,
            state_cookie=request.cookies.get(auth.STATE_COOKIE),
            db=db,
        )
    except auth.AuthError as exc:
        logger.warning("Connexion refusée : %s", exc)
        return _frontend_redirect("error")
    except Exception:  # noqa: BLE001 — filet de sécurité volontaire :
        # jamais de 500 brut au navigateur en plein flux OIDC ; on ramène
        # l'utilisateur sur le frontend avec un message d'erreur.
        logger.exception("Connexion OIDC impossible")
        return _frontend_redirect("error")

    response = _frontend_redirect("ok")
    response.delete_cookie(auth.STATE_COOKIE, path="/")
    response.set_cookie(
        auth.SESSION_COOKIE,
        session_token,
        max_age=int(auth.SESSION_MAX_AGE.total_seconds()),
        httponly=True,
        samesite="lax",
        path="/",
    )
    return response


@router.post("/auth/logout", status_code=204)
async def logout() -> Response:
    """Supprime le cookie de session (le jeu repasse en mode invité)."""
    response = Response(status_code=204)
    response.delete_cookie(auth.SESSION_COOKIE, path="/")
    return response