import { fmtDate } from "./intlCache";
/* Conformité des devis et factures BTP (déc. 2026).
   - Devis : début prévu et durée estimée des travaux, gestion des déchets de chantier
     (art. L541-21-2-3 et D541-45-1 du Code de l'environnement, loi AGEC).
   - Factures : nature de l'opération (livraison de biens, prestation de services ou les deux),
     mention de la réforme de la facturation électronique.
   Tout est optionnel : un devis ou une facture sans ces informations reste valide et s'affiche comme avant. */

export type DevisDechetsInfo = {
  /** Estimation de la quantité de déchets (nature et volume / poids). */
  quantite: string;
  /** Modalités de gestion et d'enlèvement (tri, évacuation, à la charge de qui). */
  modalites: string;
  /** Point(s) de collecte prévu(s) : raison sociale, adresse, type d'installation. */
  collecte: string;
  /** Estimation du coût d'enlèvement et de traitement. */
  cout: string;
};

export type DevisTravauxInfo = {
  /** Date de début prévue (AAAA-MM-JJ). */
  debut?: string;
  /** Durée estimée, en texte libre (« 3 jours », « 2 semaines »). */
  duree?: string;
  dechets?: DevisDechetsInfo;
};

export type FactureNature = "services" | "biens" | "mixte";

export const FACTURE_NATURE_OPTIONS: readonly { id: FactureNature; label: string }[] = [
  { id: "services", label: "Prestation de services" },
  { id: "biens", label: "Livraison de biens" },
  { id: "mixte", label: "Opération mixte (biens et services)" },
];

/** Valeur en base → nature affichée. Anciennes factures (« services », « travaux », vide) : prestation de services
    (les travaux immobiliers, fournitures posées comprises, sont des prestations de services). */
export function normalizeFactureNature(raw: unknown): FactureNature {
  const s = String(raw ?? "").trim().toLowerCase();
  if (s === "biens" || s === "livraison" || s === "livraison_biens") return "biens";
  if (s === "mixte" || s === "les_deux") return "mixte";
  return "services";
}

export function factureNatureLabel(n: FactureNature | undefined): string {
  return FACTURE_NATURE_OPTIONS.find((o) => o.id === (n ?? "services"))?.label ?? "Prestation de services";
}

/** Libellé court pour la ligne du formulaire. */
export function factureNatureShortLabel(n: FactureNature | undefined): string {
  if (n === "biens") return "Livraison de biens";
  if (n === "mixte") return "Mixte";
  return "Services";
}

export function emptyDechets(): DevisDechetsInfo {
  return { quantite: "", modalites: "", collecte: "", cout: "" };
}

export function hasDechetsInfo(d: DevisDechetsInfo | undefined | null): d is DevisDechetsInfo {
  return Boolean(d && (d.quantite.trim() || d.modalites.trim() || d.collecte.trim() || d.cout.trim()));
}

export function isDechetsComplete(d: DevisDechetsInfo | undefined | null): boolean {
  return Boolean(d && d.quantite.trim() && d.modalites.trim() && d.collecte.trim() && d.cout.trim());
}

function cleanText(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/** Nettoie les informations saisies ; undefined si rien n'est renseigné (rien n'est ajouté au document). */
export function cleanTravauxInfo(raw: unknown): DevisTravauxInfo | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  const debut = typeof o.debut === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.debut) ? o.debut : "";
  const duree = cleanText(o.duree, 80);
  const d = o.dechets && typeof o.dechets === "object" ? (o.dechets as Record<string, unknown>) : null;
  const dechets: DevisDechetsInfo | undefined = d
    ? {
        quantite: cleanText(d.quantite, 300),
        modalites: cleanText(d.modalites, 300),
        collecte: cleanText(d.collecte, 400),
        cout: cleanText(d.cout, 200),
      }
    : undefined;
  const out: DevisTravauxInfo = {
    ...(debut ? { debut } : {}),
    ...(duree ? { duree } : {}),
    ...(hasDechetsInfo(dechets) ? { dechets } : {}),
  };
  return out.debut || out.duree || out.dechets ? out : undefined;
}

export function formatDebutTravaux(iso: string | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const d = new Date(iso + "T12:00:00");
  if (Number.isNaN(d.getTime())) return "";
  return fmtDate(d, "fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

/** Lignes « Début prévu / Durée estimée » affichées sous l'objet du devis. */
export function travauxPlanningItems(t: DevisTravauxInfo | undefined): [string, string][] {
  if (!t) return [];
  const out: [string, string][] = [];
  const debut = formatDebutTravaux(t.debut);
  if (debut) out.push(["Début prévu des travaux", debut]);
  if (t.duree?.trim()) out.push(["Durée estimée", t.duree.trim()]);
  return out;
}

const endDot = (s: string) => (/[.!?]$/.test(s) ? s : s + ".");

/** Paragraphe « Gestion des déchets de chantier » du devis (vide si rien n'est renseigné). */
export function dechetsMentionText(d: DevisDechetsInfo | undefined): string {
  if (!hasDechetsInfo(d)) return "";
  const parts: string[] = [];
  if (d.quantite.trim()) parts.push(endDot("Estimation de la quantité : " + d.quantite.trim()));
  if (d.modalites.trim()) parts.push(endDot("Modalités de gestion et d'enlèvement : " + d.modalites.trim()));
  if (d.collecte.trim()) parts.push(endDot("Point(s) de collecte prévu(s) : " + d.collecte.trim()));
  if (d.cout.trim()) parts.push(endDot("Coût estimé d'enlèvement et de traitement : " + d.cout.trim()));
  parts.push("(Art. L541-21-2-3 et D541-45-1 du Code de l'environnement.)");
  return parts.join(" ");
}

export const DECHETS_MENTION_TITLE = "Gestion des déchets de chantier";

export const DECHETS_PRESETS = {
  quantite: [
    "Environ 0,5 m³ de gravats et emballages",
    "Environ 1 m³ de déchets de chantier (gravats, bois, plâtre)",
    "Faible quantité : emballages et chutes de matériaux",
  ],
  modalites: [
    "Tri sur chantier, enlèvement et évacuation par l'entreprise",
    "Enlèvement et évacuation à la charge du client",
  ],
  cout: [
    "Inclus dans le montant du devis",
    "Facturé selon la ligne « Évacuation des déchets » du devis",
  ],
} as const;

const DECHETS_DEFAULTS_KEY = "akno.devis.dechets.defaults.v1";

function scopedKey(): string {
  try {
    const uid = localStorage.getItem("akno-last-uid");
    return uid && uid.trim() ? DECHETS_DEFAULTS_KEY + "." + uid.trim() : DECHETS_DEFAULTS_KEY;
  } catch {
    return DECHETS_DEFAULTS_KEY;
  }
}

/** Dernières informations déchets saisies par l'artisan (point de collecte habituel, modalités…), propres au compte. */
export function readDechetsDefaults(): DevisDechetsInfo | null {
  try {
    const raw = localStorage.getItem(scopedKey());
    if (!raw) return null;
    const parsed = cleanTravauxInfo({ dechets: JSON.parse(raw) });
    return parsed?.dechets ?? null;
  } catch {
    return null;
  }
}

export function writeDechetsDefaults(d: DevisDechetsInfo): void {
  if (!hasDechetsInfo(d)) return;
  try {
    localStorage.setItem(scopedKey(), JSON.stringify(d));
  } catch {
    /* stockage indisponible */
  }
}
