/** Badge pilule « Nouveau » sur une ligne de liste Facturation. */
export function FacturationNouveauPill({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <span className="facturation-nouveau-pill" aria-label="Nouveau">
      Nouveau
    </span>
  );
}