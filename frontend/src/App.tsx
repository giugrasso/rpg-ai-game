import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Alert,
  Badge,
  Button,
  Card,
  Col,
  Container,
  Form,
  Modal,
  Navbar,
  ProgressBar,
  Row,
  Spinner,
} from 'react-bootstrap'
import { AuthApi } from './api/authApi'
import { GameApi } from './api/gameApi'
import { ActionOptions } from './components/ActionOptions'
import { AddCharacterForm } from './components/AddCharacterForm'
import { DiceRollOverlay } from './components/DiceRollOverlay'
import { GameBoard } from './components/GameBoard'
import { GMWriting } from './components/GMWriting'
import { PlayerStats } from './components/PlayerStats'
import { LanguageSelector } from './i18n/LanguageSelector'
import { SOURCE_LANGUAGE } from './i18n/languages'
import { useTranslation, useTranslated } from './i18n/useTranslation'
import { Tr } from './i18n/Tr'
import { NarrationHoverZone, NarrationProvider } from './state/NarrationContext'
import {
  DiceRoll,
  Game,
  HistoryEntry,
  Player,
  Scenario,
  SessionInfo,
} from './types/gameTypes'
import { playWritingDone, primeAudio, useSfxMute } from './utils/sfx'
import { repairMarkdownMarkers } from './utils/markdown'
import './App.css'

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** Majuscule initiale d'une clé de stat avant traduction. */
function statLabel(stat: string): string {
  return stat.charAt(0).toUpperCase() + stat.slice(1)
}

