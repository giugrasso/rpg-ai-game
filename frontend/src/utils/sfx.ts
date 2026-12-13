import { useCallback, useEffect, useState } from 'react'

/**
 * Effets sonores synthétisés via la Web Audio API (aucun fichier audio,
 * aucun service externe — même philosophie que la narration en Web Speech).
 *
 * Trois sons pour le jet de dé :
 *  - `playRoll()`    : un «cliquetis» bref pendant que le dé roule ;
 *  - `playSuccess()` : un arpège ascendant et lumineux (réussite) ;
 *  - `playFailure()` : une chute grave et sourde (échec).
 *
 * Les navigateurs bloquent l'audio tant qu'aucun geste utilisateur n'a eu
 * lieu : `primeAudio()` doit être appelé depuis un clic (le choix d'une
 * option) pour créer/reprendre le contexte avant les premières lectures.
 *
 * Le son peut être coupé (`setMuted`), préférence mémorisée en localStorage
 * et partagée avec l'interface via le hook `useSfxMute`.
 */

const MUTE_KEY = 'rpg-sfx-muted'

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

let ctx: AudioContext | null = null
let master: GainNode | null = null
let muted = readMuted()

// Auditeurs des changements de muet (pour garder l'interface synchronisée).
const listeners = new Set<(m: boolean) => void>()

export function isMuted(): boolean {
  return muted
}

export function setMuted(value: boolean): void {
  muted = value
  try {
    if (value) localStorage.setItem(MUTE_KEY, '1')
    else localStorage.removeItem(MUTE_KEY)
  } catch {
    /* localStorage indisponible : la préférence ne survivra pas au reload */
  }
  listeners.forEach((l) => l(value))
}

export function subscribeMuted(listener: (m: boolean) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Crée (une seule fois) le contexte audio et sa chaîne maîtresse, puis le
 * reprend s'il était suspendu. À appeler depuis un geste utilisateur.
 */
export function primeAudio(): void {
  audioCtx()
}

function audioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { webkitAudioContext?: typeof AudioContext }
  const AC = window.AudioContext ?? w.webkitAudioContext
  if (!AC) return null
  if (!ctx) {
    ctx = new AC()
    // Chaîne maîtresse : gain + compresseur (évite l'écrêtage quand plusieurs
    // notes se superposent).
    master = ctx.createGain()
    master.gain.value = 0.9
    const comp = ctx.createDynamicsCompressor()
    master.connect(comp)
    comp.connect(ctx.destination)
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

/** Sortie vers laquelle brancher les voix (la chaîne maîtresse). */
function out(): AudioNode | null {
  return audioCtx() && master ? master : null
}

// --- Primitives de synthèse ---

interface ToneOptions {
  freq: number
  /** Instant de départ, en secondes, relatif à `currentTime`. */
  start: number
  duration: number
  type?: OscillatorType
  gain?: number
  /** Si défini, la fréquence glisse vers cette valeur (effet « chute »). */
  freqEnd?: number
}

/** Une note synthétisée avec une enveloppe attaque/décroissance exponentielle. */
function tone(ac: AudioContext, dest: AudioNode, opts: ToneOptions): void {
  const { freq, start, duration, type = 'sine', gain = 0.15, freqEnd } = opts
  const osc = ac.createOscillator()
  const g = ac.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, start)
  if (freqEnd !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(1, freqEnd),
      start + duration
    )
  }
  g.gain.setValueAtTime(0.0001, start)
  g.gain.exponentialRampToValueAtTime(gain, start + 0.015)
  g.gain.exponentialRampToValueAtTime(0.0001, start + duration)
  osc.connect(g)
  g.connect(dest)
  osc.start(start)
  osc.stop(start + duration + 0.05)
}

/** Une impulsion de bruit filtré (le «clac» du dé, ou un impact sourd). */
function noiseBurst(
  ac: AudioContext,
  dest: AudioNode,
  start: number,
  duration: number,
  gain: number,
  filterFreq: number
): void {
  const size = Math.max(1, Math.floor(ac.sampleRate * duration))
  const buffer = ac.createBuffer(1, size, ac.sampleRate)
  const data = buffer.getChannelData(0)
  // Bruit blanc à décroissance rapide : chaque échantillon s'atténue.
  for (let i = 0; i < size; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / size)
  }
  const src = ac.createBufferSource()
  src.buffer = buffer
  const filter = ac.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = filterFreq
  filter.Q.value = 0.7
  const g = ac.createGain()
  g.gain.setValueAtTime(gain, start)
  g.gain.exponentialRampToValueAtTime(0.0001, start + duration)
  src.connect(filter)
  filter.connect(g)
  g.connect(dest)
  src.start(start)
}

