import { createContext, useContext } from 'react'
import type { NarrationState } from '../hooks/useNarrationAudio'

export interface NarrationContextValue {
  /** La narration courante (dernière entrée du maître de jeu). */
  text?: string
  supported: boolean
  state: NarrationState
  segmentIndex: number
  segmentCount: number
  voices: SpeechSynthesisVoice[]
  voiceURI: string | null
  selectVoice: (uri: string | null) => void
  play: () => void
  pause: () => void
  resume: () => void
  stop: () => void
  /** Mode « lecture au survol » : coché par défaut, mémorisé. */
  autoRead: boolean
  setAutoRead: (value: boolean) => void
  /** Souris entre dans la zone de jeu : lance (ou reprend) la lecture. */
  hoverEnter: () => void
  /** Souris quitte la zone de jeu : met la lecture en pause. */
  hoverLeave: () => void
}

export const NarrationContext = createContext<NarrationContextValue | null>(
  null
)

/** Accès au contexte de narration (doit être sous `<NarrationProvider>`). */
export function useNarration(): NarrationContextValue {
  const ctx = useContext(NarrationContext)
  if (!ctx) {
    throw new Error('useNarration doit être utilisé dans <NarrationProvider>')
  }
  return ctx
}
