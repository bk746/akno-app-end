/* AD-110 · Monnaie d'un devis (et des factures qui en découlent).
   Absent = euro : les anciens documents restent strictement identiques. Changer de monnaie change
   seulement le symbole et le format, jamais les montants saisis. */
import { numberFormatter } from "./intlCache";

export const DOC_CURRENCIES = ["EUR", "CHF", "USD", "GBP", "CAD", "MAD", "XOF", "XPF"] as const;
export type DocCurrency = (typeof DOC_CURRENCIES)[number];
export const DEFAULT_DOC_CURRENCY: DocCurrency = "EUR";

/** Libellés de la liste de choix. */
export const DOC_CURRENCY_LABEL: Record<DocCurrency, string> = {
  EUR: "Euro (€)",
  CHF: "Franc suisse (CHF)",
  USD: "Dollar américain ($ US)",
  GBP: "Livre sterling (£)",
  CAD: "Dollar canadien ($ CA)",
  MAD: "Dirham marocain (MAD)",
  XOF: "Franc CFA (F CFA)",
  XPF: "Franc pacifique (F CFP)",
};

/** Valeur courte affichée à droite de la ligne « Monnaie ». */
export const DOC_CURRENCY_SHORT: Record<DocCurrency, string> = {
  EUR: "Euro (€)",
  CHF: "Franc suisse",
  USD: "Dollar US",
  GBP: "Livre sterling",
  CAD: "Dollar canadien",
  MAD: "Dirham",
  XOF: "Franc CFA",
  XPF: "Franc CFP",
};

/** Symbole placé après le montant (usage français : « 1 250,00 CHF »). */
export const DOC_CURRENCY_SYMBOL: Record<DocCurrency, string> = {
  EUR: "€",
  CHF: "CHF",
  USD: "$ US",
  GBP: "£",
  CAD: "$ CA",
  MAD: "MAD",
  XOF: "F CFA",
  XPF: "F CFP",
};

export function isDocCurrency(v: unknown): v is DocCurrency {
  return typeof v === "string" && (DOC_CURRENCIES as readonly string[]).includes(v);
}

export function normalizeDocCurrency(v: unknown): DocCurrency {
  const s = typeof v === "string" ? v.trim().toUpperCase() : "";
  return isDocCurrency(s) ? s : DEFAULT_DOC_CURRENCY;
}

export function docCurrencySymbol(currency?: string | null): string {
  return DOC_CURRENCY_SYMBOL[normalizeDocCurrency(currency)];
}

/** Remplace le « € » final d'un montant déjà formaté par le symbole de la monnaie (euro : inchangé). */
export function withDocCurrency(formattedEuro: string, currency?: string | null): string {
  const c = normalizeDocCurrency(currency);
  if (c === "EUR") return formattedEuro;
  return formattedEuro.replace(/\s?€\s*$/u, "\u00a0" + DOC_CURRENCY_SYMBOL[c]);
}

/** Montant au centime avec le symbole de la monnaie (euro : même rendu que l'Intl « EUR » d'origine). */
export function formatDocMoney(amount: number, currency?: string | null): string {
  const c = normalizeDocCurrency(currency);
  if (c === "EUR") {
    return numberFormatter("fr-FR", {
      style: "currency",
      currency: "EUR",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  }
  const num = numberFormatter("fr-FR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
  return `${num}\u00a0${DOC_CURRENCY_SYMBOL[c]}`;
}

/** Somme de documents en plusieurs monnaies : « 1 200 € + 300 CHF » (jamais additionnées entre elles). */
export function formatCurrencyTotals(
  totals: Readonly<Record<string, number>>,
  formatEuro: (amount: number) => string,
): string {
  const keys = Object.keys(totals).filter((k) => Math.abs(totals[k] ?? 0) > 0.004);
  if (keys.length === 0) return formatEuro(0);
  keys.sort((a, b) => (a === "EUR" ? -1 : b === "EUR" ? 1 : a.localeCompare(b)));
  return keys.map((k) => withDocCurrency(formatEuro(totals[k] ?? 0), k)).join(" + ");
}

/** Monnaie enregistrée dans le JSON `lignes` (meta.m.akno.draftForm.currency). */
export function docCurrencyFromLignes(lignes: unknown): DocCurrency {
  if (!Array.isArray(lignes)) return DEFAULT_DOC_CURRENCY;
  const meta = lignes.find(
    (x) => x && typeof x === "object" && (x as { k?: string }).k === "meta",
  ) as { m?: { akno?: { draftForm?: { currency?: unknown } } } } | undefined;
  return normalizeDocCurrency(meta?.m?.akno?.draftForm?.currency);
}
