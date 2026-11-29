/* Retour haptique léger, version web autonome (sans Capacitor).
   Ancienne app : src/lib/haptics.ts — sur le web, navigator.vibrate, ignoré si « réduire les animations ». */
export async function hapticTap(kind: "light" | "select" = "light") {
  try {
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) navigator.vibrate?.(kind === "select" ? 6 : 10)
  } catch { /* */ }
}
