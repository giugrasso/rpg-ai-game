import { SessionInfo } from '../types/gameTypes'

// En dev, le proxy Vite (/api → backend :8000, préfixe retiré) et en prod,
// nginx (location /api/ → backend:8000/) font le même strip : le frontend
// appelle donc toujours /api/v1/...
const API_BASE = '/api/v1'

export const AuthApi = {
  // État de la connexion (configuré ? compte connecté ?)
  async getSession(): Promise<SessionInfo> {
    const response = await fetch(`${API_BASE}/auth/session`)
    if (!response.ok) {
      throw new Error(`Erreur ${response.status}`)
    }
    return (await response.json()) as SessionInfo
  },

  // Navigation complète vers le backend, qui redirige vers l'IdP puis
  // revient sur le frontend avec ?auth=ok|error.
  loginUrl: `${API_BASE}/auth/login`,

  // Supprime le cookie de session (retour en mode invité)
  async logout(): Promise<void> {
    await fetch(`${API_BASE}/auth/logout`, { method: 'POST' })
  },
}