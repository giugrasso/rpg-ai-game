import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useNarrationAudio } from '../hooks/useNarrationAudio'
import { useTranslation } from '../i18n/useTranslation'
import { NarrationContext, useNarration, type NarrationContextValue } from './useNarration'

const AUTO_READ_KEY = 'rpg-narration-auto-read'
// Délai avant pause au sort de la zone : couvre le léger intervalle entre
// deux zones adjacentes sans couper la lecture.
const LEAVE_GRACE_MS = 200

/**
 * Fournit la lecture vocale de la narration (hook `useNarrationAudio`) ainsi
 * que le mode « lecture au survol » à tout l'écran de jeu : le lecteur
 * (NarrationPlayer), la zone de survol (NarrationHoverZone) et le case à
 * cocher partagent le même état.
 *
 * Le texte reçu est déjà traduit vers la langue du joueur ; la langue est
 * récupérée dans le contexte de traduction pour orienter la voix et la locale
 * de la synthèse.
 */
export function NarrationProvider({
  text,
  children,
}: {
  text?: string
  children: ReactNode
}) {
  const { language } = useTranslation()
  const audio = useNarrationAudio(text, language)
  const [autoRead, setAutoReadState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTO_READ_KEY) !== '0'
    } catch {
      return true
    }
  })
  const leaveTimerRef = useRef<number | null>(null)
  // Références vers l'état courant : les callbacks de survol (stables)
  // lisent toujours la valeur à jour, y compris dans le différé de pause.
  const audioRef = useRef(audio)
  audioRef.current = audio
  const autoReadRef = useRef(autoRead)
  autoReadRef.current = autoRead

  const setAutoRead = useCallback((value: boolean) => {
    setAutoReadState(value)
    try {
      localStorage.setItem(AUTO_READ_KEY, value ? '1' : '0')
    } catch {
      /* localStorage indisponible */
    }
    // Désactiver le mode survol ne coupe pas une lecture déjà en cours.
  }, [])

  const clearLeaveTimer = useCallback(() => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current)
      leaveTimerRef.current = null
    }
  }, [])

  const hoverMain = useCallback(() => {
    if (!autoReadRef.current) return
    clearLeaveTimer()
    audioRef.current.resumeMain()
  }, [clearLeaveTimer])

  const hoverOption = useCallback((optionText: string) => {
    if (!autoReadRef.current) return
    clearLeaveTimer()
    audioRef.current.speakOption(optionText)
  }, [clearLeaveTimer])

  const hoverLeave = useCallback(() => {
    if (!autoReadRef.current) return
    clearLeaveTimer()
    // Petite latence : laisser la souris rejoindre une zone voisine sans
    // couper la lecture (sinon pause puis reprise immédiates).
    leaveTimerRef.current = window.setTimeout(() => {
      leaveTimerRef.current = null
      // Relire l'état au moment du tir : une lecture arrêtée entre-temps
      // (bouton « Arrêter », nouvelle narration) ne doit pas être « repause ».
      const { state, pause } = audioRef.current
      if (state === 'playing') pause()
    }, LEAVE_GRACE_MS)
  }, [clearLeaveTimer])

  const value = useMemo<NarrationContextValue>(
    () => ({
      ...audio,
      text,
      autoRead,
      setAutoRead,
      hoverMain,
      hoverOption,
      hoverLeave,
    }),
    [audio, text, autoRead, setAutoRead, hoverMain, hoverOption, hoverLeave]
  )

  return (
    <NarrationContext.Provider value={value}>{children}</NarrationContext.Provider>
  )
}

/**
 * Zone de survol de l'écran de jeu : lorsque la « lecture automatique » est
 * active, le passage de la souris déclenche (ou reprend) la narration
 * principale, et le départ de la souris la met en pause. Les options, qu'elle
 * contient, gèrent leur propre survol (`hoverOption`) pour être énoncées.
 */
export function NarrationHoverZone({ children }: { children: ReactNode }) {
  const { hoverMain, hoverLeave } = useNarration()
  return (
    <div onMouseEnter={hoverMain} onMouseLeave={hoverLeave}>
      {children}
    </div>
  )
}
