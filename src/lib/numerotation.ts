import { supabase } from "./supabase";

export type NumerotationDocKind = "devis" | "facture" | "avoir";

const LEGACY_STORAGE_KEY = "akno.facturation.numerotation.v1";
const LAST_UID_KEY = "akno-last-uid";

/** AD-51 · compteurs propres à chaque compte (deux comptes sur le même iPhone ne se mélangent plus). */
export function numerotationStorageKey(uid: string | null = currentUid()): string {
  return uid ? `${LEGACY_STORAGE_KEY}.${uid}` : LEGACY_STORAGE_KEY;
}

function currentUid(): string | null {
  try {
    const uid = localStorage.getItem(LAST_UID_KEY);
    return uid && uid.trim() ? uid.trim() : null;
  } catch {
    return null;
  }
}

type CounterBag = Record<string, number>;

function counterKey(kind: NumerotationDocKind, year: number): string {
  const letter = kind === "devis" ? "D" : kind === "avoir" ? "A" : "F";
  return `${letter}-${year}`;
}

function readCounters(uid: string | null = currentUid()): CounterBag {
  try {
    const raw = localStorage.getItem(numerotationStorageKey(uid));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as CounterBag;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeCounters(counters: CounterBag, uid: string | null = currentUid()): void {
  try {
    localStorage.setItem(numerotationStorageKey(uid), JSON.stringify(counters));
  } catch {
    /* quota */
  }
}

function parseDocumentNumber(
  number: string,
): { kind: NumerotationDocKind; year: number; seq: number } | null {
  const m = /^(D|F|A)-(\d{4})-(\d+)$/i.exec(number.trim());
  if (!m) return null;
  const letter = m[1]!.toUpperCase();
  const kind: NumerotationDocKind =
    letter === "D" ? "devis" : letter === "A" ? "avoir" : "facture";
  const year = Number.parseInt(m[2]!, 10);
  const seq = Number.parseInt(m[3]!, 10);
  if (!Number.isFinite(year) || !Number.isFinite(seq) || seq < 1) return null;
  return { kind, year, seq };
}

/** Aligne les compteurs sur les numéros déjà attribués (sans trou). */
export function seedNumerotationFromExisting(numbers: readonly string[], uid: string | null = currentUid()): void {
  const counters = readCounters(uid);
  let changed = false;
  for (const n of numbers) {
    const parsed = parseDocumentNumber(n);
    if (!parsed) continue;
    const key = counterKey(parsed.kind, parsed.year);
    const prev = counters[key] ?? 0;
    if (parsed.seq > prev) {
      counters[key] = parsed.seq;
      changed = true;
    }
  }
  if (changed) writeCounters(counters, uid);
}

/** Réserve le prochain numéro pour le type et l'année (compteur incrémenté). */
export function allocateNextDocumentNumber(
  kind: NumerotationDocKind,
  year: number = new Date().getFullYear(),
): string {
  const counters = readCounters();
  const key = counterKey(kind, year);
  const next = (counters[key] ?? 0) + 1;
  counters[key] = next;
  writeCounters(counters);
  const letter = kind === "devis" ? "D" : kind === "avoir" ? "A" : "F";
  return `${letter}-${year}-${String(next).padStart(3, "0")}`;
}
function formatNumber(kind: NumerotationDocKind, year: number, seq: number): string {
  const letter = kind === "devis" ? "D" : kind === "avoir" ? "A" : "F";
  return `${letter}-${year}-${String(seq).padStart(kind === "devis" ? 3 : 4, "0")}`;
}

/** Prochain numéro de devis SANS le réserver (affichage Réglages). */
export function peekNextDocumentNumber(
  kind: NumerotationDocKind,
  year: number = new Date().getFullYear(),
  uid: string | null = currentUid(),
): string {
  const counters = readCounters(uid);
  return formatNumber(kind, year, (counters[counterKey(kind, year)] ?? 0) + 1);
}

/** Prochain numéro de facture : max(F-AAAA-NNNN) émis en base + 1 (attribué au final par emettre_facture). */
export function nextFactureNumberFrom(numbers: readonly string[], year: number = new Date().getFullYear()): string {
  let max = 0;
  for (const n of numbers) {
    const p = parseDocumentNumber(n);
    if (p && p.kind === "facture" && p.year === year && p.seq > max) max = p.seq;
  }
  return formatNumber("facture", year, max + 1);
}

/**
 * Aligne les compteurs locaux du compte sur ses devis en base (+ reprend l'ancien compteur
 * non scopé une seule fois). Jamais d'écriture en base.
 */
export async function syncNumerotationFromServer(uid: string): Promise<void> {
  try {
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    const scopedKey = numerotationStorageKey(uid);
    if (legacy && !localStorage.getItem(scopedKey)) localStorage.setItem(scopedKey, legacy);
    if (legacy) localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    /* stockage indisponible */
  }
  const { data } = await supabase.from("devis").select("numero").eq("artisan_id", uid);
  const numbers = ((data ?? []) as { numero?: unknown }[])
    .map((r) => (typeof r.numero === "string" ? r.numero : ""))
    .filter(Boolean);
  seedNumerotationFromExisting(numbers, uid);
}

/** Numéros affichés dans Réglages › Numérotation (lecture seule). */
export async function nextNumbersForSettings(uid: string | null): Promise<{ devis: string; facture: string }> {
  const year = new Date().getFullYear();
  let factureNumbers: string[] = [];
  if (uid) {
    const { data } = await supabase
      .from("factures")
      .select("numero")
      .eq("artisan_id", uid)
      .like("numero", `F-${year}-%`);
    factureNumbers = ((data ?? []) as { numero?: unknown }[])
      .map((r) => (typeof r.numero === "string" ? r.numero : ""))
      .filter(Boolean);
  }
  return { devis: peekNextDocumentNumber("devis", year, uid), facture: nextFactureNumberFrom(factureNumbers, year) };
}

/**
 * Numéro de devis attribué par la base : RPC atomique next_numero('devis_annuel') → « D-AAAA-NNN »
 * (même compteur pour tous les appareils du compte et pour les devis préparés côté serveur).
 * Renvoie null hors ligne ou en cas d'erreur : l'appelant garde alors le compteur local.
 */
export async function allocateServerDevisNumber(): Promise<string | null> {
  try {
    const { data, error } = await supabase.rpc("next_numero", { p_kind: "devis_annuel" });
    if (error || typeof data !== "string" || !/^D-\d{4}-\d+$/.test(data)) return null;
    seedNumerotationFromExisting([data]);
    return data;
  } catch {
    return null;
  }
}
