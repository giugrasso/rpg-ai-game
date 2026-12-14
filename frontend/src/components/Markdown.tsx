import { useMemo } from 'react'
import { renderInlineMarkdown } from '../utils/markdown'

/** Élément HTML racine rendu par le composant. */
type MarkdownTag = 'span' | 'p' | 'div'

interface MarkdownProps {
  /** Texte contenant du markdown (récit du maître de jeu, option, journal…). */
  text: string
  /** Élément HTML racine ; par défaut `<span>` (inline). */
  as?: MarkdownTag
  className?: string
}

/**
 * Affiche un texte issu du maître de jeu en rendant son markdown (gras,
 * italique, code…) en HTML.
 *
 * La conversion passe par markdown-it configuré en `html: false` : le HTML brut
 * présent dans le texte est échappé, seuls les tags générés par markdown-it
 * sont injectés — rendu sûr même si le texte vient de l'IA.
 *
 * Le parsing est mémoïsé : un re-render React ne re-parse pas le texte.
 */
export function Markdown({ text, as: Tag = 'span', className }: MarkdownProps) {
  const html = useMemo(() => renderInlineMarkdown(text), [text])
  return <Tag className={className} dangerouslySetInnerHTML={{ __html: html }} />
}