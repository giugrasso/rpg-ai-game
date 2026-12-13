import { Badge, Card, ProgressBar } from 'react-bootstrap'
import { Player } from '../types/gameTypes'

interface PlayerStatsProps {
  player: Player
}

export function PlayerStats({ player }: PlayerStatsProps) {
  return (
    <Card className="card-glow">
      <Card.Header className="dnd-title">Personnage</Card.Header>
      <Card.Body>
        <div className="text-center mb-3">
          <h4 className="stat-value mb-1">{player.display_name}</h4>
          <div className="badge stat-badge fs-6">{player.role}</div>
          {!player.alive && (
            <div className="mt-2">
              <Badge bg="danger">Hors de combat</Badge>
            </div>
          )}
        </div>

        <div className="stats-container mb-4">
          <div className="mb-3">
            <div className="d-flex justify-content-between mb-1">
              <span className="stat-name">Points de vie</span>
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
              <span className="stat-name">Mana</span>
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
          <span className="stat-name">Initiative</span>
          <span className="stat-value">{player.initiative}</span>
        </div>

        <Card className="stats-container">
          <Card.Header className="dnd-title">Statistiques</Card.Header>
          <Card.Body>
            <div className="stat-grid">
              {Object.entries(player.stats).map(([stat, value]) => (
                <div key={stat} className="stat-item">
                  <span className="stat-name">
                    {stat.charAt(0).toUpperCase() + stat.slice(1)}
                  </span>
                  <span className="stat-value">{value}</span>
                </div>
              ))}
            </div>
          </Card.Body>
        </Card>

        <Card className="stats-container mt-3">
          <Card.Header className="dnd-title">
            Inventaire
            {player.items?.length ? ` (${player.items.length})` : ''}
          </Card.Header>
          <Card.Body>
            {player.items?.length ? (
              <div className="d-flex flex-wrap gap-1">
                {player.items.map((item, index) => (
                  <span
                    key={`${item.name}-${index}`}
                    className={`badge stat-badge ${
                      item.origin === 'trouve' ? 'item-found' : 'item-start'
                    }`}
                    title={item.description || undefined}
                  >
                    {item.name}
                  </span>
                ))}
              </div>
            ) : (
              <span className="stat-name">Aucun objet pour l'instant.</span>
            )}
            <div className="stat-name mt-2 small">
              Survolez un objet pour sa description.
            </div>
          </Card.Body>
        </Card>
      </Card.Body>
    </Card>
  )
}