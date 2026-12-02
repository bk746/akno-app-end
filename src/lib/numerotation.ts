export type NumerotationDocKind = "devis" | "facture" | "avoir";

const STORAGE_KEY = "akno.facturation.numerotation.v1";

type CounterBag = Record<string, number>;

function counterKey(kind: NumerotationDocKind, year: number): string {
  const letter = kind === "devis" ? "D" : kind === "avoir" ? "A" : "F";
  return `${letter}-${year}`;
}

function readCounters(): CounterBag {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as CounterBag;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeCounters(counters: CounterBag): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(counters));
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
export function seedNumerotationFromExisting(numbers: readonly string[]): void {
  const counters = readCounters();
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
  if (changed) writeCounters(counters);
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