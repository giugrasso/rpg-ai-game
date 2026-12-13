"""Authentification OIDC (authorization code + PKCE) et session par cookie.

Le backend est un client OIDC classique vis-à-vis d'un fournisseur
d'identité : Keycloak (fourni dans le compose) ou tout IdP compatible.
Déroulé d'une connexion :

1. ``GET /v1/auth/login`` redirige le navigateur vers l'IdP ; ``state`` et
   ``code_verifier`` (PKCE) sont conservés dans un cookie court signé.
2. ``GET /v1/auth/callback`` échange le code contre un jeton, vérifie
   l'``id_token`` (signature JWKS, issuer, audience), crée ou met à jour
   le compte local, pose un cookie de session signé et redirige vers le
   frontend.

Deux URLs vers l'IdP coexistent : ``OIDC_ISSUER_URL`` (publique, connue du
navigateur) et ``OIDC_INTERNAL_ISSUER_URL`` (telle que joignable depuis le
conteneur backend, ex. le nom de service Docker). Les appels serveur
(découverte, jetons, JWKS) passent par :func:`_internal`.

Si ``OIDC_ISSUER_URL`` est vide, l'authentification est désactivée : le
jeu fonctionne alors entièrement en mode invité.
"""

import base64
import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode, urlparse
from uuid import UUID

import httpx
import jwt
from fastapi import Depends, Request
from sqlmodel.ext.asyncio.session import AsyncSession

from app import crud
from app.core.config import settings
from app.core.db import get_session
from app.logging_config import logger
from app.models import User

SESSION_COOKIE = "rpg_session"
STATE_COOKIE = "rpg_oauth_state"
SESSION_MAX_AGE = timedelta(days=7)
STATE_MAX_AGE = timedelta(minutes=10)

# Clé de signature (cookie de session + state OAuth), régénérée à vide.
_secret_key: str | None = None
# Document de découverte OIDC et client JWKS, mis en cache au premier usage.
_discovery: dict | None = None
_jwk_client: jwt.PyJWKClient | None = None


class AuthError(Exception):
    """Échec de la connexion (state invalide, code refusé, id_token faux…)."""


def secret_key() -> str:
    """Clé HS256 de signature des cookies.

    Valeur de ``SECRET_KEY`` si définie ; sinon clé aléatoire (les sessions
    seront alors perdues au redémarrage du backend — à éviter en continu).
    """
    global _secret_key
    if _secret_key is None:
        if settings.SECRET_KEY:
            _secret_key = settings.SECRET_KEY
        else:
            _secret_key = secrets.token_hex(32)
            logger.warning(
                "SECRET_KEY non défini : clé de session aléatoire générée "
                "(les connexions seront perdues au redémarrage du backend)."
            )
    return _secret_key


def _internal(url: str) -> str:
    """Réécrit une URL publique de l'IdP vers sa forme interne.

    Le navigateur connait l'IdP par ``OIDC_ISSUER_URL`` (ex.
    ``localhost:8080``) tandis que le conteneur backend le joint par
    ``OIDC_INTERNAL_ISSUER_URL`` (ex. ``keycloak:8080``). Sans configuration
    interne, l'URL est renvoyée telle quelle.
    """
    internal = settings.OIDC_INTERNAL_ISSUER_URL
    if not internal:
        return url
    public = urlparse(settings.OIDC_ISSUER_URL)
    inner = urlparse(internal)
    return url.replace(
        f"{public.scheme}://{public.netloc}",
        f"{inner.scheme}://{inner.netloc}",
        1,
    )


async def _discovery_doc() -> dict:
    """Document de découverte OIDC (``.well-known/openid-configuration``).

    Mis en cache après succès ; en cas d'échec, la découverte sera retentée
    au prochain appel (l'IdP peut être encore en démarrage).
    """
    global _discovery
    if _discovery is None:
        issuer = _internal(settings.OIDC_ISSUER_URL.rstrip("/"))
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.get(
                f"{issuer}/.well-known/openid-configuration"
            )
            response.raise_for_status()
            _discovery = response.json()
    return _discovery


def _encode(payload: dict) -> str:
    return jwt.encode(payload, secret_key(), algorithm="HS256")


def state_cookie_value(state: str, verifier: str) -> str:
    """Valeur signée du cookie state OAuth (state + code_verifier PKCE)."""
    return _encode(
        {
            "state": state,
            "verifier": verifier,
            "exp": datetime.now(UTC) + STATE_MAX_AGE,
        }
    )


def session_cookie_value(user_id: UUID) -> str:
    """Valeur signée du cookie de session d'un compte connecté."""
    return _encode(
        {
            "sub": str(user_id),
            "exp": datetime.now(UTC) + SESSION_MAX_AGE,
        }
    )


