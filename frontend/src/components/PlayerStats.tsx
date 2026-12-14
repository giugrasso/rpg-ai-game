import { Badge, Card, ProgressBar } from 'react-bootstrap'
import { Player, PlayerItem } from '../types/gameTypes'
import { useTranslated } from '../i18n/useTranslation'
import { Tr } from '../i18n/Tr'

interface PlayerStatsProps {
  player: Player
}

/** Majuscule initiale d'une clé de stat avant traduction. */
function statLabel(stat: string): string {
  return stat.charAt(0).toUpperCase() + stat.slice(1)
}

export function PlayerStats({ player }: PlayerStatsProps) {
  return (
    <Card className="card-glow">
      <Card.Header className="dnd-title">
        <Tr text="Character" />
      </Card.Header>
      <Card.Body>
        <div className="text-center mb-3">
          <h4 className="stat-value mb-1">{player.display_name}</h4>
          <div className="badge stat-badge fs-6">
            <Tr text={player.role} />
          </div>
          {!player.alive && (
            <div className="mt-2">
              <Badge bg="danger">
                <Tr text="Out of combat" />
              </Badge>
            </div>
          )}
        </div>

        <div className="stats-container mb-4">
          <div className="mb-3">
            <div className="d-flex justify-content-between mb-1">
              <span className="stat-name">
                <Tr text="Health" />
              </span>
              <span className="stat-value">{player.hp.toFixed(1)}/100</span>
            </div>
            <ProgressBar
              variant="danger"
              now={player.hp}
              max={100}
              className="mb-3"
              style={{ height: '20px' }}
            />

            <div className="d-flex justify-content-between mb-1">
              <span className="stat-name">
                <Tr text="Mana" />
              </span>
              <span className="stat-value">{player.mp.toFixed(1)}/100</span>
            </div>
            <ProgressBar
              variant="primary"
              now={player.mp}
              max={100}
              style={{ height: '20px' }}
            />
          </div>
        </div>

        <div className="d-flex justify-content-between mb-3">
          <span className="stat-name">
            <Tr text="Initiative" />
          </span>
          <span className="stat-value">{player.initiative}</span>
        </div>

        <Card className="stats-container">
          <Card.Header className="dnd-title">
            <Tr text="Stats" />
          </Card.Header>
          <Card.Body>
            <div className="stat-grid">
              {Object.entries(player.stats).map(([stat, value]) => (
                <div key={stat} className="stat-item">
                  <span className="stat-name">
                    <Tr text={statLabel(stat)} />
                  </span>
                  <span className="stat-value">{value}</span>
                </div>
              ))}
            </div>
          </Card.Body>
        </Card>

        <Card className="stats-container mt-3">
          <Card.Header className="dnd-title">
            <Tr text="Inventory" />
            {player.items?.length ? ` (${player.items.length})` : ''}
          </Card.Header>
          <Card.Body>
            {player.items?.length ? (
              <div className="d-flex flex-wrap gap-1">
                {player.items.map((item, index) => (
                  <ItemBadge key={`${item.name}-${index}`} item={item} />
                ))}
              </div>
            ) : (
              <span className="stat-name">
                <Tr text="No items yet." />
              </span>
            )}
            <div className="stat-name mt-2 small">
              <Tr text="Hover an item to see its description." />
            </div>
          </Card.Body>
        </Card>
      </Card.Body>
    </Card>
  )
}

/** Badge d'objet de l'inventaire : nom et description traduits. */
function ItemBadge({ item }: { item: PlayerItem }) {
  const name = useTranslated(item.name)
  const description = useTranslated(item.description)
  return (
    <span
      className={`badge stat-badge ${
        item.origin === 'trouve' ? 'item-found' : 'item-start'
      }`}
      title={description || undefined}
    >
      {name}
    </span>
  )
}