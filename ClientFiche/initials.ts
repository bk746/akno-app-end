/* Initiales d'un nom, repris tel quel de src/lib/clientsCalc.ts (ancienne app). */
export function initials(name: string) {
  const w = name.replace(/^(m\.|mme|mr|monsieur|madame)\s+/i, "").replace(/[^\p{L}\s'-]/gu, " ").split(/[\s'-]+/).filter(Boolean)
  return ((w[0]?.[0] || "") + (w.length > 1 ? w[w.length - 1][0] : w[0]?.[1] || "")).toUpperCase() || "?"
}
