/**
 * Animation « scriptorium » affichée pendant que le maître de jeu (IA)
 * rédige la narration : une plume qui trace le récit au-dessus de lignes
 * d'encre qui apparaissent une à une, puis s'effacent pour recommencer.
 *
 * Seconde option d'animation respectée : `prefers-reduced-motion`
 * (plume et lignes alors statiques).
 */
export function GMWriting({
  label = 'Le maître de jeu écrit le récit',
}: {
  label?: string
}) {
  return (
    <div className="gm-writing" role="status" aria-live="polite">
      <div className="gm-writing-row">
        <i className="bi bi-feather gm-quill" aria-hidden="true" />
        <div className="gm-lines" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </div>
      </div>
      <p className="gm-caption">
        {label}
        <span className="gm-dot">.</span>
        <span className="gm-dot">.</span>
        <span className="gm-dot">.</span>
      </p>
    </div>
  )
}
