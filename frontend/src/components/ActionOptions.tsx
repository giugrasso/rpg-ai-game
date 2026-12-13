import { Button, Card } from 'react-bootstrap'
import { Option, Player } from '../types/gameTypes'
import { useNarration } from '../state/useNarration'

interface ActionOptionsProps {
  options: Option[]
  player: Player
  onSelectOption: (optionId: number) => void
  disabled?: boolean
}

export function ActionOptions({
  options,
  player,
  onSelectOption,
  disabled = false,
}: ActionOptionsProps) {
  // Lecture vocale au survol : chaque option énonce sa description (la
  // narration principale reprend sa position une fois la souris revenue).
  const { hoverOption } = useNarration()

  // Déterminer le type d'option pour le style
  const getOptionType = (option: Option) => {
    if (option.health_point_change < 0) return 'danger'
    if (option.health_point_change > 0 || option.mana_point_change > 0) return 'success'
    return 'neutral'
  }

  return (
    <Card className="card-glow mb-4">
      <Card.Header className="dnd-title">Options disponibles</Card.Header>
      <Card.Body>
        <div className="d-grid gap-3">
          {options.map((option) => {
            const statValue = player.stats[option.related_stat]
            // Reflet de la formule du backend : le seuil de base est ajusté
            // par la stat liée à l'option (écart à la moyenne 10, doublé,
            // en points de pourcentage). Une action à taux nul reste
            // impossible, quelle que soit la stat.
            const baseTarget = Math.trunc(option.success_rate * 100)
            const modifier =
              statValue !== undefined && option.success_rate > 0
                ? (statValue - 10) * 2
                : 0
            const effectiveTarget = Math.max(
              0,
              Math.min(100, baseTarget + modifier)
            )
            // Reflet de la formule du backend : plus l'option est risquée,
            // plus elle rapporte de progression en cas de réussite.
            const gain =
              option.success_rate <= 0
                ? 0
                : 1 + Math.floor((1 - option.success_rate) * 4 + 0.5)

            return (
              <div
                key={option.id}
                className={`option-card option-${getOptionType(option)} ${
                  disabled ? 'opacity-50' : ''
                }`}
                data-narration-option
                onMouseEnter={() => hoverOption(option.description)}
                onClick={() => !disabled && onSelectOption(option.id)}
                style={disabled ? { pointerEvents: 'none' } : undefined}
              >
                <div className="d-flex flex-column">
                  <div className="fw-bold mb-2">{option.description}</div>

                  <div className="d-flex justify-content-between align-items-center mt-2">
                    <div className="stat-details">
                      <span className="stat-value me-2">
                        Réussite estimée : {effectiveTarget}%
                      </span>

                      {gain > 0 && (
                        <span
                          className="badge stat-badge me-1"
                          title="Progression vers l'objectif gagnée en cas de réussite"
                        >
                          +{gain} en cas de réussite
                        </span>
                      )}

                      {statValue !== undefined && (
                        <span className="badge stat-badge me-1">
                          {option.related_stat} {statValue}
                          {modifier !== 0 &&
                            ` (${modifier > 0 ? '+' : ''}${modifier})`}
                        </span>
                      )}

                      {/* Enjeux de l'option : valeur positive = récompense
                          en cas de réussite ; valeur négative = perte en
                          cas d'échec (amplifiée par le risque). */}
                      {option.health_point_change > 0 && (
                        <span
                          className="badge bg-success me-1"
                          title="Récompense en cas de réussite"
                        >
                          Réussite : +
                          {(option.health_point_change * 100).toFixed(0)} PV
                        </span>
                      )}
                      {option.health_point_change < 0 && (
                        <span
                          className="badge bg-danger me-1"
                          title="Perte en cas d'échec, amplifiée par le risque"
                        >
                          Échec : {(option.health_point_change * 100).toFixed(0)} PV
                        </span>
                      )}

                      {option.mana_point_change > 0 && (
                        <span
                          className="badge bg-info me-1"
                          title="Récompense en cas de réussite"
                        >
                          Réussite : +
                          {(option.mana_point_change * 100).toFixed(0)} mana
                        </span>
                      )}
                      {option.mana_point_change < 0 && (
                        <span
                          className="badge bg-danger me-1"
                          title="Perte en cas d'échec"
                        >
                          Échec : {(option.mana_point_change * 100).toFixed(0)} mana
                        </span>
                      )}
                    </div>

                    <Button
                      variant="outline-primary"
                      size="sm"
                      disabled={disabled}
                      onClick={(e) => {
                        e.stopPropagation()
                        if (!disabled) onSelectOption(option.id)
                      }}
                    >
                      Choisir
                    </Button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </Card.Body>
    </Card>
  )
}