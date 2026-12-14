// Contexte de traduction + hooks d'accès (`useTranslation`, `useTranslated`).
//
// Séparé du provider (`TranslationContext.tsx`) pour respecter la règle
// react-refresh/only-export-components (même découpage que
// state/useNarration.ts + state/NarrationContext.tsx).

import { createContext, useContext, useEffect, useState } from 'react'
import { SOURCE_LANGUAGE } from './languages'
import { getCachedTranslation } from './translator'

/** Langue cible + statut de disponibilité (pour le sélecteur). */
export interface LanguageOption {
  code: string
  native: string
  english: string
  availability: TranslatorAvailability | 'unknown'
}

export interface TranslationContextValue {
  /** Langue cible courante (`en` = langue source, aucune traduction). */
  language: string
  /** Change la langue cible : mémorise le choix et lance le téléchargement. */
  setLanguage: (lang: string) => void
  /** L'API Translator est-elle disponible dans ce navigateur ? */
  supported: boolean
  /** Langues cibles proposées (avec disponibilité), pour le sélecteur. */
  languages: LanguageOption[]
  /** Progression du téléchargement du modèle (0..1) de la langue courante. */
  downloadProgress: number | null
  /** Traduit un texte (asynchrone, mis en cache). Repli : langue source. */
  translate: (text: string) => Promise<string>
  /**
   * Incrémenté à chaque fois qu'un traducteur devient enfin prêt (notamment
   * après un téléchargement retardé à la première interaction). Les composants
   * traduits s'y abonnent pour relancer leur traduction : sans lui, l'interface
   * auto-détectée resterait en langue source jusqu'au rechargement.
   */
  readyTick: number
}

export const TranslationContext =
  createContext<TranslationContextValue | null>(null)

/** Accès au contexte de traduction (provider obligatoire). */
export function useTranslation(): TranslationContextValue {
  const ctx = useContext(TranslationContext)
  if (!ctx) {
    throw new Error('useTranslation doit être utilisé dans <TranslationProvider>')
  }
  return ctx
}

/**
 * Traduit un texte pour la langue cible. Retourne la langue source tant que la
 * traduction n'est pas prête (repli gracieux), puis le texte traduit. Gère le
 * changement de langue et les textes vides.
 */
export function useTranslated(text: string | undefined): string {
  const { translate, language, supported, readyTick } = useTranslation()
  const source = text ?? ''
  const needsTranslation =
    !!source && language !== SOURCE_LANGUAGE && supported

  const [translated, setTranslated] = useState<string>(() =>
    needsTranslation ? (getCachedTranslation(language, source) ?? source) : source
  )

  useEffect(() => {
    if (!needsTranslation) {
      setTranslated(source)
      return
    }
    const cached = getCachedTranslation(language, source)
    if (cached !== undefined) {
      setTranslated(cached)
      return
    }
    // Tant que la traduction n'arrive pas : afficher la langue source.
    setTranslated(source)
    let active = true
    translate(source).then((result) => {
      if (active) setTranslated(result)
    })
    return () => {
      active = false
    }
    // `readyTick` relance la traduction une fois le modèle de langue prêt
    // (cas de l'auto-détection : le téléchargement n'attend pas un geste).
  }, [source, language, supported, needsTranslation, translate, readyTick])

  return translated
}