-- Base dédiée à Keycloak.
-- Exécutée uniquement à la PREMIÈRE initialisation du volume postgres
-- (docker-entrypoint-initdb.d). Si le volume existe déjà et que cette base
-- manque : `docker compose down -v` (convention du projet : pas de migrations).
CREATE USER keycloak WITH PASSWORD 'keycloakpass';
CREATE DATABASE keycloak OWNER keycloak;