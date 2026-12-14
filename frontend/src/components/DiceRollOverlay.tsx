import { useEffect, useState } from 'react'
import { Modal } from 'react-bootstrap'
import { DiceRoll } from '../types/gameTypes'
import { Tr } from '../i18n/Tr'
import { playFailure, playRoll, playSuccess } from '../utils/sfx'

// Durée de la phase « le dé roule », puis du résultat affiché.
const ROLL_MS = 1600
const RESULT_MS = 1900
// Fréquence à laquelle les valeurs défilent pendant que le dé roule.
const FLICKER_MS = 70

interface DiceRollOverlayProps {
  dice: DiceRoll
  /** Appelée une fois le résultat affiché suffisamment longtemps. */
  onFinish: () => void
}

/**
 * Animation du jet de dé qui décide de la réussite d'une option.
 *
 * Le dé « roule » (secousses + valeurs qui défilent) puis s'arrête sur le
 * résultat renvoyé par le backend : vert en cas de réussite, rouge en cas
 * d'échec. Seconde option d'animation respectée : `prefers-reduced-motion`.
 */
export function DiceRollOverlay({ dice, onFinish }: DiceRollOverlayProps) {
  const [rolling, setRolling] = useState(true)
  const [face, setFace] = useState(1)

  useEffect(() => {
    const reduceMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches
    const rollMs = reduceMotion ? 0 : ROLL_MS

    // Cliquetis du dé qui roule (sauté si animation réduite : pas de phase
    // de roule, le résultat s'affiche immédiatement).
    if (rollMs > 0) playRoll()

    let flicker: ReturnType<typeof setInterval> | undefined
    if (rollMs > 0) {
      flicker = setInterval(() => {
        setFace(1 + Math.floor(Math.random() * 100))
      }, FLICKER_MS)
    }

    const stopRolling = setTimeout(() => {
      if (flicker !== undefined) clearInterval(flicker)
      setFace(dice.roll)
      setRolling(false)
      // Retour sonore de la résolution : arpège lumineux ou chute sourde.
      if (dice.success) playSuccess()
      else playFailure()
    }, rollMs)

    const finish = setTimeout(onFinish, rollMs + RESULT_MS)

    return () => {
      if (flicker !== undefined) clearInterval(flicker)
      clearTimeout(stopRolling)
      clearTimeout(finish)
    }
  }, [dice.roll, dice.success, onFinish])

  const tokenClass = rolling
    ? 'dice-rolling'
    : dice.success
      ? 'dice-success'
      : 'dice-failure'

  return (
    <Modal
      show
      centered
      animation={false}
      backdrop="static"
      keyboard={false}
      className="dice-modal"
      aria-labelledby="dice-roll-title"
    >
      <Modal.Body className="text-center">
        <h5 id="dice-roll-title" className="dice-title">
          {rolling ? (
            <Tr text="The die is rolling…" />
          ) : dice.success ? (
            <Tr text="Success!" />
          ) : (
            <Tr text="Failure…" />
          )}
        </h5>

        <div className={`dice-token ${tokenClass}`}>
          <span className="dice-face">{face}</span>
        </div>

        <p className="dice-detail mb-0">
          <Tr text="Rolled" /> <strong>{dice.roll}</strong>{' '}
          <Tr text="against a target of" /> <strong>{dice.target}</strong>
        </p>

        {!rolling && dice.stat && dice.modifier ? (
          <p className="dice-detail mt-2">
            <Tr text={dice.stat} /> <strong>{dice.stat_value}</strong> :{' '}
            <Tr text="base target" /> <strong>{dice.base_target}</strong>{' '}
            <Tr text={dice.modifier > 0 ? 'raised to' : 'lowered to'} />{' '}
            <strong>{dice.target}</strong> ({dice.modifier > 0 ? '+' : ''}
            {dice.modifier})
          </p>
        ) : null}

        {!rolling && dice.success && dice.gain ? (
          <p className="dice-detail mt-2 dice-gain">
            +<strong>{dice.gain}</strong>{' '}
            <Tr text="toward the objective" />
          </p>
        ) : null}

        {!rolling && ((dice.hp_change ?? 0) !== 0 || (dice.mp_change ?? 0) !== 0) ? (
          <p className="dice-detail mt-2">
            {(dice.hp_change ?? 0) !== 0 && (
              <span
                className={`me-2 ${(dice.hp_change ?? 0) > 0 ? 'dice-gain' : 'dice-loss'}`}
              >
                {(dice.hp_change ?? 0) > 0 ? '+' : '−'}
                {Math.abs(dice.hp_change ?? 0).toFixed(0)} HP
              </span>
            )}
            {(dice.mp_change ?? 0) !== 0 && (
              <span
                className={
                  (dice.mp_change ?? 0) > 0 ? 'dice-gain' : 'dice-loss'
                }
              >
                {(dice.mp_change ?? 0) > 0 ? '+' : '−'}
                {Math.abs(dice.mp_change ?? 0).toFixed(0)} mana
              </span>
            )}
          </p>
        ) : null}

        <p
          className={`dice-verdict ${
            rolling ? '' : dice.success ? 'dice-verdict-success' : 'dice-verdict-failure'
          }`}
        >
          {rolling
            ? ''
            : dice.success
              ? <Tr text="The action succeeds." />
              : <Tr text="The action goes awry…" />}
        </p>
      </Modal.Body>
    </Modal>
  )
}