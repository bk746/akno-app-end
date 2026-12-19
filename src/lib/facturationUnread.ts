import { peekSessionUserId } from "./sessionUser";

const BASELINE_PREFIX = "akno.facturation.unread.baseline.v1:";

export function facturationUnreadBaselineKey(uid: string): string {
  return BASELINE_PREFIX + uid;
}

/** Horodatage ISO du premier passage (les docs créés avant ne sont pas « Nouveau »). */
export function getFacturationUnreadBaselineMs(uid?: string): number | null {
  const id = uid || peekSessionUserId();
  if (!id) return null;
  try {
    const raw = globalThis.localStorage?.getItem(facturationUnreadBaselineKey(id));
    if (!raw) return null;
    const t = Date.parse(raw);
    return Number.isNaN(t) ? null : t;
  } catch {
    return null;
  }
}

export function isCreatedAfterUnreadBaseline(
  createdAt: string | undefined,
  uid?: string,
): boolean {
  if (!createdAt) return false;
  const baseline = getFacturationUnreadBaselineMs(uid);
  if (baseline === null) return false;
  const created = Date.parse(createdAt);
  if (Number.isNaN(created)) return false;
  return created >= baseline;
}

/** Première ouverture Facturation : marque l'existant comme déjà connu (pas de vague « Nouveau »). */
export function seedFacturationUnreadBaselineIfNeeded(
  uid: string,
  snapshot: () => {
    devisIds: readonly string[];
    factureIds: readonly string[];
    relanceIds: readonly string[];
  },
  hooks: {
    markDevisSeenQuiet: (id: string) => void;
    markFactureSeenQuiet: (id: string) => void;
    markRelanceSeenQuiet: (id: string) => void;
  },
): boolean {
  if (!uid) return false;
  try {
    const key = facturationUnreadBaselineKey(uid);
    if (globalThis.localStorage?.getItem(key)) return false;
    const at = new Date().toISOString();
    globalThis.localStorage?.setItem(key, at);
    const { devisIds, factureIds, relanceIds } = snapshot();
    for (const id of devisIds) hooks.markDevisSeenQuiet(id);
    for (const id of factureIds) hooks.markFactureSeenQuiet(id);
    for (const id of relanceIds) hooks.markRelanceSeenQuiet(id);
    return true;
  } catch {
    return false;
  }
}