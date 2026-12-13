import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

export type NarrationState = 'idle' | 'playing' | 'paused'

// Longueur au-delà de laquelle un énoncé risque d'être coupé par le moteur
// (~15 s de parole) : au-delà, on active le garde-fou pause()/resume().
const LONG_UTTERANCE_CHARS = 250
// Intervalle du garde-fou : sous la limite des ~15 s des moteurs vulnérables.
const KEEPALIVE_INTERVAL_MS = 12000
// Paragraphes lus tels quels ; au-delà, on découpe aux frontières de phrases.
const MAX_PARAGRAPH_CHARS = 600

/**
 * Découpe la narration en unités de lecture : chaque **paragraphe** devient
 * un segment énoncé d'un seul tenant, pour que le narrateur le lise d'une
 * traite (prosodie naturelle, sans coupure en milieu de phrase).
 *
 * Un paragraphe très long (> `maxLen`) est regroupé par **phrases complètes**
 * (jamais coupé en plein milieu) en segments restant sous `maxLen`.
 */
export function splitIntoSegments(text: string, maxLen = MAX_PARAGRAPH_CHARS): string[] {
  const segments: string[] = []
  for (const block of text.split(/\n\s*\n/)) {
    const paragraph = block.trim()
    if (!paragraph) continue
    if (paragraph.length <= maxLen) {
      segments.push(paragraph)
      continue
    }
    // Paragraphe très long : on regroupe des phrases entières.
    const sentences = paragraph.split(/(?<=[.!?…])\s+/)
    let current = ''
    for (const sentence of sentences) {
      const candidate = current ? `${current} ${sentence}` : sentence
      if (current && candidate.length > maxLen) {
        segments.push(current)
        current = sentence
      } else {
        current = candidate
      }
    }
    if (current) segments.push(current)
  }
  return segments
}

const VOICE_STORAGE_KEY = 'rpg-narration-voice'

/**
 * Score d'une voix pour un choix automatique « immersif » : une voix
 * française avant tout, puis les voix neuronales (« Natural » / « Online » /
 * « Neural »), nettement moins robotiques que les voix de bureau classiques.
 */
function scoreVoice(voice: SpeechSynthesisVoice): number {
  const name = voice.name.toLowerCase()
  let score = 0
  if (voice.lang.toLowerCase().startsWith('fr')) score += 100
  if (
    name.includes('natural') ||
    name.includes('online') ||
    name.includes('neural')
  ) {
    score += 50
  }
  return score
}

/** Trie les voix : meilleures (françaises + neuronales) en premier. */
function sortVoices(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  return [...voices].sort((a, b) => scoreVoice(b) - scoreVoice(a))
}

/**
 * Lecture vocale d'une narration via la Web Speech API (synthèse du
 * navigateur, aucun service externe) : lecture, pause/reprise, réécoute.
 *
 * Le texte est découpé paragraphe par paragraphe (`splitIntoSegments`) ;
 * `play` repart toujours depuis le début (réécoute), `stop` interrompt. Une
 * nouvelle narration (changement de `text`) arrête la lecture en cours.
 *
 * Un garde-fou `pause()`/`resume()` (toutes les ~12 s) maintient vivants les
 * énoncés longs, contre la coupure à ~15 s de certains moteurs ; il ne
 * s'active que pour les segments longs et respecte une pause utilisateur.
 *
 * Le choix de la voix est automatique (française + neuronale de préférence)
 * mais surchargeable via `selectVoice` ; la sélection est mémorisée
 * (localStorage) et s'applique immédiatement si une lecture est en cours.
 */
