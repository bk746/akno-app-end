/**
 * Métadonnées d'un chantier rangées dans `notes` (balise HTML invisible),
 * format déjà utilisé par NewChantier : `<!--akno-chantier-meta:{json}-->`.
 * `devisIds` / `factureIds` : documents liés en plus de `chantiers.devis_id`.
 */
export type ChantierMeta = {
  clientId?: string;
  devisId?: string;
  devisIds?: string[];
  factureIds?: string[];
  lat?: number;
  lng?: number;
};

const META_RE = /<!--akno-chantier-meta:([^>]+)-->/;
const META_RE_ALL = /<!--akno-chantier-meta:[^>]+-->\n?/g;

/** Limite de la colonne `chantiers.notes` (contrainte chantiers_notes_check). */
export const CHANTIER_NOTES_MAX = 5000;

export function decodeChantierMeta(notes: string | null | undefined): ChantierMeta {
  const m = (notes ?? "").match(META_RE);
  if (!m?.[1]) return {};
  try {
    const raw = JSON.parse(decodeURIComponent(m[1])) as Record<string, unknown>;
    if (!raw || typeof raw !== "object") return {};
    const ids = (v: unknown): string[] | undefined =>
      Array.isArray(v)
        ? v.filter((x): x is string => typeof x === "string" && x.length > 0)
        : undefined;
    const out: ChantierMeta = {};
    if (typeof raw.clientId === "string" && raw.clientId) out.clientId = raw.clientId;
    if (typeof raw.devisId === "string" && raw.devisId) out.devisId = raw.devisId;
    const devisIds = ids(raw.devisIds);
    if (devisIds?.length) out.devisIds = devisIds;
    const factureIds = ids(raw.factureIds);
    if (factureIds?.length) out.factureIds = factureIds;
    if (typeof raw.lat === "number") out.lat = raw.lat;
    if (typeof raw.lng === "number") out.lng = raw.lng;
    return out;
  } catch {
    return {};
  }
}

export function stripChantierMetaTag(notes: string | null | undefined): string {
  return (notes ?? "").replace(META_RE_ALL, "").trim();
}

export function encodeChantierMetaNotes(
  notes: string | null | undefined,
  meta: ChantierMeta,
): string {
  const clean: ChantierMeta = {};
  for (const [k, v] of Object.entries(meta)) {
    if (v === undefined || v === null) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    (clean as Record<string, unknown>)[k] = v;
  }
  const body = stripChantierMetaTag(notes);
  if (Object.keys(clean).length === 0) return body;
  const tag = `<!--akno-chantier-meta:${encodeURIComponent(JSON.stringify(clean))}-->`;
  return body ? `${tag}\n${body}` : tag;
}

/** Documents liés : `devis_id` (colonne) + ids rangés dans les métadonnées. */
export function chantierLinkedDocIds(c: {
  notes?: string | null;
  devisId?: string | null;
}): { devisIds: string[]; factureIds: string[] } {
  const meta = decodeChantierMeta(c.notes);
  const devis = new Set<string>();
  if (c.devisId) devis.add(c.devisId);
  if (meta.devisId) devis.add(meta.devisId);
  for (const id of meta.devisIds ?? []) devis.add(id);
  return { devisIds: [...devis], factureIds: [...new Set(meta.factureIds ?? [])] };
}
