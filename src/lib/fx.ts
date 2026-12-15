/* AD-110 · Taux de change pour le convertisseur du devis (référence : euro).
   Lus sur /api/fx (Frankfurter, taux de référence des banques centrales), gardés 12 h en mémoire et
   sur l'appareil. Indicatif seulement : le montant converti n'est jamais enregistré sur le devis. */

export type FxRates = {
  /** Date la plus récente des taux reçus (AAAA-MM-JJ). */
  date: string;
  /** 1 EUR = rates[code] unités de la monnaie. */
  rates: Record<string, number>;
  /** Date propre à chaque monnaie quand elle diffère. */
  dates?: Record<string, string>;
};

const FX_STORAGE_KEY = "akno.fx.v1";
const FX_TTL_MS = 12 * 60 * 60 * 1000;

let memo: { at: number; data: FxRates } | null = null;
let pending: Promise<FxRates | null> | null = null;

function isFxRates(v: unknown): v is FxRates {
  if (!v || typeof v !== "object") return false;
  const o = v as FxRates;
  return typeof o.date === "string" && !!o.rates && typeof o.rates === "object";
}

function readStored(): { at: number; data: FxRates } | null {
  try {
    const raw = globalThis.localStorage?.getItem(FX_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: unknown; data?: unknown };
    if (typeof parsed.at !== "number" || !isFxRates(parsed.data)) return null;
    return { at: parsed.at, data: parsed.data };
  } catch {
    return null;
  }
}

/** Taux déjà connus et encore frais (synchrone), sinon null. */
export function peekFxRates(): FxRates | null {
  const now = Date.now();
  if (memo && now - memo.at < FX_TTL_MS) return memo.data;
  const stored = readStored();
  if (stored && now - stored.at < FX_TTL_MS) {
    memo = stored;
    return stored.data;
  }
  return null;
}

/** Taux du jour (cache 12 h). null si le service est indisponible. */
export function loadFxRates(): Promise<FxRates | null> {
  const fresh = peekFxRates();
  if (fresh) return Promise.resolve(fresh);
  if (pending) return pending;
  pending = (async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch("/api/fx", { signal: ctrl.signal });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as unknown;
      if (!isFxRates(data)) throw new Error("format");
      memo = { at: Date.now(), data };
      try {
        globalThis.localStorage?.setItem(FX_STORAGE_KEY, JSON.stringify(memo));
      } catch {
        /* stockage plein ou indisponible : le cache mémoire suffit */
      }
      return data;
    } catch {
      /* Hors ligne : on garde au besoin les derniers taux connus, même anciens. */
      const stale = memo ?? readStored();
      return stale ? stale.data : null;
    } finally {
      clearTimeout(timer);
      pending = null;
    }
  })();
  return pending;
}

/** AD-110 · Derniers taux connus, même anciens (repli envoyé à l'émission d'une facture hors euro). */
export function lastKnownFxRates(): FxRates | null {
  return (memo ?? readStored())?.data ?? null;
}

/** Montant en euros d'un montant exprimé dans `currency`, ou null sans taux. */
export function toEuro(amount: number, currency: string, fx: FxRates | null): number | null {
  if (currency === "EUR") return amount;
  const rate = fx?.rates[currency];
  if (!rate || !Number.isFinite(rate) || rate <= 0) return null;
  return Math.round((amount / rate) * 100) / 100;
}
