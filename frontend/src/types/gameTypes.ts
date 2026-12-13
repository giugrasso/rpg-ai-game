// Types alignés sur les modèles SQLModel du backend (app/models.py).
// Les relations (Game.players, Game.history_entries...) ne sont pas
// sérialisées par l'API : joueurs et historique sont récupérés séparément.

export type GamePhase = 'AI' | 'PLAYER'

export type ChatRole = 'system' | 'user' | 'assistant'

// Objet de l'inventaire : équipement de départ (origin "depart", tiré au
// hasard selon le profil) ou découvert en cours de partie ("trouve").
export interface PlayerItem {
  name: string
  description: string
  origin: 'depart' | 'trouve' | string
}

export interface Player {
  id: string
  display_name: string
  role: string
  initiative: number
  order: number
  alive: boolean
  stats: Record<string, number>
  hp: number
  mp: number
  items: PlayerItem[]
  position: string
  game_id: string
}

export interface ScenarioRole {
  id: string
  scenario_id: string
  name: string
  stats: Record<string, number>
  description: string | null
}

export interface Scenario {
  id: string
  name: string
  description: string
  objectives: string
  mode: string
  max_players: number
  context: string
  roles: ScenarioRole[]
}

export interface Game {
  id: string
  scenario_id: string
  /** Compte propriétaire (OIDC) ; null = partie « invité ». */
  user_id: string | null
  actual_turn: number
  successed_turns: number
  max_successed_turns: number
  active: boolean
  current_player_id: string | null
  phase: GamePhase
  created_at: string
  last_updated: string
}

// --- Connexion (OIDC) ---

// Compte local rattaché au fournisseur d'identité.
export interface SessionUser {
  id: string
  sub: string
  email: string | null
  display_name: string | null
}

// État de la connexion : l'authentification est-elle configurée côté
// backend, et quel compte (éventuellement) est connecté ?
export interface SessionInfo {
  configured: boolean
  user: SessionUser | null
}

export interface Option {
  id: number
  description: string
  success_rate: number // 0.0 → 1.0
  // Enjeux de l'option (×100 points côté backend) : valeurs positives =
  // récompense appliquée en cas de réussite ; valeurs négatives = pertes
  // appliquées en cas d'échec (amplifiées par le risque).
  health_point_change: number // -1.0 → 1.0
  mana_point_change: number // -1.0 → 1.0
  related_stat: string
}

// Jet de dé (% d100) effectué par le backend pour tenter une option.
// L'option réussit si `roll <= target`.
export interface DiceRoll {
  roll: number
  /** Seuil fixé par le maître de jeu, avant ajustement des stats. */
  base_target?: number
  /** Seuil effectif (seuil de base ± modificateur de stat). */
  target: number
  success: boolean
  /** Stat du joueur prise en compte pour ce jet, si l'option y est liée. */
  stat?: string | null
  stat_value?: number | null
  /** Points ajoutés au seuil de base (négatif = malus), 0 si sans effet. */
  modifier?: number
  /** Progression vers l'objectif gagnée en cas de réussite (0 = impossible). */
  gain?: number
  /** Points de vie appliqués (signés) : > 0 = gain (réussite), < 0 = perte (échec). */
  hp_change?: number
  /** Points de mana appliqués (signés), même logique que hp_change. */
  mp_change?: number
}

export interface HistoryEntry {
  id: string
  game_id: string
  player_id: string | null
  timestamp: string
  action_role: ChatRole
  success: boolean
  result: {
    narration?: string
    options?: Option[]
    // Présent sur les entrées « choix du joueur » (tour joueur)
    dice?: DiceRoll
  }
}

// Réponse de POST /game/{id}/player_turn : l'état de la partie (champs de
// `Game` au premier niveau) augmenté du jet de dé à animer.
export type PlayerTurnResult = Game & { dice: DiceRoll }

// Corps de requête pour POST /v1/player (id/generés côté backend)
export interface NewPlayer {
  display_name: string
  role: string
  stats: Record<string, number>
  hp: number
  mp: number
}