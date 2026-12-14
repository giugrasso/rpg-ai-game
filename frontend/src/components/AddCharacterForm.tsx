import { useEffect, useState } from 'react'
import { Button, Form, Spinner } from 'react-bootstrap'
import { Scenario } from '../types/gameTypes'
import { Tr } from '../i18n/Tr'

interface AddCharacterFormProps {
  scenario: Scenario
  /** Noms des profils déjà attribués dans la partie (un profil par joueur). */
  takenRoles: string[]
  /** Appelé à la validation : le parent crée le personnage et rafraîchit. */
  onSubmit: (playerName: string, roleName: string) => Promise<void>
  disabled?: boolean
  ctaLabel?: string
}

/**
 * Formulaire « ajouter un personnage » (rassemblement coopératif) : nom du
 * joueur + profil issu du scénario. Les profils déjà attribués sont écartés
 * — un personnage et un profil par joueur.
 *
 * Le nom du profil affiché est traduit, mais la valeur soumise au backend
 * reste le nom source (clé d'attribution du profil).
 */
export function AddCharacterForm({
  scenario,
  takenRoles,
  onSubmit,
  disabled = false,
  ctaLabel = 'Add character',
}: AddCharacterFormProps) {
  const taken = new Set(takenRoles.map((r) => r.trim().toLowerCase()))
  const availableRoles = scenario.roles.filter(
    (r) => !taken.has(r.name.trim().toLowerCase())
  )

  const [playerName, setPlayerName] = useState('')
  const [roleName, setRoleName] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Sélection par défaut : premier profil disponible ; on réajuste si la
  // liste change (profil pris, scénario différent...).
  useEffect(() => {
    if (!availableRoles.some((r) => r.name === roleName)) {
      setRoleName(availableRoles[0]?.name ?? '')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenario.id, takenRoles.join('|')])

  const canSubmit =
    !disabled &&
    !submitting &&
    playerName.trim().length > 0 &&
    availableRoles.length > 0

  const submit = async () => {
    if (!canSubmit) return
    setSubmitting(true)
    try {
      await onSubmit(playerName.trim(), roleName)
      setPlayerName('')
    } finally {
      setSubmitting(false)
    }
  }

  if (availableRoles.length === 0) {
    return (
      <p className="text-hint mb-0">
        <Tr text="Every role of the scenario is taken — the game already has its maximum number of characters." />
      </p>
    )
  }

  return (
    <div className="d-flex flex-wrap gap-2 align-items-end">
      <Form.Group className="flex-grow-1" style={{ minWidth: 160 }}>
        <Form.Label className="mb-1">
          <Tr text="Player name" />
        </Form.Label>
        <Form.Control
          type="text"
          value={playerName}
          onChange={(e) => setPlayerName(e.target.value)}
          placeholder="Adventurer"
          disabled={disabled || submitting}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit()
          }}
        />
      </Form.Group>
      <Form.Group style={{ minWidth: 160 }}>
        <Form.Label className="mb-1">
          <Tr text="Role" />
        </Form.Label>
        <Form.Select
          value={roleName}
          onChange={(e) => setRoleName(e.target.value)}
          disabled={disabled || submitting}
        >
          {availableRoles.map((r) => (
            <option key={r.id} value={r.name}>
              <Tr text={r.name} />
            </option>
          ))}
        </Form.Select>
      </Form.Group>
      <Button
        variant="outline-primary"
        onClick={submit}
        disabled={!canSubmit}
        className="mb-1"
      >
        {submitting ? (
          <>
            <Spinner as="span" animation="border" size="sm" role="status" aria-hidden="true" />
            {' '}...
          </>
        ) : (
          <Tr text={ctaLabel} />
        )}
      </Button>
    </div>
  )
}