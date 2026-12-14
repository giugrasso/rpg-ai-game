import { Form, Spinner } from 'react-bootstrap'
import { SOURCE_LANGUAGE } from './languages'
import { useTranslation, useTranslated } from './useTranslation'

interface LanguageSelectorProps {
  size?: 'sm' | 'lg'
  /** Libellé accessible du contrôle (langue source, traduit pour l'affichage). */
  ariaLabel?: string
}

/**
 * Sélecteur de langue du jeu : traduit l'interface ET le récit vers la langue
 * choisie, via l'API Translator sur l'appareil du navigateur.
 *
 * Ne s'affiche que si l'API Translator est disponible (Chrome/Edge) ; Firefox
 * et Safari lisent l'anglais sans option de langue. La progression du
 * téléchargement du modèle de langue est indiquée pendant le téléchargement.
 */
export function LanguageSelector({
  size = 'sm',
  ariaLabel = 'Game language',
}: LanguageSelectorProps) {
  const { language, setLanguage, supported, languages, downloadProgress } =
    useTranslation()
  const translatedAria = useTranslated(ariaLabel)
  const title = useTranslated(
    'Interface and story language — translated on your device'
  )
  const downloadingTitle = useTranslated('Downloading the language pack…')

  if (!supported) return null

  const downloading =
    language !== SOURCE_LANGUAGE &&
    downloadProgress !== null &&
    downloadProgress < 1

  return (
    <div className="d-flex align-items-center gap-1 language-selector">
      <Form.Select
        size={size}
        value={language}
        onChange={(event) => setLanguage(event.target.value)}
        aria-label={translatedAria}
        title={title}
        className="language-select"
      >
        {/* Le nom de la langue source reste en anglais ; les autres s'affichent
            dans leur langue native (le plus parlant pour le joueur). */}
        <option value={SOURCE_LANGUAGE}>🌐 English</option>
        {languages
          .filter((l) => l.availability !== 'unavailable')
          .map((l) => (
            <option key={l.code} value={l.code}>
              {l.native}
            </option>
          ))}
      </Form.Select>
      {downloading && (
        <span
          className="language-downloading d-flex align-items-center gap-1"
          title={downloadingTitle}
        >
          <Spinner animation="border" size="sm" role="status" />
          {downloadProgress !== null && downloadProgress > 0 && (
            <span className="language-downloading-pct">
              {Math.round(downloadProgress * 100)}%
            </span>
          )}
        </span>
      )}
    </div>
  )
}