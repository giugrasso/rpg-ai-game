import { useMemo } from 'react'
import { Badge, Card } from 'react-bootstrap'
import { Game, HistoryEntry } from '../types/gameTypes'
import { splitIntoSegments } from '../hooks/useNarrationAudio'
import { useTranslated } from '../i18n/useTranslation'
import { Tr } from '../i18n/Tr'
import { useNarration } from '../state/useNarration'
import { repairMarkdownMarkers } from '../utils/markdown'
import { Markdown } from './Markdown'
import { NarrationPlayer } from './NarrationPlayer'

interface GameBoardProps {
  game: Game
  history: HistoryEntry[]
  /**
   * Narration principale déjà traduite vers la langue du joueur (le parent la
   * traduit une seule fois : affichage et lecture vocale partagent le même
   * texte, donc les segments surlignés et énoncés restent alignés).
   */
  narration?: string
}

export function GameBoard({ game, history, narration }: GameBoardProps) {
  const { segmentIndex, state, target, hoverMain } = useNarration()
  const lastNarration = narration

  // Journal lisible : on exclut l'entrée initiale (prompt brut, player_id=null)
  const logEntries = history.filter((h) => h.player_id !== null)

  // Découpe identique à celle du moteur vocal : un <p> par segment, pour
  // pouvoir surligner celui en cours de lecture.
  const segments = useMemo(
    () => (lastNarration ? splitIntoSegments(lastNarration) : []),
    [lastNarration]
  )
  // Surlignage uniquement quand la narration principale est lue (pas pendant
  // qu'une option est énoncée, ni au repos). `segmentIndex` est 1-based.
  const activeIndex =
    target === 'main' && state !== 'idle' ? segmentIndex - 1 : -1

  return (
    <Card className="card-glow mb-4">
      <Card.Header>
        <div className="d-flex justify-content-between align-items-center">
          <span className="stat-value">
            <Tr text="Turn" /> {game.actual_turn}
          </span>
          <Badge
            bg={game.active ? 'primary' : 'secondary'}
            className="ms-2 stat-badge"
          >
            {!game.active ? (
              <Tr text="Game over" />
            ) : game.phase === 'PLAYER' ? (
              <Tr text="Players' turn" />
            ) : (
              <Tr text="Game master's turn" />
            )}
          </Badge>
        </div>
      </Card.Header>
      <Card.Body>
        <Card.Title className="dnd-title">Narration</Card.Title>
        <div
          className="parchment-effect narration-text p-3 mb-3"
          onMouseEnter={hoverMain}
        >
          {segments.length > 0 ? (
            segments.map((segment, i) => (
              <Markdown
                key={i}
                text={segment}
                as="p"
                className={
                  i === activeIndex
                    ? 'narration-segment narration-segment-active'
                    : 'narration-segment'
                }
              />
            ))
          ) : (
            lastNarration || <Tr text="The game is about to begin..." />
          )}
        </div>

        <NarrationPlayer />

        {logEntries.length > 0 && (
          <>
            <Card.Subtitle className="mb-2 adventure-log-title">
              <Tr text="Adventure log" />
            </Card.Subtitle>
            <div style={{ maxHeight: '240px', overflowY: 'auto' }}>
              {logEntries.map((entry) => (
                <LogEntryRow key={entry.id} entry={entry} />
              ))}
            </div>
          </>
        )}
      </Card.Body>
    </Card>
  )
}

/**
 * Une ligne du journal d'aventure. Son récit est tronqué à 300 caractères
 * avant traduction (le journal n'affiche qu'un extrait) — la traduction est
 * mise en cache par texte.
 */
function LogEntryRow({ entry }: { entry: HistoryEntry }) {
  // Markdown brut tronqué avant traduction (le journal n'affiche qu'un
  // extrait) ; les marqueurs éventuellement cassés par le traducteur sont
  // resserres pour que markdown-it les réinterprète.
  const source = entry.result.narration ?? ''
  const excerpt = repairMarkdownMarkers(useTranslated(source.slice(0, 300)))
  const truncated = source.length > 300
  return (
    <div className="mb-2 pb-2 border-bottom border-secondary">
      <div className="d-flex justify-content-between align-items-center">
        <Badge
          bg={entry.action_role === 'assistant' ? 'info' : 'secondary'}
          className="stat-badge"
        >
          {entry.action_role === 'assistant' ? (
            <Tr text="Game master" />
          ) : (
            <Tr text="Player" />
          )}
        </Badge>
        <span className="log-time">
          {new Date(entry.timestamp).toLocaleTimeString()}
        </span>
      </div>
      <Markdown
        text={excerpt + (truncated ? '…' : '')}
        as="div"
        className="log-text mt-1"
      />
    </div>
  )
}