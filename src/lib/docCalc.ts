/* Calculs partagés devis / factures côté app : mêmes règles que le serveur (api/_lib/factureCalc.ts, EN 16931).
   - montant de ligne = arrondi(q × pu, 2) ; TVA par taux = arrondi(base × taux, 2) ; TTC = HT + TVA
   - remise globale = lignes « rem » négatives, une par taux de TVA, au prorata et au centime près
   Aperçu, PDF, base, /payer et Stripe partent donc du même montant exact. */
import { computeFacture, r2, type FLine } from "../../api/_lib/factureCalc";

export { r2 };

export type CalcLine = { q: number; pu: number; tv: number };
export type CalcRemise = { mode: "percent" | "euro"; value: number } | null | undefined;
export type RemLine = { l: string; q: 1; u: ""; pu: number; tv: number; k: "rem" };

/** Valeurs telles qu'enregistrées en base : quantité à 3 décimales, prix unitaire au centime. */
export const normQ = (q: number) => Math.round((Number(q) || 0) * 1000) / 1000;
export const normPu = (pu: number) => r2(Number(pu) || 0);
const lineAmount = (x: CalcLine) => r2(normQ(x.q) * normPu(x.pu));

/** Total HT brut (avant remise globale), lignes arrondies au centime. */
export function brutHt(lines: readonly CalcLine[]): number {
  return r2(lines.reduce((a, x) => a + lineAmount(x), 0));
}

/** Montant de la remise globale (€ HT), borné au HT brut positif. */
export function remiseAmountOf(lines: readonly CalcLine[], remise: CalcRemise): number {
  if (!remise || !(Number(remise.value) > 0)) return 0;
  const positive = r2(lines.reduce((a, x) => a + Math.max(0, lineAmount(x)), 0));
  if (positive <= 0) return 0;
  const raw = remise.mode === "percent" ? (positive * Math.min(100, Number(remise.value))) / 100 : Number(remise.value);
  return r2(Math.min(Math.max(0, raw), positive));
}

export function remiseLabel(remise: CalcRemise): string {
  if (remise?.mode === "percent") return `Remise (${String(remise.value).replace(".", ",")} %)`;
  return "Remise";
}

/** Remise globale ventilée par taux de TVA (prorata des bases positives, reliquat sur le dernier taux). */
export function remiseLinesFor(lines: readonly CalcLine[], remise: CalcRemise): RemLine[] {
  const amount = remiseAmountOf(lines, remise);
  if (amount <= 0) return [];
  const by = new Map<number, number>();
  for (const x of lines) {
    const m = lineAmount(x);
    if (m <= 0) continue;
    const tv = Number(x.tv) || 0;
    by.set(tv, r2((by.get(tv) || 0) + m));
  }
  const rates = [...by.entries()].sort((a, b) => a[0] - b[0]);
  const total = rates.reduce((a, [, b]) => a + b, 0);
  const label = remiseLabel(remise);
  const out: RemLine[] = [];
  let left = amount;
  rates.forEach(([tv, base], i) => {
    const share = i === rates.length - 1 ? r2(left) : r2((amount * base) / total);
    left = r2(left - share);
    if (share > 0) out.push({ l: rates.length > 1 ? `${label} — TVA ${String(tv).replace(".", ",")} %` : label, q: 1, u: "", pu: -share, tv, k: "rem" });
  });
  return out;
}

export type DocTotals = {
  brut: number;
  remise: number;
  ht: number;
  rates: { r: number; base: number; tva: number }[];
  tva: number;
  ttc: number;
  retenue: number;
};

/** Totaux exacts d'un document (lignes + remise globale), identiques à computeFacture côté serveur. */
export function docTotals(
  lines: readonly CalcLine[],
  opts: { remise?: CalcRemise; zeroTva?: boolean; retenuePct?: number } = {},
): DocTotals {
  const rem = remiseLinesFor(lines, opts.remise);
  const all = [...lines, ...rem].map((x) => ({ l: "x", q: normQ(x.q), pu: normPu(x.pu), tv: Number(x.tv) || 0 })) as FLine[];
  const t = computeFacture(all, { zeroTva: opts.zeroTva, retenuePct: opts.retenuePct });
  return {
    brut: brutHt(lines),
    remise: r2(-rem.reduce((a, x) => a + x.pu, 0)),
    ht: t.ht,
    rates: t.rates,
    tva: t.tva,
    ttc: t.ttc,
    retenue: t.retenue,
  };
}

/** Acompte d'un document : pourcentage appliqué à chaque base HT par taux (au centime), au vrai taux de TVA.
    Même calcul que les factures d'acompte créées dans l'app et par le serveur (acompteLines). */
export function acompteTotalsFor(
  rates: readonly { r: number; base: number }[],
  pct: number,
  zeroTva = false,
): { ht: number; tva: number; ttc: number; lines: { base: number; tv: number }[] } {
  const p = Math.min(100, Math.max(0, Number(pct) || 0));
  if (p <= 0) return { ht: 0, tva: 0, ttc: 0, lines: [] };
  const lines = rates
    .filter((x) => x.base > 0.004)
    .map((x) => ({ base: r2((x.base * p) / 100), tv: zeroTva ? 0 : x.r }));
  const t = computeFacture(lines.map((x) => ({ l: "x", q: 1, pu: x.base, tv: x.tv })), { zeroTva });
  return { ht: t.ht, tva: t.tva, ttc: t.ttc, lines };
}
