import { Button, Form } from 'react-bootstrap'
import { useNarrationAudio } from '../hooks/useNarrationAudio'

interface NarrationPlayerProps {
  text: string | undefined
}

/**
 * Contrôles de lecture vocale de la narration (Web Speech API) :
 * écoute, pause/reprise, réécoute depuis le début, et choix de la voix.
 * Le composant ne s'affiche pas si le navigateur ne propose pas de
 * synthèse vocale.
 */
export function NarrationPlayer({ text }: NarrationPlayerProps) {
  const {
    supported,
    state,
    segmentIndex,
    segmentCount,
    voices,
    voiceURI,
    selectVoice,
    play,
    pause,
    resume,
    stop,
  } = useNarrationAudio(text)

  if (!supported || !text) return null

  // Le choix mémorisé peut ne plus exister (voix absente après un
  // changement de système) : on retombe alors sur « Voix auto ».
  const selectedURI = voices.some((v) => v.voiceURI === voiceURI)
    ? (voiceURI ?? '')
    : ''

  return (
    <div className="d-flex align-items-center flex-wrap gap-2 mb-3 narration-player">
      {state === 'idle' && (
        <Button size="sm" onClick={play} aria-label="Écouter la narration">
          🔊 Écouter
        </Button>
      )}

      {state === 'playing' && (
        <>
          <Button
            size="sm"
            variant="outline-primary"
            onClick={pause}
            aria-label="Mettre la narration en pause"
          >
            ⏸ Pause
          </Button>
          <Button
            size="sm"
            variant="outline-danger"
            onClick={stop}
            aria-label="Arrêter la narration"
          >
            ■ Arrêter
          </Button>
        </>
      )}

      {state === 'paused' && (
        <>
          <Button
            size="sm"
            onClick={resume}
            aria-label="Reprendre la narration"
          >
            ▶ Reprendre
          </Button>
          <Button
            size="sm"
            variant="outline-danger"
            onClick={stop}
            aria-label="Arrêter la narration"
          >
            ■ Arrêter
          </Button>
        </>
      )}

      {/* Réécoute : repart toujours depuis le début de la narration. */}
      {state !== 'idle' && (
        <Button
          size="sm"
          variant="outline-primary"
          onClick={play}
          aria-label="Réécouter la narration depuis le début"
        >
          ↺ Réécouter
        </Button>
      )}

      {/* Choix de la voix : automatique (neuronale de préférence) ou voix précise. */}
      {voices.length > 0 && (
        <Form.Select
          size="sm"
          className="narration-voice-select"
          aria-label="Voix de la narration"
          value={selectedURI}
          onChange={(event) => selectVoice(event.target.value || null)}
        >
          <option value="">Voix auto (recommandée)</option>
          {voices.map((voice) => (
            <option key={voice.voiceURI} value={voice.voiceURI}>
              {voice.name}
            </option>
          ))}
        </Form.Select>
      )}

      {state !== 'idle' && segmentCount > 0 && (
        <span className="narration-progress" aria-hidden="true">
          {state === 'playing' && <span className="narration-live" />}
          {Math.min(segmentIndex, segmentCount)} / {segmentCount}
        </span>
      )}
    </div>
  )
}
