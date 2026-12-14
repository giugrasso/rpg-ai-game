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
  // Marqueurs résiduels : markdown-it n'interprète que des marqueurs INTACTS.
  // Quand la traduction native en casse un (espace inséré dans `*…*`), les
  // astérisques survivent au rendu — or la voix ne doit JAMAIS énoncer de
  // markdown, quelle que soit la langue : on les retire ici.
  const residual = decoded
    .replace(/\*+/g, '')
    .replace(/`+/g, '')
    .replace(/~~/g, '')
  return residual.replace(/\s+/g, ' ').trim()
}

/** Famille d'un marqueur, pour l'appariement ouvrant/fermant. */
function markerFamily(marker: string): string {
  if (marker === '**' || marker === '*') return '*'
  if (marker === '__' || marker === '_') return '_'
  return marker
}

/**
 * Resserre les marqueurs markdown éventuellement cassés par la traduction.
 *
 * L'API Translator native ne connaît pas le markdown : elle peut insérer un
 * espace « intérieur » à un marqueur (`* texte *` au lieu de `*texte*`), que
 * markdown-it ne reconnaît plus — les astérisques resteraient alors visibles
 * à l'écran. On resserre uniquement ces espaces intérieurs (marqueurs appariés
 * ouvrant/fermant) : les espaces EXTÉRIEURS, légitimes (`you **the key** and`),
 * et les retours à la ligne (structure des paragraphes) sont préservés.
 *
 * Approximation du pairage de CommonMark (suffisante pour de la prose :
 * l'imbrication d'emphase y est rare) ; un marqueur sans partner — nombre
 * impair dans sa famille, typiquement littéral (« 3 * 4 ») — n'est pas touché.
 */
export function repairMarkdownMarkers(text: string): string {
  const found: { start: number; end: number; marker: string }[] = []
  for (const m of text.matchAll(/(\*\*|__|~~|`|\*|_)/g)) {
    found.push({ start: m.index, end: m.index + m[0].length, marker: m[0] })
  }
  if (found.length === 0) return text

  const counts = new Map<string, number>()
  for (const m of found) {
    const fam = markerFamily(m.marker)
    counts.set(fam, (counts.get(fam) ?? 0) + 1)
  }

  const seen = new Map<string, number>()
  const fixes: { from: number; to: number }[] = []
  found.forEach((m) => {
    const fam = markerFamily(m.marker)
    const nth = seen.get(fam) ?? 0
    seen.set(fam, nth + 1)
    const total = counts.get(fam) ?? 0
    const isOpener = nth % 2 === 0
    // Dernier marqueur impair de sa famille : sans partner, probablement
    // littéral — on ne resserre pas.
    if (isOpener && nth + 1 >= total) return

    if (isOpener) {
      // Ouvrant : l'espace « intérieur » (juste après) le casse.
      const after = text.slice(m.end)
      const ws = /^[ \t]+/.exec(after)?.[0]
      // Seulement s'il reste du contenu non-espace après l'espace.
      if (ws !== undefined && ws.length < after.length) {
        fixes.push({ from: m.end, to: m.end + ws.length })
      }
    } else {
      // Fermant : l'espace « intérieur » (juste avant) le casse.
      const before = text.slice(0, m.start)
      const ws = /[ \t]+$/.exec(before)?.[0]
      if (ws !== undefined) {
        fixes.push({ from: m.start - ws.length, to: m.start })
      }
    }
  })

  // Application en ordre décroissant (les index restent valides) en sautant
  // les corrections qui chevaucheraient une déjà appliquée (marqueurs collés).
  let result = text
  let prevFrom = Number.POSITIVE_INFINITY
  for (const f of fixes.sort((a, b) => b.from - a.from)) {
    if (f.to > prevFrom) continue
    result = result.slice(0, f.from) + result.slice(f.to)
    prevFrom = f.from
  }
  return result
}