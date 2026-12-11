/* Client professionnel : SIREN à 9 chiffres (obligatoire sur une facture adressée à un professionnel).
   La base (emettre_facture) exige un SIREN non vide quand client_pro est vrai ; l'app vérifie en plus les 9 chiffres. */

/** Garde uniquement les chiffres (espaces, points, tirets supprimés), 9 au maximum. */
export function cleanSiren(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "").slice(0, 9);
}

/** « 123456789 » → « 123 456 789 » (affichage et saisie). */
export function formatSiren(value: unknown): string {
  const d = cleanSiren(value);
  return [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9)].filter(Boolean).join(" ");
}

export function isValidSiren(value: unknown): boolean {
  return /^\d{9}$/.test(cleanSiren(value));
}

/** Message (tutoiement, côté artisan) si le client est pro sans SIREN valide ; null sinon. */
export function clientProProblem(
  pro: boolean | undefined | null,
  siren: unknown,
): string | null {
  if (!pro) return null;
  const d = cleanSiren(siren);
  if (!d) return "Ce client est un professionnel : indique son SIREN (9 chiffres) sur sa fiche client.";
  if (d.length !== 9) {
    return `Le SIREN du client est incomplet (${d.length} chiffre${d.length > 1 ? "s" : ""} sur 9). Complète-le sur sa fiche client.`;
  }
  return null;
}
