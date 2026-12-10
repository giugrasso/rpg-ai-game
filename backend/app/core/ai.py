"""Client IA : tout moteur compatible avec l'API OpenAI (chat.completions).

Fonctionne avec OpenAI, vLLM, LM Studio, llama.cpp server, l'endpoint
OpenAI-compatible d'Ollama, etc. La configuration se fait via les variables
d'environnement OPENAI_API_BASE / OPENAI_API_KEY / OPENAI_MODEL (voir
backend/app/core/config.py et .env.example à la racine).
"""

from openai import (
    APIConnectionError,
    APIStatusError,
    APITimeoutError,
    AsyncOpenAI,
)

from app.core.config import settings
from app.logging_config import logger

CONFIG_EXAMPLES = (
    "Configurez OPENAI_API_BASE et OPENAI_MODEL dans .env (racine du repo), "
    "ex : OPENAI_API_BASE=http://localhost:1234/v1, OPENAI_MODEL=gpt-4o-mini"
)


class AIEngineNotConfigured(Exception):
    """Le moteur IA n'est pas configuré (OPENAI_API_BASE / OPENAI_MODEL vides)."""


class AIEngineError(Exception):
    """Le moteur IA est injoignable ou a renvoyé une erreur."""


_client: AsyncOpenAI | None = None


def get_client() -> AsyncOpenAI:
    """Client OpenAI singleton, construit à partir des settings."""
    global _client
    if _client is None:
        _client = AsyncOpenAI(
            base_url=settings.OPENAI_API_BASE,
            api_key=settings.OPENAI_API_KEY or "EMPTY",
            timeout=300.0,
        )
    return _client


def check_config() -> None:
    """Lève AIEngineNotConfigured si la configuration minimale manque."""
    if not settings.OPENAI_API_BASE or not settings.OPENAI_MODEL:
        raise AIEngineNotConfigured(CONFIG_EXAMPLES)


async def chat_completion(
    messages: list[dict],
    *,
    system: str | None = None,
    model: str | None = None,
) -> str:
    """Appelle le moteur IA et renvoie le texte de la première réponse.

    messages : liste de dicts {"role": "user"|"assistant"|"system", "content": str}
    system   : prompt système optionnel, ajouté en tête des messages
    model    : modèle optionnel, sinon settings.OPENAI_MODEL
    """
    check_config()

    full_messages: list[dict] = []
    if system:
        full_messages.append({"role": "system", "content": system})
    full_messages.extend(messages)

    used_model = model or settings.OPENAI_MODEL
    logger.info(f"Appel IA : model={used_model}, {len(full_messages)} message(s)")

    try:
        response = await get_client().chat.completions.create(
            model=used_model,
            messages=full_messages,  # type: ignore[arg-type]
        )
    except APIConnectionError as exc:
        raise AIEngineError(
            f"Moteur IA injoignable ({settings.OPENAI_API_BASE}) : {exc}"
        ) from exc
    except APITimeoutError as exc:
        raise AIEngineError("Timeout du moteur IA (>300s).") from exc
    except APIStatusError as exc:
        raise AIEngineError(f"Erreur du moteur IA (HTTP {exc.status_code}) : {exc.body}") from exc

    content = response.choices[0].message.content
    if not content:
        raise AIEngineError("Réponse vide du moteur IA.")
    return content