export function useNarrationAudio(text: string | undefined) {
  const supported = 'speechSynthesis' in window

  const [state, setState] = useState<NarrationState>('idle')
  const [segmentIndex, setSegmentIndex] = useState(0)
  const [segmentCount, setSegmentCount] = useState(0)
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [voiceURI, setVoiceURI] = useState<string | null>(() => {
    try {
      return localStorage.getItem(VOICE_STORAGE_KEY)
    } catch {
      return null
    }
  })

  const segmentsRef = useRef<string[]>([])
  const indexRef = useRef(0)
  const stoppedRef = useRef(true)
  const voiceRef = useRef<SpeechSynthesisVoice | null>(null)
  const userPausedRef = useRef(false)
  const keepaliveRef = useRef<number | null>(null)

  // Chargement asynchrone des voix (Chrome/Edge déclenchent `voiceschanged`).
  useEffect(() => {
    if (!supported) return
    const synth = window.speechSynthesis
    const load = () => {
      const list = synth.getVoices()
      if (list.length > 0) setVoices(sortVoices(list))
    }
    load()
    synth.addEventListener('voiceschanged', load)
    return () => synth.removeEventListener('voiceschanged', load)
  }, [supported])

  // Voix effective : le choix de l'utilisateur s'il existe toujours, sinon
  // la meilleure voix auto (voices[0], déjà triée).
  const effectiveVoice = useMemo(() => {
    if (voices.length === 0) return null
    const chosen = voiceURI
      ? voices.find((v) => v.voiceURI === voiceURI)
      : undefined
    return chosen ?? voices[0]
  }, [voices, voiceURI])

  // Garde la référence à jour pour la boucle de lecture (synchrone).
  useEffect(() => {
    voiceRef.current = effectiveVoice
  }, [effectiveVoice])

  const clearKeepalive = useCallback(() => {
    if (keepaliveRef.current !== null) {
      window.clearInterval(keepaliveRef.current)
      keepaliveRef.current = null
    }
  }, [])

  const stop = useCallback(() => {
    if (!supported) return
    stoppedRef.current = true
    userPausedRef.current = false
    clearKeepalive()
    window.speechSynthesis.cancel()
    setState('idle')
    setSegmentIndex(0)
  }, [supported, clearKeepalive])

  const speakFrom = useCallback(
    (index: number) => {
      if (!supported) return
      const synth = window.speechSynthesis
      synth.cancel()
      clearKeepalive()
      stoppedRef.current = false
      userPausedRef.current = false
      const segments = segmentsRef.current
      indexRef.current = index
      setSegmentCount(segments.length)
      setSegmentIndex(index + 1)
      setState('playing')

      const speakNext = () => {
        if (stoppedRef.current) return
        const i = indexRef.current
        if (i >= segments.length) {
          // Fin de la narration.
          clearKeepalive()
          setState('idle')
          setSegmentIndex(0)
          return
        }
        setSegmentIndex(i + 1)
        const segment = segments[i]
        const utterance = new SpeechSynthesisUtterance(segment)
        const voice = voiceRef.current
        utterance.lang = voice?.lang ?? 'fr-FR'
        if (voice) utterance.voice = voice

        // Garde-fou : seul un énoncé long (~15 s+) a besoin de rester vivant.
        utterance.onstart = () => {
          if (segment.length <= LONG_UTTERANCE_CHARS) return
          clearKeepalive()
          keepaliveRef.current = window.setInterval(() => {
            if (stoppedRef.current || userPausedRef.current) return
            try {
              synth.pause()
              synth.resume()
            } catch {
              /* moteur réticent : on ignore */
            }
          }, KEEPALIVE_INTERVAL_MS)
        }
        utterance.onend = () => {
          clearKeepalive()
          if (stoppedRef.current) return
          indexRef.current += 1
          speakNext()
        }
        utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
          clearKeepalive()
          // « interrupted » / « canceled » : normaux lors d'un arrêt ou
          // d'une réécoute (l'énoncé en cours est annulé).
          if (event.error === 'interrupted' || event.error === 'canceled') {
            return
          }
          if (!stoppedRef.current) setState('idle')
        }
        synth.speak(utterance)
      }

      // Chrome omet parfois le démarrage immédiat d'un énoncé lancé juste
      // après un cancel() : ce bref délai contourne le problème.
      window.setTimeout(() => {
        if (!stoppedRef.current) speakNext()
      }, 60)
    },
    [supported, clearKeepalive]
  )

  const play = useCallback(() => {
    if (!supported || !text) return
    const segments = splitIntoSegments(text)
    if (segments.length === 0) return
    segmentsRef.current = segments
    speakFrom(0)
  }, [supported, text, speakFrom])

  const pause = useCallback(() => {
    if (!supported) return
    userPausedRef.current = true
    window.speechSynthesis.pause()
    setState('paused')
  }, [supported])

  const resume = useCallback(() => {
    if (!supported) return
    userPausedRef.current = false
    window.speechSynthesis.resume()
    setState('playing')
  }, [supported])

  /**
   * Change la voix : mémorise le choix et, si une lecture est en cours
   * (ou en pause), repart immédiatement du début avec la nouvelle voix —
   * l'utilisateur entend aussitôt le rendu.
   */
  const selectVoice = useCallback(
    (uri: string | null) => {
      setVoiceURI(uri)
      try {
        if (uri) localStorage.setItem(VOICE_STORAGE_KEY, uri)
        else localStorage.removeItem(VOICE_STORAGE_KEY)
      } catch {
        /* localStorage indisponible : le choix ne survivra pas au rechargement */
      }

      // Référence mise à jour de façon synchrone pour un redémarrage immédiat.
      const chosen = uri ? voices.find((v) => v.voiceURI === uri) : undefined
      voiceRef.current = chosen ?? voices[0] ?? null

      if (supported && segmentsRef.current.length > 0 && state !== 'idle') {
        speakFrom(0)
      }
    },
    [voices, supported, speakFrom, state]
  )

  // Nouvelle narration : on arrête la lecture précédente (le lecteur
  // repartira de zéro — réécoute complète du nouveau texte).
  useEffect(() => {
    stop()
  }, [text, stop])

  // Nettoyage au démontage ou au départ de la page.
  useEffect(() => {
    if (!supported) return
    return () => {
      stoppedRef.current = true
      if (keepaliveRef.current !== null) window.clearInterval(keepaliveRef.current)
      window.speechSynthesis.cancel()
    }
  }, [supported])

  return {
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
  }
}
