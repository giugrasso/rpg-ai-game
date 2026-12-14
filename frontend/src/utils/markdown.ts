import MarkdownIt from 'markdown-it'

// Instance unique et réutilisable : le parsing markdown est coûteux et la
// configuration est figée pour toute l'application.
//
// `html: false` (réglage par défaut de markdown-it) : le texte vient du maître
// de jeu (IA), donc tout HTML brut qu'il pourrait glisser dans son récit est
// ÉCHAPPÉ. Seuls les tags générés par markdown-it (`em`, `strong`, `code`,
// `a`…) sont produits — aucune injection XSS possible via `dangerouslySetInnerHTML`.
const md = new MarkdownIt({
  html: false,
  linkify: false,
  breaks: false,
})

/**
 * Convertit le markdown INLINE d'un texte en HTML sûr.
 *
 * `renderInline` (et non `render`) : pas de `<p>` wrapper — le texte est déjà
 * placé dans son propre élément par l'appelant (un paragraphe de narration,
 * une carte d'option…). Gère `*italique*`, `**gras**`, `` `code` ``, `~~barré~~`
 * et les liens `[texte](url)`.
 */
export function renderInlineMarkdown(text: string): string {
  return md.renderInline(text)
}

/**
 * Version « à énoncer » d'un texte markdown, pour la synthèse vocale : le
 * texte est rendu par markdown-it (le même moteur que l'affichage), puis les
 * tags sont retirés et les entités décodées — le moteur vocal n'énonce plus
 * la syntaxe (`**gras**`, `## titre`, `- liste`, URL des liens…).
 *
 * Le rendu complet (`render`, pas `renderInline`) est utilisé : la syntaxe
 * de bloc éventuelle (titres, listes, bloc de code) est aussi nettoyée.
 */
export function renderPlainText(text: string): string {
  const withoutTags = md.render(text).replace(/<[^>]*>/g, '')
  const decoded = withoutTags
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    // &amp; en dernier : sinon `&amp;lt;` serait décodé en deux passes.
    .replace(/&amp;/g, '&')
  return decoded.replace(/\s+/g, ' ').trim()
}