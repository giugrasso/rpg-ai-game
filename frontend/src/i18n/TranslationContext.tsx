// Provider de la couche de traduction « polyglote » du frontend.
//
// Principe : la langue SOURCE du jeu est l'anglais (celle que produit le maître
// de jeu). La couche traduit tout le contenu affiché (récit, options, historique,
// noms de scénarios/rôles/stats/objets ET libellés d'interface) vers la langue
// choisie par le joueur, via l'API Translator native du navigateur
// (window.Translator, sur l'appareil — aucun service externe).
//
// Langue par défaut : détection de la langue du navigateur ; repli sur l'anglais.
// Le choix est mémorisé (localStorage). Firefox/Safari (API absente) affichent
// l'anglais sans proposer de langue.
//
// Le contexte et les hooks (`useTranslation`, `useTranslated`) vivent dans
// `./useTranslation` (règle react-refresh : un fichier = composant OU hooks).

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { SOURCE_LANGUAGE, TARGET_LANGUAGES } from './languages'
import {
  ensureTranslator,
  isTranslatorSupported,
  probeAvailability,
  translateText,
} from './translator'
import {
  TranslationContext,
  type LanguageOption,
  type TranslationContextValue,
} from './useTranslation'

const LANGUAGE_STORAGE_KEY = 'rpg-language'

/** Déduit une langue cible supportée à partir de la langue du navigateur. */
function detectBrowserLanguage(): string {
  if (!isTranslatorSupported()) return SOURCE_LANGUAGE
  try {
    const nav = (navigator.language || '').toLowerCase()
    if (!nav) return SOURCE_LANGUAGE
    const exact = TARGET_LANGUAGES.find((l) => l.code.toLowerCase() === nav)
    if (exact) return exact.code
    const base = nav.split('-')[0]
    const prefix = TARGET_LANGUAGES.find((l) => l.code.toLowerCase() === base)
    if (prefix) return prefix.code
    // Chinois : traditionnel à Taïwan/Hong kong/Macao, simplifié ailleurs.
    if (base === 'zh') {
      const region = nav.split('-')[1]
      return region && ['tw', 'hk', 'mo'].includes(region) ? 'zh-Hant' : 'zh'
    }
  } catch {
    /* navigator indisponible */
  }
  return SOURCE_LANGUAGE
}

/** Langue initiale : choix mémorisé, sinon détection navigateur, sinon anglais. */
function initialLanguage(): string {
  try {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY)
    if (saved) return saved
  } catch {
    /* localStorage indisponible */
  }
  return detectBrowserLanguage()
}

/**
 * Fournit la langue cible et la traduction à toute l'application. Le choix est
 * mémorisé ; le téléchargement du modèle de langue est lancé dès que possible
 * (au choix utilisateur, ou à la première interaction si l'auto-détection exige
 * une activation utilisateur).
 */
export function TranslationProvider({ children }: { children: ReactNode }) {
  const supported = useMemo(() => isTranslatorSupported(), [])
  const [language, setLanguageState] = useState<string>(initialLanguage)
  const [languages, setLanguages] = useState<LanguageOption[]>(() =>
    TARGET_LANGUAGES.map((l) => ({
      ...l,
      availability: 'unknown' as TranslatorAvailability,
    }))
  )
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null)
  // Compteur de « traducteur prêt » : incrémenté quand un modèle devient
  // disponible (téléchargement terminé, y compris après la relance à la
  // première interaction). Les traductions en attente le consomment.
  const [readyTick, setReadyTick] = useState(0)
  // Langue dont on suit le téléchargement : la progression d'un téléchargement
  // obsolète (changement de langue en cours) est ignorée.
  const progressLangRef = useRef<string | null>(null)

  const onProgressFor = useCallback((lang: string) => {
    progressLangRef.current = lang
    return (loaded: number) => {
      if (progressLangRef.current === lang) setDownloadProgress(loaded)
    }
  }, [])

  // La langue du document suit la langue affichée : les lecteurs d'écran et la
  // prononciation (y compris la synthèse vocale) utilisent la bonne locale.
  useEffect(() => {
    try {
      document.documentElement.lang = language
    } catch {
      /* document indisponible (test) */
    }
  }, [language])

  const setLanguage = useCallback(
    (lang: string) => {
      setLanguageState(lang)
      try {
        localStorage.setItem(LANGUAGE_STORAGE_KEY, lang)
      } catch {
        /* localStorage indisponible : le choix ne survivra pas au rechargement */
      }
      setDownloadProgress(null)
      // Lance le téléchargement du modèle immédiatement : appelé depuis le
      // sélecteur (geste utilisateur), l'activation utilisateur est préservée.
      if (lang !== SOURCE_LANGUAGE && isTranslatorSupported()) {
        ensureTranslator(lang, onProgressFor(lang))
          .then(() => setReadyTick((t) => t + 1))
          .catch(() => {
            /* l'échec est géré au démarrage / à la première interaction */
          })
      }
    },
    [onProgressFor]
  )

  // Sondage de la disponibilité de toutes les langues cibles (pas de
  // téléchargement) : alimente le sélecteur. Non bloquant.
  useEffect(() => {
    if (!supported) return
    let active = true
    ;(async () => {
      const results = await Promise.all(
        TARGET_LANGUAGES.map(async (l) => ({
          ...l,
          availability: await probeAvailability(l.code),
        }))
      )
      if (active) setLanguages(results)
    })()
    return () => {
      active = false
    }
  }, [supported])

  // Au démarrage (langue mémorisée ou auto-détectée) : s'assure que le modèle
  // est prêt. S'il doit être téléchargé sans activation utilisateur, la création
  // est refusée (NotAllowedError) : on réessaie à la première interaction.
  useEffect(() => {
    if (language === SOURCE_LANGUAGE || !supported) {
      setDownloadProgress(null)
      return
    }
    let active = true
    const onProgress = onProgressFor(language)
    const ready = () => {
      if (active) setReadyTick((t) => t + 1)
    }
    const start = () => {
      ensureTranslator(language, onProgress).then(ready).catch(() => {
        if (!active) return
        const retry = () => {
          ensureTranslator(language, onProgress).then(ready).catch(() => undefined)
          window.removeEventListener('pointerdown', retry)
          window.removeEventListener('keydown', retry)
        }
        window.addEventListener('pointerdown', retry, { once: true })
        window.addEventListener('keydown', retry, { once: true })
      })
    }
    start()
    return () => {
      active = false
    }
  }, [language, supported, onProgressFor])

  const translate = useCallback(
    (text: string) => translateText(text, language),
    [language]
  )

  const value = useMemo<TranslationContextValue>(
    () => ({
      language,
      setLanguage,
      supported,
      languages,
      downloadProgress,
      translate,
      readyTick,
    }),
    [
      language,
      setLanguage,
      supported,
      languages,
      downloadProgress,
      translate,
      readyTick,
    ]
  )

  return (
    <TranslationContext.Provider value={value}>{children}</TranslationContext.Provider>
  )
}