from pydantic import PostgresDsn, computed_field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        # Use top level .env file (one level above ./backend/)
        env_file="../.env",
        env_ignore_empty=True,
        extra="ignore",
    )

    PROJECT_NAME: str = "RPG AI Game"
    PROJECT_VERSION: str = "0.0.1"

    # Moteur IA : toute API compatible OpenAI (OpenAI, vLLM, LM Studio,
    # llama.cpp server, l'endpoint /v1 d'Ollama...). Voir .env.example à la racine.
    OPENAI_API_BASE: str = ""  # ex : http://localhost:1234/v1 (doit inclure /v1)
    OPENAI_API_KEY: str = "EMPTY"  # ignoré par la plupart des moteurs locaux
    OPENAI_MODEL: str = ""  # ex : gpt-4o-mini, llama-3.2, gpt-oss:20b...

    POSTGRES_SERVER: str = "db"  # docker compose service name
    POSTGRES_PORT: int = 5432
    POSTGRES_USER: str = "gameuser"
    POSTGRES_PASSWORD: str = "gamepass"
    POSTGRES_DB: str = "gamedb"

    # --- Connexion (OIDC) ---
    # Fournisseur d'identité côté navigateur (issuer public). Vide =
    # authentification désactivée, le jeu reste en mode invité.
    # Keycloak (fourni dans le compose) :
    #   http://localhost:8080/realms/rpg-ai-game
    OIDC_ISSUER_URL: str = ""
    # Même issuer, mais joignable depuis le conteneur backend (réseau interne
    # Docker, ex. http://keycloak:8080/realms/rpg-ai-game). Vide = identique
    # à OIDC_ISSUER_URL (cas d'un IdP externe ou d'un backend hors Docker).
    OIDC_INTERNAL_ISSUER_URL: str = ""
    OIDC_CLIENT_ID: str = "rpg-backend"
    OIDC_CLIENT_SECRET: str = ""
    # URL du callback (/v1/auth/callback) déclarée auprès de l'IdP.
    OIDC_REDIRECT_URI: str = "http://localhost:8000/v1/auth/callback"
    # Frontend vers lequel rediriger après connexion / déconnexion.
    FRONTEND_URL: str = "http://localhost:3000"
    # Clé de signature des cookies de session (openssl rand -hex 32).
    # Vide = clé aléatoire régénérée à chaque démarrage : les sessions
    # sont alors perdues au redémarrage du backend.
    SECRET_KEY: str = ""

    @property
    def oidc_enabled(self) -> bool:
        """La connexion (OIDC) est-elle configurée ?"""
        return bool(self.OIDC_ISSUER_URL)

    @computed_field  # type: ignore[prop-decorator]
    @property
    def SQLALCHEMY_DATABASE_URI(self) -> PostgresDsn:
        return PostgresDsn.build(
            scheme="postgresql+psycopg",
            username=self.POSTGRES_USER,
            password=self.POSTGRES_PASSWORD,
            host=self.POSTGRES_SERVER,
            port=self.POSTGRES_PORT,
            path=self.POSTGRES_DB,
        )


settings = Settings()
print(f">>> Using database at {settings.SQLALCHEMY_DATABASE_URI!s}")
