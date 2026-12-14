import { useTranslated } from './useTranslation'

/**
 * Affiche un texte traduit vers la langue cible. Composant léger pour traduire
 * n'importe quelle chaîne (libellé d'interface ou contenu de jeu) sans appels
 * de hooks directement dans le JSX — utilisable dans les `.map()` et le rendu
 * imbriqué. Tant que la traduction n'est pas prête, la langue source s'affiche.
 */
export function Tr({ text }: { text: string | undefined }) {
  const translated = useTranslated(text)
  return <>{translated}</>
}
