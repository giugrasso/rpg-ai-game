import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

export type NarrationState = 'idle' | 'playing' | 'paused'

/**
 * Découpe un texte en segments assez courts pour une lecture vocale fiable.
 *
 * Les moteurs de synthèse du navigateur interrompent les énoncés trop longs
 * (notamment Chrome) : chaque segment reste donc bien sous cette limite.
 * Les phrases sont préservées ; un fragment plus long que `maxLen` est coupé
 * sur une virgule ou une espace.
 */
export function splitIntoSegments(text: string, maxLen = 110): string[] {
  // Fragments atomiques : phrases (ponctuation forte ou saut de ligne),
  // puis coupes internes si une phrase dépasse maxLen.
  const atoms: string[] = []
  for (const sentence of text.split(/(?<=[.!?…])\s+|\n+/)) {
    let rest = sentence
    while (rest.length > maxLen) {
      let cut = rest.lastIndexOf(',', maxLen)
      if (cut < maxLen / 2) cut = rest.lastIndexOf(' ', maxLen)
      if (cut <= 0) cut = maxLen
      atoms.push(rest.slice(0, cut + 1).trim())
      rest = rest.slice(cut + 1)
    }
    if (rest.trim()) atoms.push(rest.trim())
  }

  // Réassemblage : chaque segment reste sous maxLen.
  const segments: string[] = []
  let current = ''
  for (const atom of atoms) {
    const candidate = current ? `${current} ${atom}` : atom
    if (candidate.length > maxLen) {
      if (current) segments.push(current)
      current = atom
    } else {
      current = candidate
    }
  }
  if (current) segments.push(current)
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
 * Le texte est découpé en segments énoncés à la suite ; `play` repart
 * toujours depuis le début (réécoute), `stop` interrompt. Une nouvelle
 * narration (changement de `text`) arrête la lecture en cours.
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

  const stop = useCallback(() => {
    if (!supported) return
    stoppedRef.current = true
    window.speechSynthesis.cancel()
    setState('idle')
    setSegmentIndex(0)
  }, [supported])

  const speakFrom = useCallback(
    (index: number) => {
      if (!supported) return
      const synth = window.speechSynthesis
      synth.cancel()
      stoppedRef.current = false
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
          setState('idle')
          setSegmentIndex(0)
          return
        }
        setSegmentIndex(i + 1)
        const utterance = new SpeechSynthesisUtterance(segments[i])
        const voice = voiceRef.current
        utterance.lang = voice?.lang ?? 'fr-FR'
        if (voice) utterance.voice = voice
        utterance.onend = () => {
          if (stoppedRef.current) return
          indexRef.current += 1
          speakNext()
        }
        utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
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
    [supported]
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
    window.speechSynthesis.pause()
    setState('paused')
  }, [supported])

  const resume = useCallback(() => {
    if (!supported) return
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
