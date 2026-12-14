// Langues supportées par l'API Translator de Chrome (liste statique officielle,
// cf. https://developer.chrome.com/docs/ai/translator-api — issue #68 pour une
// récupération dynamique). La langue SOURCE du jeu est l'anglais (`en`) : elle
// n'est donc pas proposée comme cible.
//
// `native` = nom dans la langue elle-même (affiché dans le sélecteur, le plus
// parlant pour l'utilisateur) ; `english` = nom en anglais (repli / clarté).

export interface TargetLanguage {
  /** Code BCP 47 (cible de l'API Translator). */
  code: string
  /** Nom dans la langue cible. */
  native: string
  /** Nom en anglais. */
  english: string
}

/** Langue source du jeu (anglais) : jamais proposée comme cible de traduction. */
export const SOURCE_LANGUAGE = 'en'

/** Cibles de traduction (toutes les langues supportées sauf l'anglais source). */
export const TARGET_LANGUAGES: TargetLanguage[] = [
  { code: 'ar', native: 'العربية', english: 'Arabic' },
  { code: 'bg', native: 'Български', english: 'Bulgarian' },
  { code: 'bn', native: 'বাংলা', english: 'Bengali' },
  { code: 'cs', native: 'Čeština', english: 'Czech' },
  { code: 'da', native: 'Dansk', english: 'Danish' },
  { code: 'de', native: 'Deutsch', english: 'German' },
  { code: 'el', native: 'Ελληνικά', english: 'Greek' },
  { code: 'es', native: 'Español', english: 'Spanish' },
  { code: 'fi', native: 'Suomi', english: 'Finnish' },
  { code: 'fr', native: 'Français', english: 'French' },
  { code: 'he', native: 'עברית', english: 'Hebrew' },
  { code: 'hi', native: 'हिन्दी', english: 'Hindi' },
  { code: 'hr', native: 'Hrvatski', english: 'Croatian' },
  { code: 'hu', native: 'Magyar', english: 'Hungarian' },
  { code: 'id', native: 'Bahasa Indonesia', english: 'Indonesian' },
  { code: 'it', native: 'Italiano', english: 'Italian' },
  { code: 'ja', native: '日本語', english: 'Japanese' },
  { code: 'kn', native: 'ಕನ್ನಡ', english: 'Kannada' },
  { code: 'ko', native: '한국어', english: 'Korean' },
  { code: 'lt', native: 'Lietuvių', english: 'Lithuanian' },
  { code: 'mr', native: 'मराठी', english: 'Marathi' },
  { code: 'nl', native: 'Nederlands', english: 'Dutch' },
  { code: 'no', native: 'Norsk', english: 'Norwegian' },
  { code: 'pl', native: 'Polski', english: 'Polish' },
  { code: 'pt', native: 'Português', english: 'Portuguese' },
  { code: 'ro', native: 'Română', english: 'Romanian' },
  { code: 'ru', native: 'Русский', english: 'Russian' },
  { code: 'sk', native: 'Slovenčina', english: 'Slovak' },
  { code: 'sl', native: 'Slovenščina', english: 'Slovenian' },
  { code: 'sv', native: 'Svenska', english: 'Swedish' },
  { code: 'ta', native: 'தமிழ்', english: 'Tamil' },
  { code: 'te', native: 'తెలుగు', english: 'Telugu' },
  { code: 'th', native: 'ไทย', english: 'Thai' },
  { code: 'tr', native: 'Türkçe', english: 'Turkish' },
  { code: 'uk', native: 'Українська', english: 'Ukrainian' },
  { code: 'vi', native: 'Tiếng Việt', english: 'Vietnamese' },
  { code: 'zh', native: '简体中文', english: 'Chinese (Simplified)' },
  { code: 'zh-Hant', native: '繁體中文', english: 'Chinese (Traditional)' },
]

/** Résout le nom d'affichage d'un code de langue (nom natif si connu). */
export function languageLabel(code: string): string {
  const found = TARGET_LANGUAGES.find((l) => l.code === code)
  return found ? found.native : code
}

// Locale « région » préférée pour la synthèse vocale (Web Speech API attend
// par exemple « fr-FR » plutôt que « fr »). Les codes de l'API Translator sont
// majoritairement des codes BCP 47 simples ; quelques-uns diffèrent de la
// locale vocale usuelle (norvégien, chinois).
const SPEECH_LOCALES: Record<string, string> = {
  en: 'en-US',
  ar: 'ar-SA',
  bg: 'bg-BG',
  bn: 'bn-BD',
  cs: 'cs-CZ',
  da: 'da-DK',
  de: 'de-DE',
  el: 'el-GR',
  es: 'es-ES',
  fi: 'fi-FI',
  fr: 'fr-FR',
  he: 'he-IL',
  hi: 'hi-IN',
  hr: 'hr-HR',
  hu: 'hu-HU',
  id: 'id-ID',
  it: 'it-IT',
  ja: 'ja-JP',
  kn: 'kn-IN',
  ko: 'ko-KR',
  lt: 'lt-LT',
  mr: 'mr-IN',
  nl: 'nl-NL',
  no: 'nb-NO',
  pl: 'pl-PL',
  pt: 'pt-PT',
  ro: 'ro-RO',
  ru: 'ru-RU',
  sk: 'sk-SK',
  sl: 'sl-SI',
  sv: 'sv-SE',
  ta: 'ta-IN',
  te: 'te-IN',
  th: 'th-TH',
  tr: 'tr-TR',
  uk: 'uk-UA',
  vi: 'vi-VN',
  zh: 'zh-CN',
  'zh-Hant': 'zh-TW',
}

/** Locale vocale préférée pour un code de langue (repli : code tel quel). */
export function localeFor(code: string): string {
  return SPEECH_LOCALES[code] ?? code
}
