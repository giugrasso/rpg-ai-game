import { useCallback, useEffect, useRef, useState } from 'react'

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

/**
 * Lecture vocale d'une narration via la Web Speech API (synthèse du
 * navigateur, aucun service externe) : lecture, pause/reprise, réécoute.
 *
 * Le texte est découpé en segments énoncés à la suite ; `play` repart
 * toujours depuis le début (réécoute), `stop` interrompt. Une nouvelle
 * narration (changement de `text`) arrête la lecture en cours.
 */
export function useNarrationAudio(text: string | undefined) {
  const supported = 'speechSynthesis' in window

  const [state, setState] = useState<NarrationState>('idle')
  const [segmentIndex, setSegmentIndex] = useState(0)
  const [segmentCount, setSegmentCount] = useState(0)
  const [voicesReady, setVoicesReady] = useState(false)

  const segmentsRef = useRef<string[]>([])
  const indexRef = useRef(0)
  const stoppedRef = useRef(true)
  const voiceRef = useRef<SpeechSynthesisVoice | null>(null)

  // Voix française de préférence ; la liste des voix se charge de façon
  // asynchrone (événement `voiceschanged`, notamment sous Chrome).
  useEffect(() => {
    if (!supported) return
    const synth = window.speechSynthesis
    const pick = () => {
      const voices = synth.getVoices()
      if (voices.length === 0) return
      voiceRef.current =
        voices.find((v) => v.lang.toLowerCase().startsWith('fr')) ?? voices[0]
      setVoicesReady(true)
    }
    pick()
    synth.addEventListener('voiceschanged', pick)
    return () => synth.removeEventListener('voiceschanged', pick)
  }, [supported])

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
        utterance.lang = voiceRef.current?.lang ?? 'fr-FR'
        if (voiceRef.current) utterance.voice = voiceRef.current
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
    voicesReady,
    play,
    pause,
    resume,
    stop,
  }
}