// Wrapper bas niveau de l'API Translator native (window.Translator).
//
// Responsabilités :
//  - détection de la disponibilité de l'API ;
//  - sondage de la disponibilité d'une paire de langues (sans téléchargement) ;
//  - création + mise en cache d'une instance de traducteur par langue cible
//    (le téléchargement du modèle est suivi via `monitor`) ;
//  - traduction avec cache mémoire (par langue + texte) et découpage défensif
//    des textes trop longs (quota d'entrée `inputQuota`).
//
// Aucune infrastructure externe : tout est sur l'appareil (modèle du navigateur).

import { SOURCE_LANGUAGE } from './languages'

/** L'API Translator est-elle disponible dans ce navigateur ? */
export function isTranslatorSupported(): boolean {
  return typeof self !== 'undefined' && 'Translator' in self
}

/** Sonde la disponibilité d'une paire source→cible (pas de téléchargement). */
export async function probeAvailability(
  targetLanguage: string
): Promise<TranslatorAvailability> {
  if (!isTranslatorSupported()) return 'unavailable'
  try {
    return await self.Translator!.availability({
      sourceLanguage: SOURCE_LANGUAGE,
      targetLanguage,
    })
  } catch {
    return 'unavailable'
  }
}

// Instances de traducteur, une par langue cible (promesse partagée pour éviter
// les créations concurrentes du même modèle).
const translatorCache = new Map<string, Promise<TranslatorInstance>>()
// Traductions mémorisées : clé « langue \0 texte » → texte traduit.
const translationCache = new Map<string, string>()

function cacheKey(language: string, text: string): string {
  return `${language}\u0000${text}`
}

/**
 * Retourne (ou crée) le traducteur pour une langue cible. La promesse est
 * partagée : deux appels concurrents obtiennent la même création. Le modèle est
 * téléchargé à la demande ; `onDownloadProgress` suit la progression (0..1).
 */
export function ensureTranslator(
  targetLanguage: string,
  onDownloadProgress?: (loaded: number, total: number | undefined) => void
): Promise<TranslatorInstance> {
  if (!isTranslatorSupported()) {
    return Promise.reject(new Error('Translator API unavailable'))
  }
  let pending = translatorCache.get(targetLanguage)
  if (!pending) {
    pending = self.Translator!.create({
      sourceLanguage: SOURCE_LANGUAGE,
      targetLanguage,
      monitor(monitor) {
        monitor.addEventListener('downloadprogress', (event) => {
          const total = event.total ?? 0
          const loaded = total > 0 ? event.loaded / total : 0
          onDownloadProgress?.(loaded, total)
        })
      },
    })
    // En cas d'échec, on retire l'entrée pour permettre une nouvelle tentative.
    pending.catch(() => {
      translatorCache.delete(targetLanguage)
    })
    translatorCache.set(targetLanguage, pending)
  }
  return pending
}

/** Traduction en cache (synchrone) ou `undefined` si pas encore traduite. */
export function getCachedTranslation(
  language: string,
  text: string
): string | undefined {
  return translationCache.get(cacheKey(language, text))
}

/**
 * Traduit un texte de la langue source vers `targetLanguage`, avec cache.
 * Retourne le texte tel quel si la langue cible est la source, si l'API est
 * absente, ou si la traduction échoue (repli gracieux vers la source).
 */
export async function translateText(
  text: string,
  targetLanguage: string
): Promise<string> {
  if (!text || !targetLanguage || targetLanguage === SOURCE_LANGUAGE) {
    return text
  }
  if (!isTranslatorSupported()) return text

  const key = cacheKey(targetLanguage, text)
  const cached = translationCache.get(key)
  if (cached !== undefined) return cached

  try {
    const translator = await ensureTranslator(targetLanguage)
    const result = await translateRespectingQuota(translator, text)
    translationCache.set(key, result)
    return result
  } catch {
    // Repli gracieux : on affiche la langue source plutôt que de casser.
    return text
  }
}

/** Une erreur « entrée trop volumineuse » (quota d'entrée dépassé) ? */
function isQuotaError(err: unknown): boolean {
  return err instanceof Error && err.name === 'QuotaExceededError'
}

/**
 * Traduit en respectant le quota d'entrée : on tente le texte entier ; s'il
 * déclenche `QuotaExceededError`, on découpe par paragraphes puis par phrases
 * (jamais coupé en plein milieu d'une phrase).
 */
async function translateRespectingQuota(
  translator: TranslatorInstance,
  text: string
): Promise<string> {
  try {
    return await translator.translate(text)
  } catch (err) {
    if (!isQuotaError(err)) throw err
  }
  // Texte trop long : on découpe par paragraphes (unités naturelles).
  const blocks = text.split(/\n\s*\n/)
  const parts: string[] = []
  for (const block of blocks) {
    if (!block.trim()) continue
    parts.push(await translateBlockRespectingQuota(translator, block))
  }
  return parts.join('\n\n')
}

/** Traduit un paragraphe, en le découpant par phrases si le quota l'exige. */
async function translateBlockRespectingQuota(
  translator: TranslatorInstance,
  block: string
): Promise<string> {
  try {
    return await translator.translate(block)
  } catch (err) {
    if (!isQuotaError(err)) throw err
  }
  const sentences = block.split(/(?<=[.!?…])\s+/)
  const results: string[] = []
  for (const sentence of sentences) {
    if (!sentence.trim()) continue
    results.push(await translator.translate(sentence))
  }
  return results.join(' ')
}
