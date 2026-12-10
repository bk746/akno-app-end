import { useLayoutEffect, useRef, type RefObject } from "react";
import { revealInScroll } from "./facturationScroll";

/** Assureurs décennale courants en France. */
export const ASSUREURS_DECENNALE = [
  "AXA France",
  "Allianz",
  "MMA",
  "MAAF Pro",
  "MAIF",
  "Groupama",
  "Generali",
  "SMABTP",
  "L'Auxiliaire",
  "MAF (Mutuelle des Architectes Français)",
  "SMA",
  "Covéa",
  "Hiscox",
  "QBE",
  "Swiss Life",
  "Thélem assurances",
  "MACIF",
  "GAN Assurances",
  "Areas",
  "Albingia",
  "CNA",
  "Abeille Assurances",
  "Matmut",
] as const;

/** Médiateurs de la consommation courants. */
export const MEDIATEURS_CONSOMMATION = [
  "CM2C",
  "Médiation de la consommation CNPM",
  "MCP Médiation",
  "Medicys",
  "AME Conso",
  "SAS Médiation Solution",
] as const;

export const SUGGESTIONS_MAX = 4;

/** Minuscules, sans accents ni ponctuation. */
export function normalizeSuggest(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Distance d'édition (insertion, suppression, substitution, transposition). */
function editDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  for (let i = 0; i < rows; i += 1) d[i]![0] = i;
  for (let j = 0; j < cols; j += 1) d[0]![j] = j;
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, d[i - 2]![j - 2]! + 1);
      }
      d[i]![j] = best;
    }
  }
  return d[a.length]![b.length]!;
}

/** Faute de frappe tolérée : 1 édition sur les 3 ou 4 premières lettres d'un mot. */
function fuzzyStart(query: string, words: string[], squashed: string): boolean {
  const q = query.replace(/\s/g, "");
  if (q.length < 3) return false;
  const k = Math.min(q.length, 4);
  const head = q.slice(0, k);
  const starts = [...words, squashed];
  return starts.some((start) =>
    [k - 1, k, k + 1].some((len) => {
      if (len < 2 || start.length < len) return false;
      return editDistance(head, start.slice(0, len)) <= 1;
    }),
  );
}

type MatchOptions = {
  /** Liste de choix (communes) : affichée même champ vide ou valeur déjà égale à un choix. */
  pickList?: boolean;
  max?: number;
};

/**
 * Suggestions pour la valeur saisie : préfixe, puis contenu, puis faute de frappe.
 * Liste vide si le champ est vide ou égal à une suggestion (sauf liste de choix).
 */
export function matchSuggestions(
  query: string,
  items: readonly string[],
  { pickList = false, max = SUGGESTIONS_MAX }: MatchOptions = {},
): string[] {
  const q = normalizeSuggest(query);
  if (!q) return pickList ? items.slice(0, max) : [];
  const entries = items.map((item, index) => {
    const n = normalizeSuggest(item);
    return { item, index, n, words: n.split(" "), squashed: n.replace(/\s/g, "") };
  });
  if (entries.some((entry) => entry.n === q)) {
    return pickList && items.length > 1 ? items.slice(0, max) : [];
  }
  const scored: { item: string; index: number; score: number }[] = [];
  for (const entry of entries) {
    let score = -1;
    if (entry.n.startsWith(q)) score = 0;
    else if (entry.words.some((word) => word.startsWith(q))) score = 1;
    else if (entry.n.includes(q)) score = 2;
    else if (fuzzyStart(q, entry.words, entry.squashed)) score = 3;
    if (score >= 0) scored.push({ item: entry.item, index: entry.index, score });
  }
  scored.sort((a, b) => a.score - b.score || a.index - b.index);
  return scored.slice(0, max).map((entry) => entry.item);
}

type SuggestListProps = {
  items: readonly string[];
  rowRef: RefObject<HTMLDivElement | null>;
  inputRef: RefObject<HTMLInputElement | null>;
  onPick: (value: string) => void;
};

/** Lignes blanches sous le champ actif ; un tap remplit le champ sans fermer le clavier. */
export function SuggestList({ items, rowRef, inputRef, onPick }: SuggestListProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const key = items.join("|");

  useLayoutEffect(() => {
    const row = rowRef.current;
    const list = listRef.current;
    if (!row || !list) return;
    if (document.activeElement !== inputRef.current) return;
    revealInScroll(row, list);
  }, [key, rowRef, inputRef]);

  if (items.length === 0) return null;
  return (
    <div ref={listRef} className="facturation-setup__suggest" role="listbox" aria-label="Suggestions">
      {items.map((item) => (
        <button
          key={item}
          type="button"
          role="option"
          aria-selected={false}
          className="facturation-setup__suggest-item"
          // Garde le focus du champ : le clavier reste ouvert et la liste ne disparaît pas avant le tap.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(item)}
        >
          {item}
        </button>
      ))}
    </div>
  );
}
