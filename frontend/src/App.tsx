import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Alert,
  Badge,
  Button,
  Card,
  Col,
  Container,
  Form,
  Navbar,
  ProgressBar,
  Row,
  Spinner,
} from 'react-bootstrap'
import { GameApi } from './api/gameApi'
import { ActionOptions } from './components/ActionOptions'
import { DiceRollOverlay } from './components/DiceRollOverlay'
import { GameBoard } from './components/GameBoard'
import { PlayerStats } from './components/PlayerStats'
import {
  DiceRoll,
  Game,
  HistoryEntry,
  Player,
  Scenario,
} from './types/gameTypes'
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

  const [initialLoading, setInitialLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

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

  // Charger les scénarios disponibles au démarrage
  useEffect(() => {
    const init = async () => {
      try {
        setInitialLoading(true)
        const list = await GameApi.getScenarios()
        setScenarios(list)
        if (list.length > 0) {
          setSelectedScenarioId(list[0].id)
          setSelectedRoleName(list[0].roles[0]?.name ?? '')
        }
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

  // Créer la partie, le joueur, tirer les initiales puis rafraîchir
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
      await GameApi.rollInitiative(newGame.id)
      await refreshGameState(newGame.id)
    } catch (err) {
      setError('Erreur lors de la création de la partie : ' + errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  // Jouer le tour du maître de jeu (IA)
  const playAiTurn = async () => {
    if (!game) return
    try {
      setBusy(true)
      setError(null)
      await GameApi.playAiTurn(game.id)
      await refreshGameState(game.id)
    } catch (err) {
      setError('Le maître de jeu n’a pas pu jouer son tour : ' + errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  // Tour du joueur : option choisie → jet de dé animé → tour de l'IA
  const chooseOption = async (optionId: number) => {
    if (!game || busy) return
    try {
      setBusy(true)
      setError(null)
      const result = await GameApi.playPlayerTurn(game.id, optionId)

      // Le dé s'anime ; le maître de jeu n'est appelé qu'après
      setDice(result.dice)
      await waitForDice()
      setDice(null)

      await GameApi.playAiTurn(game.id)
      await refreshGameState(game.id)
    } catch (err) {
      setError('Erreur lors du tour : ' + errorMessage(err))
    } finally {
      setDice(null)
      setBusy(false)
    }
  }

  const resetToMenu = () => {
    setGame(null)
    setPlayers([])
    setHistory([])
    setError(null)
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
      <Container className="mt-5 text-center">
        <h2>Bienvenue dans RPG AI Game</h2>
        <p className="text-muted">
          Choisissez un scénario et un personnage pour commencer l&apos;aventure.
        </p>

        {error && (
          <Alert variant="danger" className="text-start mx-auto" style={{ maxWidth: 560 }}>
            {error}
          </Alert>
        )}

        {scenarios.length === 0 ? (
          <Alert variant="warning" className="text-start mx-auto" style={{ maxWidth: 560 }}>
            Aucun scénario disponible. Le backend en crée un au démarrage
            (« L&apos;île des dinosaures ») : vérifiez que le backend tourne.
          </Alert>
        ) : (
          <Card className="card-glow text-start mx-auto p-3" style={{ maxWidth: 560 }}>
            <Form.Group className="mb-3" controlId="scenarioSelect">
              <Form.Label>Scénario</Form.Label>
              <Form.Select
                value={selectedScenarioId}
                onChange={(e) => {
                  setSelectedScenarioId(e.target.value)
                  const next = scenarios.find((s) => s.id === e.target.value)
                  setSelectedRoleName(next?.roles[0]?.name ?? '')
                }}
              >
                {scenarios.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.mode})
                  </option>
                ))}
              </Form.Select>
            </Form.Group>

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
  const currentPlayer =
    players.find((p) => p.id === game.current_player_id) ?? null
  const lastAssistant = [...history]
    .reverse()
    .find((h) => h.action_role === 'assistant')
  const currentOptions = lastAssistant?.result.options ?? []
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
            <Badge bg="secondary">{scenario?.name ?? 'Partie en cours'}</Badge>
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
        </div>

        {error && (
          <Alert variant="danger" dismissible onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        <Row className="g-4">
          <Col md={8}>
            <GameBoard game={game} history={history} />

            {gameOver ? (
              <Alert variant="success" className="mt-3">
                <h5>🏁 Partie terminée !</h5>
                <p className="mb-2">
                  Les joueurs ont atteint l&apos;objectif du scénario.
                </p>
                <Button variant="outline-success" onClick={resetToMenu}>
                  Retour au menu
                </Button>
              </Alert>
            ) : isPlayerTurn ? (
              currentOptions.length > 0 ? (
                <ActionOptions
                  options={currentOptions}
                  player={currentPlayer ?? players[0]}
                  onSelectOption={chooseOption}
                  disabled={busy}
                />
              ) : (
                <Button variant="primary" size="lg" onClick={playAiTurn} disabled={busy}>
                  {busy ? (
                    <>
                      <Spinner as="span" animation="border" size="sm" role="status" aria-hidden="true" />
                      {' '}Le maître de jeu joue...
                    </>
                  ) : (
                    'Continuer l’aventure'
                  )}
                </Button>
              )
            ) : (
              <div className="d-grid gap-2 mt-3">
                <Button variant="primary" size="lg" onClick={playAiTurn} disabled={busy}>
                  {busy ? (
                    <>
                      <Spinner as="span" animation="border" size="sm" role="status" aria-hidden="true" />
                      {' '}Le maître de jeu prépare la suite...
                    </>
                  ) : (
                    '🎲 Jouer le tour du maître de jeu'
                  )}
                </Button>
              </div>
            )}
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
    </>
  )
}

export default App