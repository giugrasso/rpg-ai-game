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
import './App.css'

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function App() {
  const [scenarios, setScenarios] = useState<Scenario[]>([])
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>('')
  const [selectedRoleName, setSelectedRoleName] = useState<string>('')
  const [playerName, setPlayerName] = useState('Aventurier')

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
              "Connexion impossible : l'identification a échoué. Réessayez."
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
        setError('Impossible de charger les scénarios : ' + errorMessage(err))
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
        display_name: playerName.trim() || 'Aventurier',
        role: role?.name ?? 'Aventurier',
        stats: role?.stats ?? {},
        hp: 100,
        mp: 50,
      })
      await refreshGameState(newGame.id)
    } catch (err) {
      setError('Erreur lors de la création de la partie : ' + errorMessage(err))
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
      setError("Impossible d'ajouter le personnage : " + errorMessage(err))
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
      setError("Impossible de retirer le personnage : " + errorMessage(err))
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
      setError("Impossible de lancer l'aventure : " + errorMessage(err))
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
      setError("Impossible d'annuler la partie : " + errorMessage(err))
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
      setError('Le maître de jeu n’a pas pu jouer son tour : ' + errorMessage(err))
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
      setError('Erreur lors du tour : ' + errorMessage(err))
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
      setError('Impossible de reprendre la partie : ' + errorMessage(err))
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
          <span className="visually-hidden">Chargement...</span>
        </Spinner>
      </div>
    )
  }

  // === Écran d'accueil : choix du scénario et du personnage ===
  if (!game) {
    return (
      <Container className="mt-4 text-center">
        {/* Barre de connexion (OIDC) : affichée seulement si le backend
            a un fournisseur d'identité configuré. */}
        {session?.configured && (
          <div className="d-flex justify-content-end align-items-center gap-2 mb-3">
            {session.user ? (
              <>
                <span className="auth-chip">
                  🛡 {session.user.display_name || session.user.email}
                </span>
                <Button
                  variant="outline-warning"
                  size="sm"
                  onClick={handleLogout}
                >
                  Se déconnecter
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
                Se connecter
              </Button>
            )}
          </div>
        )}

        <h2>Bienvenue dans RPG AI Game</h2>
        <p className="text-hint">
          Choisissez un scénario et un personnage. Seul ou à plusieurs :
          chaque joueur a son propre personnage, et l&apos;aventure se joue
          à tour de rôle.
        </p>

        {error && (
          <Alert variant="danger" className="text-start mx-auto" style={{ maxWidth: 560 }}>
            {error}
          </Alert>
        )}

        {/* Reprendre une partie : celles du compte connecté, ou toutes
            les parties en mode invité. */}
        {games.length > 0 && (
          <Card
            className="card-glow text-start mx-auto p-3 mb-4"
            style={{ maxWidth: 560 }}
          >
            <h5 className="dnd-title mb-3">Reprendre une partie</h5>
            {games.map((g) => {
              const scen = scenarios.find((s) => s.id === g.scenario_id)
              return (
                <div key={g.id} className="lobby-item">
                  <div>
                    <div className="stat-value">{scen?.name ?? 'Partie'}</div>
                    <div className="lobby-item-meta">
                      {g.active
                        ? `Tour ${g.actual_turn} — progression ${g.successed_turns}/${g.max_successed_turns}`
                        : 'Partie terminée'}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant={g.active ? 'primary' : 'outline-secondary'}
                    onClick={() => resumeGame(g.id)}
                    disabled={busy}
                  >
                    {g.active ? 'Continuer' : 'Revoir'}
                  </Button>
                </div>
              )
            })}
          </Card>
        )}

        {scenarios.length === 0 ? (
          <Alert variant="warning" className="text-start mx-auto" style={{ maxWidth: 560 }}>
            Aucun scénario disponible. Le backend en crée au démarrage
            (« L&apos;île des dinosaures », « La Citadelle des Ombres »…) :
            vérifiez que le backend tourne.
          </Alert>
        ) : (
          <Card className="card-glow text-start mx-auto p-3" style={{ maxWidth: 720 }}>
            {/* Choix du scénario : une carte par scénario (nom, mode,
                nombre maximum de joueurs, description, profils). */}
            <Form.Label className="mb-2">Scénario</Form.Label>
            <div className="row g-3 mb-3 text-start">
              {scenarios.map((s) => {
                const active = s.id === selectedScenarioId
                return (
                  <Col key={s.id} xs={12} md={6}>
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
                          <span className="dnd-title">{s.name}</span>
                          <Badge bg={s.mode === 'PVP' ? 'danger' : 'success'}>
                            {s.mode}
                          </Badge>
                        </div>
                        <p className="role-preview-desc mb-2">{s.description}</p>
                        <div className="d-flex flex-wrap gap-1">
                          <Badge bg="secondary">
                            {s.max_players}{' '}
                            joueur{s.max_players > 1 ? 's' : ''} max
                          </Badge>
                          {s.roles.map((r) => (
                            <Badge key={r.id} bg="dark" className="stat-badge">
                              {r.name}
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
              <>
                <Form.Group className="mb-3" controlId="roleSelect">
                  <Form.Label>Personnage</Form.Label>
                  <Form.Select
                    value={selectedRoleName}
                    onChange={(e) => setSelectedRoleName(e.target.value)}
                  >
                    {scenario.roles.map((r) => (
                      <option key={r.id} value={r.name}>
                        {r.name}
                      </option>
                    ))}
                  </Form.Select>
                </Form.Group>

                {/* Aperçu du personnage choisi : description et statistiques */}
                {selectedRole && (
                  <div className="stats-container text-start mb-3">
                    <div className="d-flex justify-content-between align-items-baseline mb-1">
                      <span className="stat-name">Personnage choisi</span>
                      <span className="stat-value" style={{ fontSize: '1.05rem' }}>
                        {selectedRole.name}
                      </span>
                    </div>
                    {selectedRole.description && (
                      <p className="role-preview-desc">{selectedRole.description}</p>
                    )}
                    {Object.entries(selectedRole.stats).map(([stat, value]) => (
                      <div key={stat} className="stat-item">
                        <span className="stat-name">
                          {stat.charAt(0).toUpperCase() + stat.slice(1)}
                        </span>
                        <span className="stat-value">{value}</span>
                      </div>
                    ))}
                  </div>
                )}

                <Form.Group className="mb-3" controlId="playerName">
                  <Form.Label>Nom du joueur</Form.Label>
                  <Form.Control
                    type="text"
                    value={playerName}
                    onChange={(e) => setPlayerName(e.target.value)}
                    placeholder="Aventurier"
                  />
                </Form.Group>
              </>
            )}

            <div className="d-grid mt-2">
              <Button
                variant="primary"
                size="lg"
                onClick={startGame}
                disabled={busy || !scenario}
              >
                {busy ? (
                  <>
                    <Spinner as="span" animation="border" size="sm" role="status" aria-hidden="true" />
                    {' '}Début de la partie...
                  </>
                ) : (
                  "Démarrer l'aventure"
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
  const lastAssistant = [...history]
    .reverse()
    .find((h) => h.action_role === 'assistant')
  const currentOptions = lastAssistant?.result.options ?? []
  // Dernière narration du maître de jeu : lue par le lecteur vocal.
  const lastNarration = lastAssistant?.result.narration
  const isPlayerTurn = game.phase === 'PLAYER'
  const progressPercent = Math.round(
    (game.successed_turns / game.max_successed_turns) * 100
  )

  return (
    <>
      <Navbar bg="dark" variant="dark" expand="lg">
        <Container>
          <Navbar.Brand>RPG AI Game</Navbar.Brand>
          <div className="ms-auto d-flex align-items-center gap-2">
            <Badge bg="secondary">
              {scenarios.find((s) => s.id === game.scenario_id)?.name ??
                'Partie en cours'}
            </Badge>
            <Button
              variant="outline-light"
              size="sm"
              onClick={() => setSfxMuted(!sfxMuted)}
              aria-label={
                sfxMuted
                  ? 'Activer les effets sonores'
                  : 'Couper les effets sonores'
              }
              title={
                sfxMuted
                  ? 'Effets sonores coupés'
                  : 'Effets sonores actifs'
              }
            >
              {sfxMuted ? '🔇' : '🔊'}
            </Button>
            <Button
              variant="outline-light"
              size="sm"
              onClick={() => setShowRules(true)}
              aria-label="Comment se joue la partie ?"
            >
              ?
            </Button>
            <Button
              variant="outline-light"
              size="sm"
              onClick={resetToMenu}
              disabled={busy}
            >
              Nouvelle partie
            </Button>
          </div>
        </Container>
      </Navbar>

      <Container className="mt-4">
        {/* Progression vers l'objectif */}
        <div className="mb-4">
          <div className="d-flex justify-content-between mb-1">
            <span className="stat-name">Progression vers l&apos;objectif</span>
            <span className="stat-value">
              {game.successed_turns}/{game.max_successed_turns} ({progressPercent}%)
            </span>
          </div>
          <ProgressBar striped now={progressPercent} variant="success" style={{ height: '16px' }} />
          <div className="progress-hint mt-2">
            {lastDice && !lastDice.success ? (
              <span className="progress-hint-warning">
                ⚠ Dernier jet en échec : la progression ne bouge pas — trouve
                un moyen de revenir sur le chemin.
              </span>
            ) : progressPercent >= 75 ? (
              <span className="progress-hint-success">
                Les joueurs approchent de l&apos;objectif…
              </span>
            ) : (
              <span>
                Un jet réussi rapproche les joueurs de l&apos;objectif ; un
                échec oblige à se ressaisir.
              </span>
            )}
          </div>
        </div>

        {error && (
          <Alert variant="danger" dismissible onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        <Row className="g-4">
          <Col md={8}>
            <NarrationProvider text={lastNarration}>
              <NarrationHoverZone>
                <GameBoard game={game} history={history} />

                {gameOver ? (
                  isVictory ? (
                    <Alert variant="success" className="mt-3">
                      <h5>🏁 Objectif atteint !</h5>
                      <p className="mb-2">
                        Les joueurs ont atteint le but du scénario.
                      </p>
                      <Button variant="outline-success" onClick={resetToMenu}>
                        Retour au menu
                      </Button>
                    </Alert>
                  ) : (
                    <Alert variant="danger" className="mt-3">
                      <h5>💀 Partie perdue</h5>
                      <p className="mb-2">
                        {fallenPlayers.length > 1
                          ? `Toute l'équipe est tombée : ${fallenPlayers
                              .map((p) => p.display_name)
                              .join(', ')}. L'aventure s'arrête ici.`
                          : fallenPlayers.length === 1
                            ? `${fallenPlayers[0].display_name} est tombé au combat : l'aventure s'arrête ici.`
                            : "L'aventure s'arrête ici."}
                      </p>
                      <Button variant="outline-danger" onClick={resetToMenu}>
                        Retour au menu
                      </Button>
                    </Alert>
                  )
                ) : assembling ? (
                  /* Rassemblement coopératif : avant le premier tour du
                     maître de jeu, chaque joueur peut rejoindre avec son
                     personnage (un profil par joueur). */
                  <Card className="card-glow mt-3 text-start p-3">
                    <h5 className="dnd-title mb-1">Rassemblez l&apos;équipe</h5>
                    <p className="text-hint mb-3">
                      L&apos;aventure commence dès que l&apos;équipe est prête.
                      Chaque personnage a son profil ; les tours suivront
                      l&apos;ordre tiré au sort au lancement.
                    </p>

                    <div className="mb-3">
                      {players.map((p) => (
                        <div key={p.id} className="lobby-item">
                          <div>
                            <div className="stat-value">{p.display_name}</div>
                            <div className="lobby-item-meta">{p.role}</div>
                          </div>
                          <Button
                            size="sm"
                            variant="outline-danger"
                            onClick={() => removeCharacter(p.id)}
                            disabled={busy || players.length <= 1}
                            aria-label={`Retirer ${p.display_name} de l'équipe`}
                            title="Retirer ce personnage"
                          >
                            ×
                          </Button>
                        </div>
                      ))}
                    </div>

                    {gameScenario && (
                      <AddCharacterForm
                        scenario={gameScenario}
                        takenRoles={players.map((p) => p.role)}
                        onSubmit={addCharacter}
                        disabled={busy}
                        ctaLabel="Rejoindre l'équipe"
                      />
                    )}

                    <div className="d-flex flex-wrap gap-2 mt-3">
                      <Button
                        variant="primary"
                        onClick={launchAdventure}
                        disabled={busy}
                      >
                        🎲 Lancer l&apos;aventure
                      </Button>
                      <Button
                        variant="outline-secondary"
                        onClick={cancelGame}
                        disabled={busy}
                      >
                        Annuler la partie
                      </Button>
                    </div>
                  </Card>
                ) : writing ? (
                  <GMWriting label="Le maître de jeu écrit le récit" />
                ) : isPlayerTurn ? (
                  currentOptions.length > 0 ? (
                    <>
                      {/* Coopératif : rappel de qui doit agir, et de
                          l'ordre de passage à plusieurs. */}
                      {players.length > 1 && currentPlayer && (
                        <div className="turn-banner mt-3">
                          🎲 Au tour de{' '}
                          <strong>{currentPlayer.display_name}</strong>
                          <span className="turn-banner-sub">
                            {' '}
                            — {players.filter((p) => p.alive).length}{' '}
                            personnage{players.filter((p) => p.alive).length > 1 ? 's' : ''} en
                            jeu, à tour de rôle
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
                      Continuer l’aventure
                    </Button>
                  )
                ) : (
                  <div className="d-grid gap-2 mt-3">
                    <Button variant="primary" size="lg" onClick={playAiTurn}>
                      🎲 Jouer le tour du maître de jeu
                    </Button>
                  </div>
                )}
              </NarrationHoverZone>
            </NarrationProvider>
          </Col>

          {/* Stats des joueurs */}
          <Col md={4}>
            {players.map((p) => (
              <div key={p.id} className={p.id === currentPlayer?.id ? '' : 'mt-3'}>
                {p.id === currentPlayer?.id && (
                  <Badge bg="warning" text="dark" className="mb-2">
                    Au tour de ce personnage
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
            Comment se joue la partie ?
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <ul className="mb-0">
            <li className="mb-2">
              Chaque option choisie donne lieu à un <strong>jet de dé</strong>{' '}
              (% d100), ajusté par les <strong>stats du personnage</strong>{' '}
              liées à l&apos;action.
            </li>
            <li className="mb-2">
              <strong>Jet réussi</strong> : la <strong>progression vers
              l&apos;objectif</strong> avance — et plus la tentative est
              risquée, plus elle rapporte (jusqu&apos;à +5).
            </li>
            <li className="mb-2">
              <strong>Jet échoué</strong> : la progression ne bouge pas — il
              faut <strong>trouver un moyen de se ressaisir</strong> et de
              revenir sur le chemin (les options proposées le permettent).
            </li>
            <li className="mb-2">
              <strong>30/30</strong> : l&apos;objectif du scénario est atteint
              — <strong>victoire</strong>.
            </li>
            <li className="mb-2">
              <strong>PV à 0</strong> : le personnage est{' '}
              <strong>hors de combat</strong> et ne joue plus de tour. En
              solo, sa mort met fin à l&apos;aventure ; à plusieurs, la
              défaite ne frappe que si <strong>toute l&apos;équipe</strong>{' '}
              est tombée.
            </li>
            <li>
              <strong>À plusieurs</strong> : chaque joueur a son personnage
              et son profil ; on joue <strong>à tour de rôle</strong>, dans
              l&apos;ordre tiré au sort au lancement de l&apos;aventure.
            </li>
          </ul>
        </Modal.Body>
      </Modal>
    </>
  )
}

export default App