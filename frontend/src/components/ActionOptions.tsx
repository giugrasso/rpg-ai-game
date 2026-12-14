import { Button, Card } from 'react-bootstrap'
import { Option, Player } from '../types/gameTypes'
import { useTranslated } from '../i18n/useTranslation'
import { Tr } from '../i18n/Tr'
import { useNarration } from '../state/useNarration'
import { repairMarkdownMarkers } from '../utils/markdown'
import { Markdown } from './Markdown'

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
  return (
    <Card className="card-glow mb-4">
      <Card.Header className="dnd-title">
        <Tr text="Available options" />
      </Card.Header>
      <Card.Body>
        <div className="d-grid gap-3">
          {options.map((option) => (
            <OptionCard
              key={option.id}
              option={option}
              player={player}
              onSelectOption={onSelectOption}
              disabled={disabled}
            />
          ))}
        </div>
      </Card.Body>
    </Card>
  )
}

/** Détermine le type d'option pour le style. */
function getOptionType(option: Option): 'danger' | 'success' | 'neutral' {
  if (option.health_point_change < 0) return 'danger'
  if (option.health_point_change > 0 || option.mana_point_change > 0)
    return 'success'
  return 'neutral'
}

/**
 * Une option de jeu. Composant à part entière : la description doit être
 * traduite (hooks en tête de composant — impossible dans un `.map()`), et
 * c'est le texte TRADUIT qui est affiché et énoncé au survol.
 */
function OptionCard({
  option,
  player,
  onSelectOption,
  disabled,
}: {
  option: Option
  player: Player
  onSelectOption: (optionId: number) => void
  disabled: boolean
}) {
  // Lecture vocale au survol : chaque option énonce sa description traduite
  // (la narration principale reprend sa position une fois la souris revenue).
  const { hoverOption } = useNarration()
  // Le markdown traverse la traduction brut (markdown-it l'interprétera à
  // l'affichage) ; les marqueurs éventuellement cassés par le traducteur
  // sont resserres. La voix passe par `renderPlainText` : jamais de syntaxe.
  const description = repairMarkdownMarkers(useTranslated(option.description))
  const successTitle = useTranslated(
    'Progress gained toward the objective on success'
  )
  const rewardTitle = useTranslated('Reward on success')
  const lossTitle = useTranslated('Loss on failure, amplified by the risk')
  const lossTitleMp = useTranslated('Loss on failure')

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
      className={`option-card option-${getOptionType(option)} ${
        disabled ? 'opacity-50' : ''
      }`}
      data-narration-option
      onMouseEnter={() => hoverOption(description)}
      onClick={() => !disabled && onSelectOption(option.id)}
      style={disabled ? { pointerEvents: 'none' } : undefined}
    >
      <div className="d-flex flex-column">
        <Markdown text={description} as="div" className="fw-bold mb-2" />

        <div className="d-flex justify-content-between align-items-center mt-2">
          <div className="stat-details">
            <span className="stat-value me-2">
              <Tr text="Estimated success:" /> {effectiveTarget}%
            </span>

            {gain > 0 && (
              <span
                className="badge stat-badge me-1"
                title={successTitle}
              >
                +{gain} <Tr text="on success" />
              </span>
            )}

            {statValue !== undefined && (
              <span className="badge stat-badge me-1">
                <Tr text={option.related_stat} /> {statValue}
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
                title={rewardTitle}
              >
                <Tr text="Success:" /> +
                {(option.health_point_change * 100).toFixed(0)} HP
              </span>
            )}
            {option.health_point_change < 0 && (
              <span
                className="badge bg-danger me-1"
                title={lossTitle}
              >
                <Tr text="Failure:" />{' '}
                {(option.health_point_change * 100).toFixed(0)} HP
              </span>
            )}

            {option.mana_point_change > 0 && (
              <span
                className="badge bg-info me-1"
                title={rewardTitle}
              >
                <Tr text="Success:" /> +
                {(option.mana_point_change * 100).toFixed(0)} mana
              </span>
            )}
            {option.mana_point_change < 0 && (
              <span
                className="badge bg-danger me-1"
                title={lossTitleMp}
              >
                <Tr text="Failure:" />{' '}
                {(option.mana_point_change * 100).toFixed(0)} mana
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
            <Tr text="Choose" />
          </Button>
        </div>
      </div>
    </div>
  )
}