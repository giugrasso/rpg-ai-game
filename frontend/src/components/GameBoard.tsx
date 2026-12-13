import { Badge, Card } from 'react-bootstrap'
import { Game, HistoryEntry } from '../types/gameTypes'
import { NarrationPlayer } from './NarrationPlayer'

interface GameBoardProps {
  game: Game
  history: HistoryEntry[]
}

export function GameBoard({ game, history }: GameBoardProps) {
  const assistantEntries = history.filter((h) => h.action_role === 'assistant')
  const lastNarration =
    assistantEntries.length > 0
      ? assistantEntries[assistantEntries.length - 1].result.narration
      : undefined

  // Journal lisible : on exclut l'entrée initiale (prompt brut, player_id=null)
  const logEntries = history.filter((h) => h.player_id !== null)

  return (
    <Card className="card-glow mb-4">
      <Card.Header>
        <div className="d-flex justify-content-between align-items-center">
          <span className="stat-value">Tour {game.actual_turn}</span>
          <Badge
            bg={game.active ? 'primary' : 'secondary'}
            className="ms-2 stat-badge"
          >
            {!game.active
              ? 'Partie terminée'
              : game.phase === 'PLAYER'
                ? 'Au tour des joueurs'
                : 'Au tour du MJ'}
          </Badge>
        </div>
      </Card.Header>
      <Card.Body>
        <Card.Title className="dnd-title">Narration</Card.Title>
        <div className="parchment-effect narration-text p-3 mb-3">
          {lastNarration || "La partie va commencer..."}
        </div>

        <NarrationPlayer text={lastNarration} />

        {logEntries.length > 0 && (
          <>
            <Card.Subtitle className="mb-2 adventure-log-title">
              Historique de l&apos;aventure
            </Card.Subtitle>
            <div style={{ maxHeight: '240px', overflowY: 'auto' }}>
              {logEntries.map((entry) => (
                <div key={entry.id} className="mb-2 pb-2 border-bottom border-secondary">
                  <div className="d-flex justify-content-between align-items-center">
                    <Badge
                      bg={entry.action_role === 'assistant' ? 'info' : 'secondary'}
                      className="stat-badge"
                    >
                      {entry.action_role === 'assistant' ? 'Maître de jeu' : 'Joueur'}
                    </Badge>
                    <span className="log-time">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="log-text mt-1">
                    {(entry.result.narration ?? '').slice(0, 300)}
                    {(entry.result.narration ?? '').length > 300 ? '…' : ''}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Card.Body>
    </Card>
  )
}