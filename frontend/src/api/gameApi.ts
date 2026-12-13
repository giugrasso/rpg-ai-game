import {
  Game,
  HistoryEntry,
  NewPlayer,
  Player,
  PlayerTurnResult,
  Scenario,
} from '../types/gameTypes'

// En dev, le proxy Vite (/api → backend :8000, préfixe retiré) et en prod,
// nginx (location /api/ → backend:8000/) font le même strip : le frontend
// appelle donc toujours /api/v1/...
const API_BASE = '/api/v1'

// Fonction utilitaire pour gérer les erreurs de réponse (FastAPI : {"detail": ...})
async function ensureOk(response: Response): Promise<void> {
  if (!response.ok) {
    let detail = `Erreur ${response.status}`
    try {
      const data = await response.json()
      if (data && data.detail) {
        detail += ` : ${
          typeof data.detail === 'string'
            ? data.detail
            : JSON.stringify(data.detail)
        }`
      }
    } catch {
      // corps non JSON, on garde le code HTTP
    }
    throw new Error(detail)
  }
}

async function handleResponse<T>(response: Response): Promise<T> {
  await ensureOk(response)
  return (await response.json()) as T
}

// Suppression (204 : pas de corps à lire)
async function remove(url: string): Promise<void> {
  await ensureOk(await fetch(url, { method: 'DELETE' }))
}

function post<T>(url: string, body?: unknown): Promise<T> {
  return fetch(url, {
    method: 'POST',
    headers: body !== undefined
      ? { 'Content-Type': 'application/json' }
      : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }).then(handleResponse<T>)
}

export const GameApi = {
  // Récupérer les scénarios disponibles (route déclarée avec le slash final)
  async getScenarios(): Promise<Scenario[]> {
    return handleResponse<Scenario[]>(await fetch(`${API_BASE}/scenarios/`))
  },

  // Créer une nouvelle partie
  async createGame(scenarioId: string): Promise<Game> {
    return post<Game>(`${API_BASE}/game`, { scenario_id: scenarioId })
  },

  // Parties visibles : celles du compte connecté, ou toutes (mode invité)
  async getGames(): Promise<Game[]> {
    return handleResponse<Game[]>(await fetch(`${API_BASE}/games`))
  },

  // Récupérer l'état d'une partie (scalar fields seulement)
  async getGame(gameId: string): Promise<Game> {
    return handleResponse<Game>(await fetch(`${API_BASE}/game/${gameId}`))
  },

  // Ajouter un joueur à une partie
  async addPlayer(gameId: string, player: NewPlayer): Promise<Player> {
    return post<Player>(`${API_BASE}/player`, { ...player, game_id: gameId })
  },

  // Personnages d'une partie (route dédiée, dans l'ordre de passage)
  async getPlayersByGame(gameId: string): Promise<Player[]> {
    return handleResponse<Player[]>(
      await fetch(`${API_BASE}/game/${gameId}/players`)
    )
  },

  // Retirer un personnage (avant lancement seulement)
  async removePlayer(playerId: string): Promise<void> {
    return remove(`${API_BASE}/player/${playerId}`)
  },

  // Supprimer une partie (annuler un rassemblement)
  async deleteGame(gameId: string): Promise<void> {
    return remove(`${API_BASE}/game/${gameId}`)
  },

  // Tirer les initiales et fixer l'ordre de passage + le joueur courant
  async rollInitiative(gameId: string): Promise<Player[]> {
    return post<Player[]>(`${API_BASE}/game/${gameId}/roll_initiative`)
  },

  // Récupérer tout l'historique d'une partie
  async getHistory(gameId: string): Promise<HistoryEntry[]> {
    return handleResponse<HistoryEntry[]>(
      await fetch(`${API_BASE}/game/${gameId}/history`)
    )
  },

  // Tour du joueur : exécuter l'option choisie (jet de dé côté backend)
  async playPlayerTurn(
    gameId: string,
    optionId: number
  ): Promise<PlayerTurnResult> {
    return post<PlayerTurnResult>(`${API_BASE}/game/${gameId}/player_turn`, {
      option_id: optionId,
    })
  },

  // Tour de l'IA (maître de jeu) : narration + nouvelles options
  async playAiTurn(gameId: string): Promise<Game> {
    return post<Game>(`${API_BASE}/game/${gameId}/ai_turn`)
  },
}