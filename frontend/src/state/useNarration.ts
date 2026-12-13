import { createContext, useContext } from 'react'
import type { NarrationState, NarrationTarget } from '../hooks/useNarrationAudio'

export interface NarrationContextValue {
  /** La narration courante (dernière entrée du maître de jeu). */
  text?: string
  supported: boolean
  state: NarrationState
  /** Ce que la synthèse énonce actuellement : narration principale ou option. */
  target: NarrationTarget
  segmentIndex: number
  segmentCount: number
  voices: SpeechSynthesisVoice[]
  voiceURI: string | null
  selectVoice: (uri: string | null) => void
  play: () => void
  pause: () => void
  resume: () => void
  stop: () => void
  /** Énonce un texte court (option survolée) sans perdre la position. */
  speakOption: (text: string) => void
  /** Reprend la narration principale là où elle avait été interrompue. */
  resumeMain: () => void
  /** Mode « lecture au survol » : coché par défaut, mémorisé. */
  autoRead: boolean
  setAutoRead: (value: boolean) => void
  /** Souris sur la zone de jeu / la narration : lance ou reprend la lecture. */
  hoverMain: () => void
  /** Souris sur une option : énonce cette option (interrompt la narration). */
  hoverOption: (text: string) => void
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
