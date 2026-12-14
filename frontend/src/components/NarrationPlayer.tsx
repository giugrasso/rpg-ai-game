import { Button, Form } from 'react-bootstrap'
import { useTranslated } from '../i18n/useTranslation'
import { Tr } from '../i18n/Tr'
import { useNarration } from '../state/useNarration'

/**
 * Contrôles de lecture vocale de la narration (Web Speech API) :
 * écoute, pause/reprise, réécoute depuis le début, choix de la voix, et
 * case « Lecture automatique » (lecture au survol de la zone de jeu).
 * Le composant ne s'affiche pas si le navigateur ne propose pas de
 * synthèse vocale ou s'il n'y a pas encore de narration.
 */
export function NarrationPlayer() {
  const {
    supported,
    text,
    state,
    target,
    segmentIndex,
    segmentCount,
    voices,
    voiceURI,
    selectVoice,
    autoRead,
    setAutoRead,
    play,
    pause,
    resume,
    stop,
  } = useNarration()

  const listenLabel = useTranslated('Listen to the narration')
  const pauseLabel = useTranslated('Pause the narration')
  const stopLabel = useTranslated('Stop the narration')
  const resumeLabel = useTranslated('Resume the narration')
  const replayLabel = useTranslated('Listen to the narration again from the beginning')
  const voiceLabel = useTranslated('Narration voice')
  const autoReadTitle = useTranslated(
    'Hovering the narration or the options: playback starts or resumes. Leaving the area: it pauses.'
  )

  if (!supported || !text) return null

  // Le choix mémorisé peut ne plus exister (voix absente après un
  // changement de système) : on retombe alors sur « Voix auto ».
  const selectedURI = voices.some((v) => v.voiceURI === voiceURI)
    ? (voiceURI ?? '')
    : ''

  return (
    <div className="d-flex align-items-center flex-wrap gap-2 mb-3 narration-player">
      {state === 'idle' && (
        <Button size="sm" onClick={play} aria-label={listenLabel}>
          🔊 <Tr text="Listen" />
        </Button>
      )}

      {state === 'playing' && (
        <>
          <Button
            size="sm"
            variant="outline-primary"
            onClick={pause}
            aria-label={pauseLabel}
          >
            ⏸ <Tr text="Pause" />
          </Button>
          <Button
            size="sm"
            variant="outline-danger"
            onClick={stop}
            aria-label={stopLabel}
          >
            ■ <Tr text="Stop" />
          </Button>
        </>
      )}

      {state === 'paused' && (
        <>
          <Button
            size="sm"
            onClick={resume}
            aria-label={resumeLabel}
          >
            ▶ <Tr text="Resume" />
          </Button>
          <Button
            size="sm"
            variant="outline-danger"
            onClick={stop}
            aria-label={stopLabel}
          >
            ■ <Tr text="Stop" />
          </Button>
        </>
      )}

      {/* Réécoute : repart toujours depuis le début de la narration. */}
      {state !== 'idle' && (
        <Button
          size="sm"
          variant="outline-primary"
          onClick={play}
          aria-label={replayLabel}
        >
          ↺ <Tr text="Replay" />
        </Button>
      )}

      {/* Choix de la voix : automatique (neuronale de préférence) ou voix précise. */}
      {voices.length > 0 && (
        <Form.Select
          size="sm"
          className="narration-voice-select"
          aria-label={voiceLabel}
          value={selectedURI}
          onChange={(event) => selectVoice(event.target.value || null)}
        >
          <option value="">
            <Tr text="Auto voice (recommended)" />
          </option>
          {voices.map((voice) => (
            <option key={voice.voiceURI} value={voice.voiceURI}>
              {voice.name}
            </option>
          ))}
        </Form.Select>
      )}

      {/* Lecture au survol : la narration démarre/reprend au passage de la
          souris sur la zone de jeu, et se met en pause au départ. */}
      <Form.Check
        type="checkbox"
        id="narration-auto-read"
        className="narration-autoread"
        label={<Tr text="Auto-read" />}
        checked={autoRead}
        onChange={(event) => setAutoRead(event.target.checked)}
        title={autoReadTitle}
      />

      {/* Progression de la narration principale (masquée pendant qu'une
          option est énoncée : sa position n'a plus de sens). */}
      {target === 'main' && state !== 'idle' && segmentCount > 0 && (
        <span className="narration-progress" aria-hidden="true">
          {state === 'playing' && <span className="narration-live" />}
          {Math.min(segmentIndex, segmentCount)} / {segmentCount}
        </span>
      )}
    </div>
  )
}