// --- Sons publics ---

/** Le dé roule : cliquetis bref qui se calme (rend ~1,2 s, sous la phase de roule). */
export function playRoll(): void {
  if (muted) return
  const ac = audioCtx()
  const dest = out()
  if (!ac || !dest) return
  const t0 = ac.currentTime
  // Cadence qui se raréfie : le dé qui roule puis se stabilise.
  const clacks = [0, 0.08, 0.18, 0.3, 0.44, 0.6, 0.78, 0.98]
  clacks.forEach((dt, i) => {
    const jitter = (Math.random() - 0.5) * 0.02
    const gain = 0.13 - i * 0.012
    noiseBurst(ac, dest, t0 + dt + jitter, 0.05, Math.max(0.04, gain), 1500 + Math.random() * 900)
  })
}

/** Réussite : arpège majeur ascendant (C5–E5–G5–C6) + un scintillement aigu. */
export function playSuccess(): void {
  if (muted) return
  const ac = audioCtx()
  const dest = out()
  if (!ac || !dest) return
  const t0 = ac.currentTime
  const notes = [523.25, 659.25, 783.99, 1046.5]
  notes.forEach((freq, i) => {
    tone(ac, dest, {
      freq,
      start: t0 + i * 0.09,
      duration: 0.4,
      type: 'triangle',
      gain: 0.15,
    })
  })
  // Scintillement final (doigt de C7, très doux).
  tone(ac, dest, {
    freq: 2093.0,
    start: t0 + 0.36,
    duration: 0.5,
    type: 'sine',
    gain: 0.06,
  })
}

/** Échec : impact sourd + chute grave (le «sac» de l'échec). */
export function playFailure(): void {
  if (muted) return
  const ac = audioCtx()
  const dest = out()
  if (!ac || !dest) return
  const t0 = ac.currentTime
  // Impact étouffé (le dé qui tombe).
  noiseBurst(ac, dest, t0, 0.14, 0.16, 240)
  // Chute grave en deux voix (triangle + sine), qui « retombe ».
  tone(ac, dest, {
    freq: 196.0,
    start: t0 + 0.02,
    duration: 0.45,
    type: 'triangle',
    gain: 0.14,
    freqEnd: 65.0,
  })
  tone(ac, dest, {
    freq: 98.0,
    start: t0 + 0.02,
    duration: 0.5,
    type: 'sine',
    gain: 0.16,
    freqEnd: 42.0,
  })
}

/**
 * Le maître de jeu a terminé son récit : carillon doux et chaud (quinte
 * ouverte, sine) annonçant que l'histoire est prête à lire. Volontairement
 * plus feutré que les sons de dé — il accompagne l'apparition du texte.
 */
export function playWritingDone(): void {
  if (muted) return
  const ac = audioCtx()
  const dest = out()
  if (!ac || !dest) return
  const t0 = ac.currentTime
  // Quinte ouverte et chaleureuse : D4 (corps) + D5, puis A5 qui répond
  // une fraction de seconde plus tard (effet « prêt »).
  tone(ac, dest, { freq: 293.66, start: t0, duration: 0.7, type: 'sine', gain: 0.05 })
  tone(ac, dest, { freq: 587.33, start: t0, duration: 0.6, type: 'sine', gain: 0.09 })
  tone(ac, dest, { freq: 880.0, start: t0 + 0.14, duration: 0.9, type: 'sine', gain: 0.08 })
}

/**
 * État du muet, synchronisé avec le module (pour l'affichage d'un bouton).
 * Renvoie `[muted, setMuted]`.
 */
export function useSfxMute(): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState<boolean>(isMuted())
  useEffect(() => subscribeMuted(setValue), [])
  const update = useCallback((next: boolean) => setMuted(next), [])
  return [value, update]
}