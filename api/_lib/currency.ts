/* AD-110 · Monnaie d'un document lue côté serveur (e-mails, SMS, relances).
   Elle est enregistrée dans le JSON `lignes` : meta.m.akno.draftForm.currency. Absente = euro. */

const SYMBOLS: Record<string, string> = {
  EUR: "€",
  CHF: "CHF",
  USD: "$ US",
  GBP: "£",
  CAD: "$ CA",
  MAD: "MAD",
  XOF: "F CFA",
  XPF: "F CFP",
}

export function normalizeCurrency(v: unknown): string {
  const s = typeof v === "string" ? v.trim().toUpperCase() : ""
  return s in SYMBOLS ? s : "EUR"
}

export function currencyFromLignes(lignes: unknown): string {
  if (!Array.isArray(lignes)) return "EUR"
  const meta = lignes.find(x => x && typeof x === "object" && (x as { k?: string }).k === "meta") as
    | { m?: { akno?: { draftForm?: { currency?: unknown } } } }
    | undefined
  return normalizeCurrency(meta?.m?.akno?.draftForm?.currency)
}

/** Remplace le « € » final d'un montant formaté en euros par le symbole de la monnaie (euro : inchangé). */
export function withCurrency(formattedEuro: string, currency?: string | null): string {
  const c = normalizeCurrency(currency)
  if (c === "EUR") return formattedEuro
  return formattedEuro.replace(/\s?€(\s*HT)?\s*$/u, (_m, ht) => `\u00a0${SYMBOLS[c]}${ht || ""}`)
}

/* AD-110 · Paiement en ligne Stripe dans la monnaie du document.
   Toutes les monnaies d'Akno sont des monnaies de présentation Stripe (docs.stripe.com/currencies).
   XOF et XPF sont « zero-decimal » : le montant Stripe est en unités entières (pas de × 100).
   Le prélèvement SEPA n'existe qu'en euro : hors euro, carte uniquement. */
const STRIPE_CURRENCIES = new Set(["EUR", "CHF", "USD", "GBP", "CAD", "MAD", "XOF", "XPF"])
const ZERO_DECIMAL = new Set(["XOF", "XPF"])

export function stripeSupports(currency: string): boolean {
  return STRIPE_CURRENCIES.has(normalizeCurrency(currency))
}

/** Montant dans l'unité mineure attendue par Stripe (centimes, ou unités entières pour XOF / XPF). */
export function stripeUnitAmount(amount: number, currency: string): number {
  const c = normalizeCurrency(currency)
  return ZERO_DECIMAL.has(c) ? Math.round(amount) : Math.round(amount * 100)
}

/** TVA en euros figée à l'émission (art. 242 nonies A, I-14° / art. 266 CGI) : lignes > meta.m.akno.fxEmission. */
export type FxEmission = { currency: string; rate: number; date: string; tvaEur: number; source: string }

export function fxEmissionFromLignes(lignes: unknown): FxEmission | null {
  if (!Array.isArray(lignes)) return null
  const meta = lignes.find(x => x && typeof x === "object" && (x as { k?: string }).k === "meta") as
    | { m?: { akno?: { fxEmission?: Partial<FxEmission> } } }
    | undefined
  const fx = meta?.m?.akno?.fxEmission
  if (!fx || typeof fx !== "object") return null
  const rate = Number(fx.rate), tvaEur = Number(fx.tvaEur)
  if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(tvaEur) || typeof fx.date !== "string") return null
  return { currency: normalizeCurrency(fx.currency), rate, date: fx.date, tvaEur, source: String(fx.source || "BCE") }
}

/** Écrit fxEmission dans la ligne meta (créée si absente), sans toucher au reste des lignes. */
export function withFxEmission(lignes: unknown, fx: FxEmission): unknown[] {
  const list = Array.isArray(lignes) ? [...lignes] : []
  const i = list.findIndex(x => x && typeof x === "object" && (x as { k?: string }).k === "meta")
  if (i < 0) return [...list, { k: "meta", m: { akno: { fxEmission: fx } } }]
  const meta = list[i] as { k: string; m?: { akno?: Record<string, unknown> } & Record<string, unknown> }
  const m = meta.m && typeof meta.m === "object" ? meta.m : {}
  const akno = m.akno && typeof m.akno === "object" ? m.akno : {}
  list[i] = { ...meta, m: { ...m, akno: { ...akno, fxEmission: fx } } }
  return list
}

type Db = { from: (t: string) => any }

/** Monnaie d'une facture : la sienne, sinon celle du devis d'origine. */
export async function factureCurrency(supabase: Db, f: { lignes?: unknown; devis_id?: unknown }): Promise<string> {
  const own = currencyFromLignes(f.lignes)
  if (own !== "EUR" || !f.devis_id) return own
  try {
    const { data } = await supabase.from("devis").select("lignes").eq("id", String(f.devis_id)).maybeSingle()
    return currencyFromLignes((data as { lignes?: unknown } | null)?.lignes)
  } catch {
    return own
  }
}
