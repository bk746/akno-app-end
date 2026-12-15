/* AD-110 · Taux de change (référence euro) pour le convertisseur des devis, servis par GET /api/fx.
   Source : Frankfurter v2 (gratuit, sans clé ; taux de référence BCE et autres banques centrales,
   couvre aussi MAD, XOF et XPF). Cache mémoire d'environ 12 h et cache CDN de 12 h. */

const FX_QUOTES = ["CHF", "USD", "GBP", "CAD", "MAD", "XOF", "XPF"] as const
const FX_URL = `https://api.frankfurter.dev/v2/rates?base=EUR&quotes=${FX_QUOTES.join(",")}`
const TTL_MS = 12 * 60 * 60 * 1000

type FxBody = { base: "EUR"; date: string; rates: Record<string, number>; dates: Record<string, string>; source: string }
let cache: { at: number; body: FxBody } | null = null

/** AD-110 · Taux d'une monnaie (1 EUR = rate unités) et sa date, ou null si indisponible. */
export async function fxRateFor(currency: string): Promise<{ rate: number; date: string; source: string } | null> {
  /* Francs CFA et CFP : parité fixe avec l'euro (1 € = 655,957 F CFA ; 1 000 F CFP = 8,38 €), plus juste qu'un taux de marché. */
  const peg = FIXED_PARITY[currency]
  if (peg) return { rate: peg, date: new Date().toISOString().slice(0, 10), source: "parité fixe" }
  const r = await fxRates()
  if (r.status !== 200) return null
  const b = r.body as FxBody
  const rate = Number(b.rates?.[currency])
  if (!Number.isFinite(rate) || rate <= 0) return null
  return { rate, date: b.dates?.[currency] || b.date, source: "Frankfurter" }
}

const FIXED_PARITY: Record<string, number> = { XOF: 655.957, XPF: 1000 / 8.38 }

export async function fxRates(): Promise<{ status: number; body: unknown; cacheControl: string }> {
  if (cache && Date.now() - cache.at < TTL_MS) {
    return { status: 200, body: cache.body, cacheControl: "public, max-age=3600, s-maxage=43200, stale-while-revalidate=86400" }
  }
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 6000)
    const res = await fetch(FX_URL, { signal: ctrl.signal, headers: { Accept: "application/json" } }).finally(() => clearTimeout(timer))
    if (!res.ok) throw new Error(`Frankfurter ${res.status}`)
    const rows = (await res.json()) as Array<{ date?: string; quote?: string; rate?: number }>
    const rates: Record<string, number> = {}
    const dates: Record<string, string> = {}
    let date = ""
    for (const r of Array.isArray(rows) ? rows : []) {
      const q = String(r.quote || "").toUpperCase()
      if (!(FX_QUOTES as readonly string[]).includes(q)) continue
      const rate = Number(r.rate)
      if (!Number.isFinite(rate) || rate <= 0) continue
      rates[q] = rate
      if (r.date) {
        dates[q] = r.date
        if (r.date > date) date = r.date
      }
    }
    if (!Object.keys(rates).length) throw new Error("Frankfurter : aucun taux")
    const body: FxBody = { base: "EUR", date, rates, dates, source: "Frankfurter" }
    cache = { at: Date.now(), body }
    return { status: 200, body, cacheControl: "public, max-age=3600, s-maxage=43200, stale-while-revalidate=86400" }
  } catch {
    if (cache) return { status: 200, body: cache.body, cacheControl: "public, max-age=600" }
    return { status: 502, body: { error: "Taux indisponibles." }, cacheControl: "no-store" }
  }
}