def _decode(token: str) -> dict | None:
    try:
        return jwt.decode(token, secret_key(), algorithms=["HS256"])
    except jwt.PyJWTError:
        return None


async def get_current_user(
    request: Request,
    db: AsyncSession = Depends(get_session),
) -> User | None:
    """Dépendance FastAPI : compte connecté d'après le cookie de session.

    Renvoie ``None`` si aucun cookie, cookie invalide/expiré ou compte
    introuvable en base (mode invité).
    """
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        return None
    payload = _decode(token)
    if not payload or not payload.get("sub"):
        return None
    try:
        return await crud.get_user_by_id(db, UUID(payload["sub"]))
    except ValueError:
        return None


async def build_login_redirect() -> tuple[str, str, str]:
    """Prépare la redirection vers l'IdP (state + PKCE S256).

    Renvoie ``(url_autorisation, state, code_verifier)`` ; la route pose le
    cookie signé portant le couple state/verifier.
    """
    doc = await _discovery_doc()
    state = secrets.token_urlsafe(24)
    verifier = secrets.token_urlsafe(48)
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
        .rstrip(b"=")
        .decode()
    )
    params = {
        "client_id": settings.OIDC_CLIENT_ID,
        "redirect_uri": settings.OIDC_REDIRECT_URI,
        "response_type": "code",
        "scope": "openid profile email",
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    url = f"{doc['authorization_endpoint']}?{urlencode(params)}"
    return url, state, verifier


async def complete_login(
    *,
    code: str,
    state: str,
    state_cookie: str | None,
    db: AsyncSession,
) -> tuple[User, str]:
    """Finalise la connexion : échange du code, vérification, compte local.

    Renvoie ``(utilisateur, jeton_de_session)`` ; la route pose le cookie.
    Lève :class:`AuthError` si la connexion ne peut aboutir.
    """
    # 1. Le state doit correspondre à celui émis lors du /auth/login.
    payload = _decode(state_cookie) if state_cookie else None
    if not payload or payload.get("state") != state:
        raise AuthError("state OAuth invalide ou expiré — reconnexion nécessaire")

    # 2. Échange du code contre les jetons (PKCE : code_verifier requis).
    doc = await _discovery_doc()
    token_url = _internal(doc["token_endpoint"])
    async with httpx.AsyncClient(timeout=15) as client:
        response = await client.post(
            token_url,
            data={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": settings.OIDC_REDIRECT_URI,
                "client_id": settings.OIDC_CLIENT_ID,
                "client_secret": settings.OIDC_CLIENT_SECRET,
                "code_verifier": payload.get("verifier", ""),
            },
        )
    if response.status_code != 200:
        raise AuthError(
            f"échange du code refusé par l'IdP : {response.status_code} "
            f"{response.text[:200]}"
        )
    id_token = response.json().get("id_token")
    if not id_token:
        raise AuthError("aucun id_token dans la réponse de l'IdP")

    # 3. Vérification de l'id_token (signature JWKS, issuer, audience).
    claims = _verify_id_token(id_token, doc)
    sub = claims.get("sub")
    if not sub:
        raise AuthError("id_token sans « sub »")

    # 4. Compte local : créé à la première connexion, rafraîchi ensuite.
    display_name = (
        claims.get("name") or claims.get("preferred_username") or str(sub)
    )
    user = await crud.upsert_oidc_user(
        db,
        sub=str(sub),
        email=claims.get("email"),
        display_name=str(display_name),
    )

    # 5. Cookie de session signé (validité : SESSION_MAX_AGE).
    session_token = session_cookie_value(user.id)
    logger.info("Connexion OIDC : %s (%s)", user.display_name, user.sub)
    return user, session_token


def _verify_id_token(id_token: str, doc: dict) -> dict:
    """Vérifie signature (JWKS de l'IdP), issuer et audience de l'id_token."""
    global _jwk_client
    jwks_uri = _internal(doc["jwks_uri"])
    if _jwk_client is None:
        _jwk_client = jwt.PyJWKClient(jwks_uri)
    try:
        signing_key = _jwk_client.get_signing_key_from_jwt(id_token)
        return jwt.decode(
            id_token,
            signing_key.key,
            algorithms=["RS256", "ES256"],
            audience=settings.OIDC_CLIENT_ID,
            issuer=settings.OIDC_ISSUER_URL.rstrip("/"),
            leeway=30,
        )
    except jwt.PyJWTError as exc:
        raise AuthError(f"id_token invalide : {exc}") from exc