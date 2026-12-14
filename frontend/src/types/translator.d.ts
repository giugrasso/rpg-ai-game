// Typages minimaux de l'API Translator native de Chrome/Edge
// (window.Translator, Chrome 138+ / Edge 148+). Pas de dépendance externe :
// on ne décrit que la portion d'API utilisée par le jeu.
// Spec : https://developer.chrome.com/docs/ai/translator-api
//
// Les types sont déclarés globalement (declare global) pour être utilisables
// sans import dans tout le projet.

export {}

declare global {
  /** État de disponibilité d'une paire de langues (cf. `Translator.availability`). */
  type TranslatorAvailability =
    | 'available'
    | 'downloadable'
    | 'downloading'
    | 'unavailable'

  /** Évènement de progression du téléchargement d'un pack de langue. */
  interface TranslatorDownloadProgressEvent {
    loaded: number
    total?: number
  }

  /** Observateur passé à `Translator.create` pour suivre le téléchargement. */
  interface TranslatorMonitor {
    addEventListener(
      type: 'downloadprogress',
      listener: (event: TranslatorDownloadProgressEvent) => void
    ): void
  }

  interface TranslatorCreateOptions {
    sourceLanguage: string
    targetLanguage: string
    monitor?: (monitor: TranslatorMonitor) => void
  }

  /** Instance de traducteur (résultat de `Translator.create`). */
  interface TranslatorInstance {
    /** Traduit un texte court (sous le quota d'entrée). */
    translate(text: string): Promise<string>
    /** Version streaming pour les textes longs. */
    translateStreaming(text: string): AsyncIterable<string>
    /** Estime la consommation du texte dans le quota d'entrée. */
    measureInputUsage(text: string): Promise<number>
    /** Taille maximale d'entrée par appel (en unités de la API). */
    inputQuota: number
    /** Libère les ressources du traducteur. */
    destroy(): void
  }

  interface TranslatorConstructor {
    /** Disponibilité d'une paire de langues (sans téléchargement). */
    availability(options: {
      sourceLanguage: string
      targetLanguage: string
    }): Promise<TranslatorAvailability>
    /** Crée un traducteur ; peut déclencher le téléchargement du modèle. */
    create(options: TranslatorCreateOptions): Promise<TranslatorInstance>
  }

  var Translator: TranslatorConstructor | undefined

  interface Window {
    Translator?: TranslatorConstructor
  }
}
