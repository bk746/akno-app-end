/* AD-99 · Après « RDV pris » / « RDV modifié », l'Agenda se place sur le jour du RDV.
   Le formulaire ne connaît pas la page : il annonce la date, les vues Jour et Mois (si elles sont affichées) se calent dessus. */

type Listener = (dateIso: string) => void;

const listeners = new Set<Listener>();

/** Annonce le jour (AAAA-MM-JJ) que l'Agenda doit afficher. */
export function requestAgendaFocus(dateIso: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return;
  for (const fn of [...listeners]) fn(dateIso);
}

export function subscribeAgendaFocus(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** AAAA-MM-JJ → Date locale à minuit (même convention que les vues Jour et Mois). */
export function agendaFocusToLocalDate(dateIso: string): Date {
  const [y, m, d] = dateIso.split("-").map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1, 0, 0, 0, 0);
}
