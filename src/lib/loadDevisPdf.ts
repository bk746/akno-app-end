/* AD-74 · jsPDF (+ autotable, pako, fast-png ≈ 400 Ko) sorti du bundle de démarrage.
   Le module est chargé à la demande (et préchargé en différé par lib/preloadTabs) ;
   une fois chargé, peekMakePdf() le rend sans attente pour garder le geste utilisateur (partage iOS). */
type DevisPdfModule = typeof import("./devisPdf");

let mod: DevisPdfModule | null = null;
let pending: Promise<DevisPdfModule> | null = null;

export function loadDevisPdf(): Promise<DevisPdfModule> {
  if (mod) return Promise.resolve(mod);
  if (!pending) {
    pending = import("./devisPdf").then(
      (m) => {
        mod = m;
        return m;
      },
      (err: unknown) => {
        pending = null;
        throw err;
      },
    );
  }
  return pending;
}

/** makePdf déjà chargé (synchrone) ou null. */
export function peekMakePdf(): DevisPdfModule["makePdf"] | null {
  return mod?.makePdf ?? null;
}

/** makePdf, chargé si besoin. */
export async function loadMakePdf(): Promise<DevisPdfModule["makePdf"]> {
  return peekMakePdf() ?? (await loadDevisPdf()).makePdf;
}
