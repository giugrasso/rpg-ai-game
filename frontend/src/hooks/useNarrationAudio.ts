import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { localeFor } from '../i18n/languages'
import { renderPlainText } from '../utils/markdown'

export type NarrationState = 'idle' | 'playing' | 'paused'
/** Ce que la synthèse vocale énonce actuellement : la narration principale
 *  (paragraphe par paragraphe) ou une option survolée (lecture ponctuelle). */
export type NarrationTarget = 'main' | 'option'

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
 * Score d'une voix pour un choix automatique « immersif » : une voix dans la
 * langue lue avant tout (la langue cible de l'interface), puis les voix
 * neuronales (« Natural » / « Online » / « Neural »), nettement moins
 * robotiques que les voix de bureau classiques.
 */
function scoreVoice(voice: SpeechSynthesisVoice, language: string): number {
  const name = voice.name.toLowerCase()
  let score = 0
  const voiceLang = voice.lang.toLowerCase()
  const wanted = language.toLowerCase().split('-')[0]
  if (wanted && voiceLang.startsWith(wanted)) score += 100
  if (
    name.includes('natural') ||
    name.includes('online') ||
    name.includes('neural')
  ) {
    score += 50
  }
  return score
}

/** Trie les voix : meilleures (langue lue + neuronales) en premier. */
function sortVoices(
  voices: SpeechSynthesisVoice[],
  language: string
): SpeechSynthesisVoice[] {
  return [...voices].sort((a, b) => scoreVoice(b, language) - scoreVoice(a, language))
}

/**
 * Lecture vocale d'une narration via la Web Speech API (synthèse du
 * navigateur, aucun service externe).
 *
 * Deux cibles de lecture :
 *  - la **narration principale** (`play`/`resumeMain`) : découpée paragraphe
 *    par paragraphe (`splitIntoSegments`), lue d'une traite ;
 *  - une **option survolée** (`speakOption`) : lecture ponctuelle d'un texte
 *    court, qui interrompt la narration principale **sans perdre sa position**
 *    (`resumeMain` la reprend ensuite).
 *
 * Un compteur de génération (`epochRef`) invalide les énoncés asynchrones
 * obsolètes (boucle de la narration, option) dès qu'une nouvelle lecture
 * démarre — c'est ce qui permet d'enchaîner narration ↔ option sans coupure.
 *
 * Un garde-fou `pause()`/`resume()` (toutes les ~12 s) maintient vivants les
 * énoncés longs, contre la coupure à ~15 s de certains moteurs ; il ne
 * s'active que pour les segments longs et respecte une pause utilisateur.
 *
 * Le choix de la voix est automatique (langue lue + neuronale de préférence)
 * mais surchargeable via `selectVoice` ; la sélection est mémorisée
 * (localStorage) et s'applique immédiatement si une lecture est en cours.
 *
 * `language` est la langue dans laquelle le texte est lu (code de l'API
 * Translator, `en` = langue source) : elle oriente la voix automatique et la
 * locale par défaut de la synthèse.
 */
export function useNarrationAudio(text: string | undefined, language = 'en') {
  const supported = 'speechSynthesis' in window

  const [state, setState] = useState<NarrationState>('idle')
  const [target, setTarget] = useState<NarrationTarget>('main')
  const [segmentIndex, setSegmentIndex] = useState(0)
  const [segmentCount, setSegmentCount] = useState(0)
  // Voix brutes du système ; le tri (voix dans la langue lue d'abord) est
  // recalculé quand la langue change.
  const [rawVoices, setRawVoices] = useState<SpeechSynthesisVoice[]>([])
  const voices = useMemo(
    () => sortVoices(rawVoices, language),
    [rawVoices, language]
  )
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
  // Génération de lecture : incrémentée à chaque nouvel énoncé ; les
  // callbacks async qui ne la portent plus sont ignorées (lecture obsolète).
  const epochRef = useRef(0)
  // Miroirs synchrones de `state`/`target` : la logique de survol s'exécute
  // entre deux rendus et ne peut pas se fier aux valeurs « render ».
  const stateRef = useRef<NarrationState>('idle')
  const targetRef = useRef<NarrationTarget>('main')
  // Vrai quand la narration principale a été lue jusqu'au bout : le survol ne
  // la rejoue pas automatiquement (ça reste le rôle du bouton « Réécouter »).
  const mainFinishedRef = useRef(false)

  const applyState = useCallback((next: NarrationState) => {
    stateRef.current = next
    setState(next)
  }, [])

  const applyTarget = useCallback((next: NarrationTarget) => {
    targetRef.current = next
    setTarget(next)
  }, [])

  // Chargement asynchrone des voix (Chrome/Edge déclenchent `voiceschanged`).
  useEffect(() => {
    if (!supported) return
    const synth = window.speechSynthesis
    const load = () => {
      const list = synth.getVoices()
      if (list.length > 0) setRawVoices(list)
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
    epochRef.current += 1
    stoppedRef.current = true
    userPausedRef.current = false
    mainFinishedRef.current = false
    indexRef.current = 0
    applyTarget('main')
    clearKeepalive()
    window.speechSynthesis.cancel()
    applyState('idle')
    setSegmentIndex(0)
  }, [supported, clearKeepalive, applyState, applyTarget])

  const speakFrom = useCallback(
    (index: number) => {
      if (!supported) return
      const epoch = ++epochRef.current
      const synth = window.speechSynthesis
      synth.cancel()
      clearKeepalive()
      stoppedRef.current = false
      userPausedRef.current = false
      mainFinishedRef.current = false
      applyTarget('main')
      const segments = segmentsRef.current
      indexRef.current = index
      setSegmentCount(segments.length)
      setSegmentIndex(index + 1)
      applyState('playing')

      const speakNext = () => {
        if (epoch !== epochRef.current) return
        if (stoppedRef.current) return
        const i = indexRef.current
        if (i >= segments.length) {
          // Fin de la narration.
          clearKeepalive()
          mainFinishedRef.current = true
          applyState('idle')
          setSegmentIndex(0)
          return
        }
        setSegmentIndex(i + 1)
        // Markdown retiré : le moteur n'énonce que les mots, pas la syntaxe
        // (**gras**, liens, titres…). La découpe restant identique à celle
        // de l'affichage, les paragraphes surlignés restent alignés.
        const speakable = renderPlainText(segments[i])
        if (!speakable) {
          // Segment sans mot énonçable (ex. séparateur `---`) : on passe.
          indexRef.current += 1
          speakNext()
          return
        }
        const utterance = new SpeechSynthesisUtterance(speakable)
        const voice = voiceRef.current
        utterance.lang = voice?.lang ?? localeFor(language)
        if (voice) utterance.voice = voice

        // Garde-fou : seul un énoncé long (~15 s+) a besoin de rester vivant.
        utterance.onstart = () => {
          if (epoch !== epochRef.current) return
          if (speakable.length <= LONG_UTTERANCE_CHARS) return
          clearKeepalive()
          keepaliveRef.current = window.setInterval(() => {
            if (epoch !== epochRef.current) return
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
          if (epoch !== epochRef.current) return
          clearKeepalive()
          if (stoppedRef.current) return
          indexRef.current += 1
          speakNext()
        }
        utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
          if (epoch !== epochRef.current) return
          clearKeepalive()
          // « interrupted » / « canceled » : normaux lors d'un arrêt ou
          // d'une réécoute (l'énoncé en cours est annulé).
          if (event.error === 'interrupted' || event.error === 'canceled') {
            return
          }
          if (!stoppedRef.current) applyState('idle')
        }
        synth.speak(utterance)
      }

      // Chrome omet parfois le démarrage immédiat d'un énoncé lancé juste
      // après un cancel() : ce bref délai contourne le problème.
      window.setTimeout(() => {
        if (epoch !== epochRef.current) return
        if (!stoppedRef.current) speakNext()
      }, 60)
    },
    [supported, clearKeepalive, applyState, applyTarget, language]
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
    applyState('paused')
  }, [supported, applyState])

  const resume = useCallback(() => {
    if (!supported) return
    userPausedRef.current = false
    window.speechSynthesis.resume()
    applyState('playing')
  }, [supported, applyState])

  /**
   * Reprend (ou lance) la **narration principale** :
   *  - déjà en cours de lecture → no-op (évite un redémarrage à vide) ;
   *  - lue jusqu'au bout → no-op (pas de rejeu automatique) ;
   *  - en pause (cible principale) → reprise là où elle s'était arrêtée ;
   *  - sinon (au repos, ou une option était lue) → reprise depuis la position
   *    mémorisée (`indexRef`), sinon depuis le début.
   */
  const resumeMain = useCallback(() => {
    if (!supported || !text) return
    const currentTarget = targetRef.current
    const currentState = stateRef.current
    if (currentTarget === 'main' && currentState === 'playing') return
    if (mainFinishedRef.current) return
    if (currentTarget === 'main' && currentState === 'paused') {
      resume()
      return
    }
    const segments = splitIntoSegments(text)
    if (segments.length === 0) return
    segmentsRef.current = segments
    const idx = Math.max(
      0,
      Math.min(indexRef.current, segments.length - 1)
    )
    speakFrom(idx)
  }, [supported, text, resume, speakFrom])

  /**
   * Énonce un texte court (une option survolée), en **interrompant** la
   * narration principale sans perdre sa position (`indexRef` est conservé) :
   * `resumeMain` la reprendra ensuite. Lecture ponctuelle — une fois l'option
   * énoncée, la narration principale redevient disponible à sa position.
   */
  const speakOption = useCallback(
    (optionText: string) => {
      if (!supported || !optionText) return
      // Markdown retiré : seule la description est énoncée, pas sa syntaxe.
      // Sans mot énonçable, la narration principale n'est pas interrompue.
      const speakable = renderPlainText(optionText)
      if (!speakable) return
      const epoch = ++epochRef.current
      const synth = window.speechSynthesis
      synth.cancel()
      clearKeepalive()
      userPausedRef.current = false
      applyTarget('option')
      applyState('playing')

      const utterance = new SpeechSynthesisUtterance(speakable)
      const voice = voiceRef.current
      utterance.lang = voice?.lang ?? localeFor(language)
      if (voice) utterance.voice = voice
      utterance.onend = () => {
        if (epoch !== epochRef.current) return
        // Option énoncée : la narration principale reste disponible.
        applyState('idle')
      }
      utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
        if (epoch !== epochRef.current) return
        if (event.error === 'interrupted' || event.error === 'canceled') {
          return
        }
        applyState('idle')
      }
      // Léger délai : évite le problème Chrome de synthèse juste après cancel.
      window.setTimeout(() => {
        if (epoch !== epochRef.current) return
        synth.speak(utterance)
      }, 0)
    },
    [supported, clearKeepalive, applyState, applyTarget, language]
  )

  /**
   * Change la voix : mémorise le choix et, si une lecture de la narration
   * principale est en cours (ou en pause), repart immédiatement du début avec
   * la nouvelle voix — l'utilisateur entend aussitôt le rendu.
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

      if (
        supported &&
        segmentsRef.current.length > 0 &&
        stateRef.current !== 'idle' &&
        targetRef.current === 'main'
      ) {
        speakFrom(0)
      }
    },
    [voices, supported, speakFrom]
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
      epochRef.current += 1
      if (keepaliveRef.current !== null) window.clearInterval(keepaliveRef.current)
      window.speechSynthesis.cancel()
    }
  }, [supported])

  return {
    supported,
    state,
    target,
    segmentIndex,
    segmentCount,
    voices,
    voiceURI,
    selectVoice,
    play,
    pause,
    resume,
    stop,
    speakOption,
    resumeMain,
  }
}