function App() {
  const [scenarios, setScenarios] = useState<Scenario[]>([])
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>('')
  const [selectedRoleName, setSelectedRoleName] = useState<string>('')
  const [playerName, setPlayerName] = useState('Adventurer')

  const [game, setGame] = useState<Game | null>(null)
  const [players, setPlayers] = useState<Player[]>([])
  const [history, setHistory] = useState<HistoryEntry[]>([])

  // Connexion (OIDC) : null tant que l'état n'est pas chargé.
  const [session, setSession] = useState<SessionInfo | null>(null)
  // Parties rejouables depuis l'accueil (celles du compte connecté,
  // ou toutes les parties en mode invité).
  const [games, setGames] = useState<Game[]>([])

  const [initialLoading, setInitialLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  // Le maître de jeu (IA) est en train de rédiger sa narration : on affiche
  // le scriptorium. Distinct de `busy`, qui couvre aussi la résolution du
  // tour du joueur (avant le dé) et la création de la partie.
  const [writing, setWriting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Fenêtre « Comment se joue la partie ? » (dynamique de progression).
  const [showRules, setShowRules] = useState(false)

  // Effets sonores du jet de dé : coupure mémorisée (bouton de la navbar).
  const [sfxMuted, setSfxMuted] = useSfxMute()

  // Jet de dé en cours d'animation (null = aucune animation affichée)
  const [dice, setDice] = useState<DiceRoll | null>(null)
  const diceFinishRef = useRef<(() => void) | null>(null)

  // Attend la fin de l'animation du dé (signalée par `handleDiceFinish`)
  const waitForDice = () =>
    new Promise<void>((resolve) => {
      diceFinishRef.current = resolve
    })

  const handleDiceFinish = useCallback(() => {
    const done = diceFinishRef.current
    diceFinishRef.current = null
    done?.()
  }, [])

  const scenario = scenarios.find((s) => s.id === selectedScenarioId) ?? null
  const selectedRole =
    scenario?.roles.find((r) => r.name === selectedRoleName) ?? null

  // --- Traduction du récit (API Translator, sur l'appareil) ---------------
  // La dernière narration du maître de jeu est dérivée de l'historique, puis
  // traduite UNE seule fois : l'affichage (GameBoard) et la lecture vocale
  // (NarrationProvider) partagent le même texte, donc les segments énoncés
  // et surlignés restent alignés.
  //
  // La traduction est mémorisée avec sa langue et sa source : tant qu'elle ne
  // correspond pas (nouveau récit, changement de langue, modèle pas encore
  // prêt), c'est la langue SOURCE qui s'affiche (repli gracieux, pas de
  // placeholder). `readyTick` relance la traduction une fois le modèle de
  // langue téléchargé (cas de l'auto-détection sans geste utilisateur).
  const lastAssistant = [...history]
    .reverse()
    .find((h) => h.action_role === 'assistant')
  const lastNarration = lastAssistant?.result.narration
  const { language, supported: translationSupported, translate, readyTick } =
    useTranslation()
  const [narrationTranslation, setNarrationTranslation] = useState<{
    source: string
    lang: string
    text: string
  } | null>(null)
  useEffect(() => {
    if (!lastNarration) return
    if (!translationSupported || language === SOURCE_LANGUAGE) return
    let active = true
    // Le markdown traverse la traduction BRUT : l'affichage repassera par
    // markdown-it, interprétation conservée traduit ou non. Le traducteur
    // peut casser des marqueurs (espace inséré dans `*…*`) : on les resserre
    // pour que markdown-it les réinterprète. La synthèse vocale, elle, passe
    // par `renderPlainText` : la syntaxe n'est jamais énoncée.
    translate(lastNarration).then((result) => {
      if (active) {
        setNarrationTranslation({
          source: lastNarration,
          lang: language,
          text: repairMarkdownMarkers(result),
        })
      }
    })
    return () => {
      active = false
    }
  }, [lastNarration, language, translationSupported, translate, readyTick])
  const narration =
    narrationTranslation !== null &&
    narrationTranslation.source === lastNarration &&
    narrationTranslation.lang === language
      ? narrationTranslation.text
      : lastNarration

  // Libellés accessibles (attributs : pas de <Tr>, valeur chaîne traduite).
  const sfxAria = useTranslated(
    sfxMuted ? 'Enable sound effects' : 'Mute sound effects'
  )
  const sfxTitle = useTranslated(
    sfxMuted ? 'Sound effects muted' : 'Sound effects on'
  )
  const rulesAria = useTranslated('How do you play?')
  // Accueil : suppression d'une partie sauvegardée (propriétaire connecté).
  const deleteConfirmMsg = useTranslated(
    'Delete this game permanently? This cannot be undone.'
  )
  const deleteAria = useTranslated('Delete this game')
  const deleteTitle = useTranslated('Delete this game permanently')

  // Charger les scénarios + l'état de connexion au démarrage. Au retour
  // d'une connexion OIDC, l'URL porte ?auth=ok|error : on l'affiche puis on
  // nettoie la barre d'adresse.
  useEffect(() => {
    const init = async () => {
      try {
        setInitialLoading(true)
        const params = new URLSearchParams(window.location.search)
        if (params.has('auth')) {
          if (params.get('auth') === 'error') {
            setError(
              'Sign-in failed: authentication did not succeed. Please try again.'
            )
          }
          window.history.replaceState({}, '', window.location.pathname)
        }
        const [list, sessionInfo] = await Promise.all([
          GameApi.getScenarios(),
          // Non bloquant : sans réponse, on reste en mode invité.
          AuthApi.getSession().catch(() => null),
        ])
        setScenarios(list)
        setSession(sessionInfo)
        if (list.length > 0) {
          setSelectedScenarioId(list[0].id)
          setSelectedRoleName(list[0].roles[0]?.name ?? '')
        }
        // Les parties rejouables ne sont pas bloquantes au démarrage.
        GameApi.getGames()
          .then((gs) =>
            setGames(
              [...gs].sort((a, b) => b.last_updated.localeCompare(a.last_updated))
            )
          )
          .catch(() => undefined)
      } catch (err) {
        setError('Failed to load scenarios: ' + errorMessage(err))
      } finally {
        setInitialLoading(false)
      }
    }
    init()
  }, [])

  // Recharger partie + joueurs + historique
  const refreshGameState = useCallback(async (gameId: string) => {
    const [g, ps, h] = await Promise.all([
      GameApi.getGame(gameId),
      GameApi.getPlayersByGame(gameId),
      GameApi.getHistory(gameId),
    ])
    setGame(g)
    setPlayers(ps)
    setHistory(h)
  }, [])

  // Filet de sécurité pour un timeout de passerelle (504) : le proxy a
  // abandonné l'attente du backend, mais celui-ci poursuit l'écriture du
  // récit et le termine quand même (le compteur de tours avance à la
  // validation). On interroge l'état de la partie : si le tour a avancé,
  // la narration est arrivée — inutile de recharger la page.
  const waitForAiTurn = useCallback(
    async (gameId: string, prevTurn: number) => {
      for (let i = 0; i < 6; i++) {
        await new Promise((resolve) => setTimeout(resolve, 5000))
        try {
          const g = await GameApi.getGame(gameId)
          if (g.actual_turn > prevTurn) {
            await refreshGameState(gameId)
            return true
          }
        } catch {
          return false
        }
      }
      return false
    },
    [refreshGameState]
  )

  // Recharger la liste des parties rejouables (écran d'accueil), de la
  // plus récente à la plus ancienne.
  const loadGames = useCallback(async () => {
    try {
      const gs = await GameApi.getGames()
      setGames(
        [...gs].sort((a, b) => b.last_updated.localeCompare(a.last_updated))
      )
    } catch {
      // liste non bloquante : l'accueil reste utilisable
    }
  }, [])

  // Créer la partie et son premier personnage. Le rassemblement coopératif
  // (ajout des autres joueurs, puis tirage de l'initiative) se fait depuis
  // l'écran de jeu, avant le lancement de l'aventure.
  const startGame = async () => {
    if (!scenario) return
    try {
      setBusy(true)
      setError(null)

      const newGame = await GameApi.createGame(scenario.id)
      const role =
        scenario.roles.find((r) => r.name === selectedRoleName) ??
        scenario.roles[0]

      await GameApi.addPlayer(newGame.id, {
        display_name: playerName.trim() || 'Adventurer',
        role: role?.name ?? 'Adventurer',
        stats: role?.stats ?? {},
        hp: 100,
        mp: 50,
      })
      await refreshGameState(newGame.id)
    } catch (err) {
      setError('Failed to create the game: ' + errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  // Rassemblement coopératif : ajouter un personnage à la partie (avant
  // lancement seulement — le backend refuse au-delà).
  const addCharacter = async (name: string, roleName: string) => {
    if (!game) return
    const gameScenario = scenarios.find((s) => s.id === game.scenario_id)
    const role = gameScenario?.roles.find((r) => r.name === roleName)
    try {
      setBusy(true)
      setError(null)
      await GameApi.addPlayer(game.id, {
        display_name: name,
        role: roleName,
        stats: role?.stats ?? {},
        hp: 100,
        mp: 50,
      })
      await refreshGameState(game.id)
    } catch (err) {
      setError('Failed to add the character: ' + errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  // Retirer un personnage du rassemblement (avant lancement seulement).
  const removeCharacter = async (playerId: string) => {
    if (!game) return
    try {
      setBusy(true)
      setError(null)
      await GameApi.removePlayer(playerId)
      await refreshGameState(game.id)
    } catch (err) {
      setError('Failed to remove the character: ' + errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  // Lancer l'aventure : tirage de l'initiative (ordre de passage), puis le
  // maître de jeu ouvre le récit.
  const launchAdventure = async () => {
    if (!game) return
    try {
      setBusy(true)
      setError(null)
      await GameApi.rollInitiative(game.id)
      await refreshGameState(game.id)
    } catch (err) {
      setError('Failed to launch the adventure: ' + errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  // Annuler un rassemblement non lancé : la partie est supprimée.
  const cancelGame = async () => {
    if (!game) return
    try {
      setBusy(true)
      setError(null)
      await GameApi.deleteGame(game.id)
      resetToMenu()
    } catch (err) {
      setError('Failed to cancel the game: ' + errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  // Jouer le tour du maître de jeu (IA)
  const playAiTurn = async () => {
    if (!game) return
    // Débloque l'audio (geste utilisateur) pour le carillon de fin de récit.
    primeAudio()
    try {
      setBusy(true)
      setWriting(true)
      setError(null)
      await GameApi.playAiTurn(game.id)
      await refreshGameState(game.id)
      // Le récit est chargé : carillon doux annonçant qu'il est prêt.
      playWritingDone()
    } catch (err) {
      // 504 (passerelle) : le backend a peut-être terminé le récit après
      // l'abandon du proxy — on vérifie que le tour a bien avancé avant
      // de déclarer l'échec.
      if (
        errorMessage(err).includes('504') &&
        (await waitForAiTurn(game.id, game.actual_turn))
      ) {
        playWritingDone()
      } else {
        setError("The game master could not play its turn: " + errorMessage(err))
      }
    } finally {
      setWriting(false)
      setBusy(false)
    }
  }

  // Tour du joueur : option choisie → jet de dé animé → tour de l'IA
  const chooseOption = async (optionId: number) => {
    if (!game || busy) return
    // Débloque l'audio (geste utilisateur) pour que le dé et la résolution
    // de l'option puissent émettre leur son.
    primeAudio()
    try {
      setBusy(true)
      setError(null)
      const result = await GameApi.playPlayerTurn(game.id, optionId)

      // Le dé s'anime ; le maître de jeu n'est appelé qu'après
      setDice(result.dice)
      await waitForDice()
      setDice(null)

      // Le scriptorium prend le relais pendant que l'IA rédige la suite.
      setWriting(true)
      await GameApi.playAiTurn(game.id)
      await refreshGameState(game.id)
      // Le récit est chargé : carillon doux annonçant qu'il est prêt.
      playWritingDone()
    } catch (err) {
      // 504 (passerelle) : le backend a peut-être terminé le récit après
      // l'abandon du proxy — on vérifie que le tour a bien avancé avant
      // de déclarer l'échec.
      if (
        errorMessage(err).includes('504') &&
        (await waitForAiTurn(game.id, game.actual_turn))
      ) {
        playWritingDone()
      } else {
        setError('Turn failed: ' + errorMessage(err))
      }
    } finally {
      setDice(null)
      setWriting(false)
      setBusy(false)
    }
  }

  // Reprendre une partie existante depuis l'accueil
  const resumeGame = async (gameId: string) => {
    try {
      setBusy(true)
      setError(null)
      await refreshGameState(gameId)
    } catch (err) {
      setError('Failed to resume the game: ' + errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  // Supprimer une partie sauvegardée depuis l'accueil (propriétaire connecté
  // uniquement — le backend rejette toute autre suppression). Confirmation
  // demandée : l'action est définitive.
  const deleteSavedGame = async (gameId: string) => {
    if (!window.confirm(deleteConfirmMsg)) return
    try {
      setBusy(true)
      setError(null)
      await GameApi.deleteGame(gameId)
      // Retirer la partie de la liste affichée (pas de rechargement complet).
      setGames((gs) => gs.filter((g) => g.id !== gameId))
    } catch (err) {
      setError('Failed to delete the game: ' + errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  // Déconnexion : retour en mode invité, recharge des parties visibles
  const handleLogout = async () => {
    try {
      await AuthApi.logout()
    } catch {
      // même si la déconnexion échoue, on rafraîchit l'état affiché
    }
    setSession((s) => (s ? { ...s, user: null } : s))
    await loadGames()
  }

  const resetToMenu = () => {
    setGame(null)
    setPlayers([])
    setHistory([])
    setError(null)
    loadGames()
  }

  if (initialLoading) {
    return (
      <div className="d-flex justify-content-center align-items-center vh-100">
        <Spinner animation="border" role="status">
          <span className="visually-hidden">
            <Tr text="Loading..." />
          </span>
        </Spinner>
      </div>
    )
  }

  // === Écran d'accueil : choix du scénario et du personnage ===
  if (!game) {
    return (
      <Container fluid className="app-shell mt-4 text-center">
        {/* Barre supérieure : sélecteur de langue (Chrome/Edge) + connexion
            (OIDC, affichée seulement si le backend a un fournisseur
            d'identité configuré). */}
        {(session?.configured || translationSupported) && (
          <div className="d-flex justify-content-end align-items-center gap-2 mb-3">
            <LanguageSelector />
            {session?.configured &&
              (session.user ? (
                <>
                  <span className="auth-chip">
                    🛡 {session.user.display_name || session.user.email}
                  </span>
                  <Button
                    variant="outline-warning"
                    size="sm"
                    onClick={handleLogout}
                  >
                    <Tr text="Log out" />
                  </Button>
                </>
              ) : (
                <Button
                  variant="outline-warning"
                  size="sm"
                  onClick={() => {
                    window.location.href = AuthApi.loginUrl
                  }}
                >
                  <Tr text="Log in" />
                </Button>
              ))}
          </div>
        )}

        <h2>
          <Tr text="Welcome to RPG AI Game" />
        </h2>
        <p className="text-hint">
          <Tr text="Choose a scenario and a character. Alone or together: each player has their own character, and the adventure is played turn by turn." />
        </p>

        {error && (
          <Alert variant="danger" className="text-start mx-auto" style={{ maxWidth: 720 }}>
            <Tr text={error} />
          </Alert>
        )}

        {/* Reprendre une partie : un compte connecté voit SES parties
            (supprimables d'un 🗑) ; l'invité ne voit que les parties SANS
            compte (créées par des invités) — les parties des joueurs
            connectés lui restent invisibles. */}
        {games.length > 0 && (
          <Card className="card-glow text-start p-3 mb-4">
            <h5 className="dnd-title mb-3">
              <Tr text="Resume a game" />
            </h5>
            {games.map((g) => {
              const scen = scenarios.find((s) => s.id === g.scenario_id)
              return (
                <div key={g.id} className="lobby-item">
                  <div>
                    <div className="stat-value">
                      <Tr text={scen?.name ?? 'Game'} />
                    </div>
                    <div className="lobby-item-meta">
                      {g.active ? (
                        <>
                          <Tr text="Turn" /> {g.actual_turn} —{' '}
                          <Tr text="progress" /> {g.successed_turns}/
                          {g.max_successed_turns}
                        </>
                      ) : (
                        <Tr text="Game over" />
                      )}
                    </div>
                  </div>
                  <div className="d-flex align-items-center gap-2">
                    <Button
                      size="sm"
                      variant={g.active ? 'primary' : 'outline-secondary'}
                      onClick={() => resumeGame(g.id)}
                      disabled={busy}
                    >
                      {g.active ? <Tr text="Continue" /> : <Tr text="View" />}
                    </Button>
                    {/* Suppression réservée aux joueurs connectés : la liste
                        n'expose que leurs parties (le backend filtrerait
                        de toute façon toute autre suppression). */}
                    {session?.user && (
                      <Button
                        size="sm"
                        variant="outline-danger"
                        onClick={() => deleteSavedGame(g.id)}
                        disabled={busy}
                        aria-label={deleteAria}
                        title={deleteTitle}
                      >
                        🗑
                      </Button>
                    )}
                  </div>
                </div>
              )
            })}
          </Card>
        )}

        {scenarios.length === 0 ? (
          <Alert variant="warning" className="text-start mx-auto" style={{ maxWidth: 720 }}>
            <Tr text="No scenario available. The backend creates them at startup (« Dinosaur Island », « The Citadel of Shadows »…): make sure the backend is running." />
          </Alert>
        ) : (
          <Card className="card-glow text-start p-3">
            {/* Choix du scénario : une carte par scénario (nom, mode,
                nombre maximum de joueurs, description, profils). */}
            <Form.Label className="mb-2">
              <Tr text="Scenario" />
            </Form.Label>
            <div className="row g-3 mb-3 text-start">
              {scenarios.map((s) => {
                const active = s.id === selectedScenarioId
                return (
                  <Col key={s.id} xs={12} md={6} xl={4}>
                    <Card
                      className={`scenario-card h-100${
                        active ? ' scenario-card-active' : ''
                      }`}
                      role="button"
                      aria-pressed={active}
                      tabIndex={0}
                      onClick={() => {
                        setSelectedScenarioId(s.id)
                        setSelectedRoleName(s.roles[0]?.name ?? '')
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          setSelectedScenarioId(s.id)
                          setSelectedRoleName(s.roles[0]?.name ?? '')
                        }
                      }}
                    >
                      <Card.Body>
                        <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
                          <span className="dnd-title">
                            <Tr text={s.name} />
                          </span>
                          <Badge bg={s.mode.toUpperCase() === 'PVP' ? 'danger' : 'success'}>
                            {s.mode}
                          </Badge>
                        </div>
                        <p className="role-preview-desc mb-2">
                          <Tr text={s.description} />
                        </p>
                        <div className="d-flex flex-wrap gap-1">
                          <Badge bg="secondary">
                            {s.max_players}{' '}
                            <Tr text={s.max_players > 1 ? 'players' : 'player'} />{' '}
                            <Tr text="max" />
                          </Badge>
                          {s.roles.map((r) => (
                            <Badge key={r.id} bg="dark" className="stat-badge">
                              <Tr text={r.name} />
                            </Badge>
                          ))}
                        </div>
                      </Card.Body>
                    </Card>
                  </Col>
                )
              })}
            </div>

            {scenario && (
              /* Écrans larges : deux colonnes — choix du personnage
                 (gauche) et aperçu du personnage choisi (droite) — pour
                 exploiter toute la largeur sans étirer les champs. */
              <div className="row g-3">
                <Col lg={6}>
                  <Form.Group className="mb-3" controlId="roleSelect">
                    <Form.Label>
                      <Tr text="Character" />
                    </Form.Label>
                    <Form.Select
                      value={selectedRoleName}
                      onChange={(e) => setSelectedRoleName(e.target.value)}
                    >
                      {scenario.roles.map((r) => (
                        <option key={r.id} value={r.name}>
                          <Tr text={r.name} />
                        </option>
                      ))}
                    </Form.Select>
                  </Form.Group>

                  <Form.Group className="mb-0" controlId="playerName">
                    <Form.Label>
                      <Tr text="Player name" />
                    </Form.Label>
                    <Form.Control
                      type="text"
                      value={playerName}
                      onChange={(e) => setPlayerName(e.target.value)}
                      placeholder="Adventurer"
                    />
                  </Form.Group>
                </Col>

                <Col lg={6}>
                  {/* Aperçu du personnage choisi : description et statistiques */}
                  {selectedRole && (
                    <div className="stats-container text-start">
                      <div className="d-flex justify-content-between align-items-baseline mb-1">
                        <span className="stat-name">
                          <Tr text="Chosen character" />
                        </span>
                        <span className="stat-value" style={{ fontSize: '1.05rem' }}>
                          <Tr text={selectedRole.name} />
                        </span>
                      </div>
                      {selectedRole.description && (
                        <p className="role-preview-desc">
                          <Tr text={selectedRole.description} />
                        </p>
                      )}
                      {Object.entries(selectedRole.stats).map(([stat, value]) => (
                        <div key={stat} className="stat-item">
                          <span className="stat-name">
                            <Tr text={statLabel(stat)} />
                          </span>
                          <span className="stat-value">{value}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </Col>
              </div>
            )}

            <div className="d-grid mt-3">
              <Button
                variant="primary"
                size="lg"
                onClick={startGame}
                disabled={busy || !scenario}
              >
                {busy ? (
                  <>
                    <Spinner as="span" animation="border" size="sm" role="status" aria-hidden="true" />
                    {' '}
                    <Tr text="Starting the game..." />
                  </>
                ) : (
                  <Tr text="Start the adventure" />
                )}
              </Button>
            </div>
          </Card>
        )}
      </Container>
    )
  }

  // === Écran de jeu ===
  const gameOver = !game.active
  const gameScenario = scenarios.find((s) => s.id === game.scenario_id) ?? null
  // Rassemblement coopératif : l'aventure n'a pas encore commencé (aucun
  // premier tour du maître de jeu, initiative pas encore tirée) — on peut
  // ajouter ou retirer des personnages, puis lancer l'aventure.
  const assembling =
    game.active && game.actual_turn === 0 && game.current_player_id === null
  // Fin de partie : victoire (objectif atteint) ou défaite (équipe tombée,
  // PV <= 0). En coopératif, la défaite ne concerne toute l'équipe que
  // lorsque plus aucun personnage n'est debout.
  const fallenPlayers = players.filter((p) => !p.alive || p.hp <= 0)
  const isVictory =
    gameOver && game.successed_turns >= game.max_successed_turns
  // Dernier jet connu : permet d'informer le joueur de la dynamique en cours
  // (un échec ne fait pas progresser, il faut revenir sur le chemin).
  const lastDice = [...history]
    .reverse()
    .find((h) => h.result.dice)?.result.dice
  const currentPlayer =
    players.find((p) => p.id === game.current_player_id) ?? null
  const currentOptions = lastAssistant?.result.options ?? []
  const isPlayerTurn = game.phase === 'PLAYER'
  const progressPercent = Math.round(
    (game.successed_turns / game.max_successed_turns) * 100
  )
  const aliveCount = players.filter((p) => p.alive).length

  return (
    <>
      <Navbar bg="dark" variant="dark" expand="lg">
        <Container fluid className="app-shell">
          <Navbar.Brand>RPG AI Game</Navbar.Brand>
          <div className="ms-auto d-flex align-items-center gap-2">
            <Badge bg="secondary">
              <Tr
                text={
                  scenarios.find((s) => s.id === game.scenario_id)?.name ??
                  'Game in progress'
                }
              />
            </Badge>
            <LanguageSelector />
            <Button
              variant="outline-light"
              size="sm"
              onClick={() => setSfxMuted(!sfxMuted)}
              aria-label={sfxAria}
              title={sfxTitle}
            >
              {sfxMuted ? '🔇' : '🔊'}
            </Button>
            <Button
              variant="outline-light"
              size="sm"
              onClick={() => setShowRules(true)}
              aria-label={rulesAria}
            >
              ?
            </Button>
            <Button
              variant="outline-light"
              size="sm"
              onClick={resetToMenu}
              disabled={busy}
            >
              <Tr text="New game" />
            </Button>
          </div>
        </Container>
      </Navbar>

      <Container fluid className="app-shell mt-4">
        {/* Progression vers l'objectif */}
        <div className="mb-4">
          <div className="d-flex justify-content-between mb-1">
            <span className="stat-name">
              <Tr text="Progress toward the objective" />
            </span>
            <span className="stat-value">
              {game.successed_turns}/{game.max_successed_turns} ({progressPercent}%)
            </span>
          </div>
          <ProgressBar striped now={progressPercent} variant="success" style={{ height: '16px' }} />
          <div className="progress-hint mt-2">
            {lastDice && !lastDice.success ? (
              <span className="progress-hint-warning">
                ⚠{' '}
                <Tr text="Last roll failed: progress does not move — find a way to get back on track." />
              </span>
            ) : progressPercent >= 75 ? (
              <span className="progress-hint-success">
                <Tr text="The players are closing in on the objective…" />
              </span>
            ) : (
              <span>
                <Tr text="A successful roll brings the players closer to the objective; a failure forces them to regroup." />
              </span>
            )}
          </div>
        </div>

        {error && (
          <Alert variant="danger" dismissible onClose={() => setError(null)}>
            <Tr text={error} />
          </Alert>
        )}

        <Row className="g-4">
          <Col md={8} xl={9}>
            <NarrationProvider text={narration}>
              <NarrationHoverZone>
                <GameBoard game={game} history={history} narration={narration} />

                {gameOver ? (
                  isVictory ? (
                    <Alert variant="success" className="mt-3">
                      <h5>
                        🏁 <Tr text="Objective reached!" />
                      </h5>
                      <p className="mb-2">
                        <Tr text="The players have achieved the scenario's goal." />
                      </p>
                      <Button variant="outline-success" onClick={resetToMenu}>
                        <Tr text="Back to menu" />
                      </Button>
                    </Alert>
                  ) : (
                    <Alert variant="danger" className="mt-3">
                      <h5>
                        💀 <Tr text="Defeat" />
                      </h5>
                      <p className="mb-2">
                        {fallenPlayers.length > 1 ? (
                          <>
                            <Tr text="The whole team has fallen" />:{' '}
                            {fallenPlayers
                              .map((p) => p.display_name)
                              .join(', ')}
                            . <Tr text="The adventure ends here." />
                          </>
                        ) : fallenPlayers.length === 1 ? (
                          <>
                            {fallenPlayers[0].display_name}{' '}
                            <Tr text="has fallen in combat" />:{' '}
                            <Tr text="the adventure ends here." />
                          </>
                        ) : (
                          <Tr text="The adventure ends here." />
                        )}
                      </p>
                      <Button variant="outline-danger" onClick={resetToMenu}>
                        <Tr text="Back to menu" />
                      </Button>
                    </Alert>
                  )
                ) : assembling ? (
                  /* Rassemblement coopératif : avant le premier tour du
                     maître de jeu, chaque joueur peut rejoindre avec son
                     personnage (un profil par joueur). */
                  <Card className="card-glow mt-3 text-start p-3">
                    <h5 className="dnd-title mb-1">
                      <Tr text="Gather the team" />
                    </h5>
                    <p className="text-hint mb-3">
                      <Tr text="The adventure begins as soon as the team is ready. Each character has its own role; turns will follow the order drawn at launch." />
                    </p>

                    <div className="mb-3">
                      {players.map((p) => (
                        <TeamMemberRow
                          key={p.id}
                          player={p}
                          busy={busy}
                          canRemove={players.length > 1}
                          onRemove={removeCharacter}
                        />
                      ))}
                    </div>

                    {gameScenario && (
                      <AddCharacterForm
                        scenario={gameScenario}
                        takenRoles={players.map((p) => p.role)}
                        onSubmit={addCharacter}
                        disabled={busy}
                        ctaLabel="Join the team"
                      />
                    )}

                    <div className="d-flex flex-wrap gap-2 mt-3">
                      <Button
                        variant="primary"
                        onClick={launchAdventure}
                        disabled={busy}
                      >
                        🎲 <Tr text="Launch the adventure" />
                      </Button>
                      <Button
                        variant="outline-secondary"
                        onClick={cancelGame}
                        disabled={busy}
                      >
                        <Tr text="Cancel the game" />
                      </Button>
                    </div>
                  </Card>
                ) : writing ? (
                  <GMWriting />
                ) : isPlayerTurn ? (
                  currentOptions.length > 0 ? (
                    <>
                      {/* Coopératif : rappel de qui doit agir, et de
                          l'ordre de passage à plusieurs. */}
                      {players.length > 1 && currentPlayer && (
                        <div className="turn-banner mt-3">
                          🎲 <Tr text="Turn:" />{' '}
                          <strong>{currentPlayer.display_name}</strong>
                          <span className="turn-banner-sub">
                            {' '}
                            — {aliveCount}{' '}
                            <Tr text={aliveCount > 1 ? 'characters' : 'character'} />{' '}
                            <Tr text="in play, taking turns" />
                          </span>
                        </div>
                      )}
                      <ActionOptions
                        options={currentOptions}
                        player={currentPlayer ?? players[0]}
                        onSelectOption={chooseOption}
                        disabled={busy}
                      />
                    </>
                  ) : (
                    <Button variant="primary" size="lg" onClick={playAiTurn}>
                      <Tr text="Continue the adventure" />
                    </Button>
                  )
                ) : (
                  <div className="d-grid gap-2 mt-3">
                    <Button variant="primary" size="lg" onClick={playAiTurn}>
                      🎲 <Tr text="Play the game master's turn" />
                    </Button>
                  </div>
                )}
              </NarrationHoverZone>
            </NarrationProvider>
          </Col>

          {/* Stats des joueurs */}
          <Col md={4} xl={3}>
            {players.map((p) => (
              <div key={p.id} className={p.id === currentPlayer?.id ? '' : 'mt-3'}>
                {p.id === currentPlayer?.id && (
                  <Badge bg="warning" text="dark" className="mb-2">
                    <Tr text="This character's turn" />
                  </Badge>
                )}
                <PlayerStats player={p} />
              </div>
            ))}
          </Col>
        </Row>
      </Container>

      {/* Animation du jet de dé après le choix d'une option */}
      {dice && <DiceRollOverlay dice={dice} onFinish={handleDiceFinish} />}

      {/* Règles du jeu : la dynamique progression / échec / victoire / défaite */}
      <Modal
        show={showRules}
        onHide={() => setShowRules(false)}
        centered
        aria-labelledby="rules-modal-title"
      >
        <Modal.Header closeButton>
          <Modal.Title id="rules-modal-title">
            <Tr text="How do you play?" />
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <ul className="mb-0">
            <li className="mb-2">
              <Tr text="Each chosen option triggers a" />{' '}
              <strong>
                <Tr text="dice roll" />
              </strong>{' '}
              <Tr text="(d100 %), adjusted by the character's" />{' '}
              <strong>
                <Tr text="stats" />
              </strong>{' '}
              <Tr text="related to the action." />
            </li>
            <li className="mb-2">
              <strong>
                <Tr text="Successful roll" />
              </strong>
              : <Tr text="progress toward the objective" />{' '}
              <Tr text="advances — and the riskier the attempt, the more it pays (up to +5)." />
            </li>
            <li className="mb-2">
              <strong>
                <Tr text="Failed roll" />
              </strong>
              : <Tr text="progress does not move — you must" />{' '}
              <strong>
                <Tr text="find a way to recover" />
              </strong>{' '}
              <Tr text="and get back on track (the proposed options make it possible)." />
            </li>
            <li className="mb-2">
              <strong>30/30</strong>
              : <Tr text="the scenario's objective is reached —" />{' '}
              <strong>
                <Tr text="victory" />
              </strong>
              .
            </li>
            <li className="mb-2">
              <strong>
                <Tr text="HP at 0" />
              </strong>
              : <Tr text="the character is" />{' '}
              <strong>
                <Tr text="out of combat" />
              </strong>{' '}
              <Tr text="and no longer plays turns. Solo, their death ends the adventure; together, defeat only strikes if" />{' '}
              <strong>
                <Tr text="the whole team" />
              </strong>{' '}
              <Tr text="has fallen." />
            </li>
            <li>
              <strong>
                <Tr text="Multiplayer" />
              </strong>
              : <Tr text="each player has their own character and role; play is" />{' '}
              <strong>
                <Tr text="turn-based" />
              </strong>
              , <Tr text="in the order drawn at the launch of the adventure." />
            </li>
          </ul>
        </Modal.Body>
      </Modal>
    </>
  )
}

/**
 * Une ligne du rassemblement coopératif (avant lancement) : nom du joueur,
 * rôle et retrait du personnage. Libellés accessibles traduits (hook dans le
 * composant — impossible dans le `.map()` du parent).
 */
function TeamMemberRow({
  player,
  busy,
  canRemove,
  onRemove,
}: {
  player: Player
  busy: boolean
  canRemove: boolean
  onRemove: (playerId: string) => void
}) {
  const removeLabel = useTranslated(
    `Remove ${player.display_name} from the team`
  )
  const removeTitle = useTranslated('Remove this character')
  return (
    <div className="lobby-item">
      <div>
        <div className="stat-value">{player.display_name}</div>
        <div className="lobby-item-meta">
          <Tr text={player.role} />
        </div>
      </div>
      <Button
        size="sm"
        variant="outline-danger"
        onClick={() => onRemove(player.id)}
        disabled={busy || !canRemove}
        aria-label={removeLabel}
        title={removeTitle}
      >
        ×
      </Button>
    </div>
  )
}

export default App