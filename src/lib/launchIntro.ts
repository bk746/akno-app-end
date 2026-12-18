/* Intro logo Akno au lancement : l'écran de verrouillage attend sa fin avant de lancer Face ID. */
let done = typeof window === "undefined";
const listeners = new Set<() => void>();

export function isLaunchIntroDone(): boolean {
  return done;
}

export function markLaunchIntroDone(): void {
  if (done) return;
  done = true;
  listeners.forEach((fn) => fn());
  listeners.clear();
}

/** Appelle fn dès que l'intro est finie (tout de suite si déjà finie). Renvoie un désabonnement. */
export function onLaunchIntroDone(fn: () => void): () => void {
  if (done) {
    fn();
    return () => undefined;
  }
  listeners.add(fn);
  return () => listeners.delete(fn);
}
