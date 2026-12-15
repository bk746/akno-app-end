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
