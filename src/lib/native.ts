/* AD-9 · Capacitor : tout ce qui est propre à l'app native (iOS / Android) passe par ici.
   Sur le web (PWA, Safari), isNative() vaut false et rien ne change : aucun code ci-dessous ne s'exécute. */
import { Capacitor } from "@capacitor/core";

export const isNative = (): boolean => Capacitor.isNativePlatform();

/** Origine de prod. L'app native charge le site en ligne (server.url) : les appels /api restent sur la même origine.
    Sert de repli si la page embarquée (dist) est affichée hors connexion. */
const env = (import.meta.env || {}) as Record<string, string | undefined>;
export const PROD_ORIGIN = (env.VITE_API_ORIGIN || "https://akno-app-end.vercel.app").trim().replace(/\/$/, "");

/** Lien profond de retour OAuth (à déclarer dans Supabase > Auth > URL Configuration > Redirect URLs). */
export const NATIVE_AUTH_CALLBACK = "com.akno.app://auth/callback";

/** Origine à utiliser pour les liens partagés (réservation, devis…) : jamais capacitor://localhost. */
export const webOrigin = (): string => (isNative() ? PROD_ORIGIN : window.location.origin);

/** navigator.vibrate n'existe pas dans la webview iOS : on le relaie vers le moteur haptique natif. */
function installHaptics() {
  const vibrate = (pattern: number | Iterable<number>): boolean => {
    const list = typeof pattern === "number" ? [pattern] : Array.from(pattern);
    void import("@capacitor/haptics").then(({ Haptics, ImpactStyle, NotificationType }) => {
      if (list.length > 1) return Haptics.notification({ type: NotificationType.Success });
      const ms = list[0] || 0;
      if (!ms) return;
      return Haptics.impact({ style: ms >= 15 ? ImpactStyle.Medium : ImpactStyle.Light });
    }).catch(() => undefined);
    return true;
  };
  try { Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true, writable: true }); } catch { /* ignoré */ }
}

/** Clavier (AD-103 · Keyboard.resize = "none") : la webview n'est plus redimensionnée, le clavier passe
    par-dessus et chaque écran suit son mouvement (voir lib/keyboard.ts). Le champ actif est ramené dans la
    zone visible (au-dessus du clavier) s'il se retrouve caché. */
async function installKeyboard() {
  const { Keyboard } = await import("@capacitor/keyboard");
  await Keyboard.addListener("keyboardDidShow", (info) => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !el.isContentEditable) return;
    const r = el.getBoundingClientRect();
    const visibleBottom = window.innerHeight - (info.keyboardHeight || 0);
    if (r.top < 0 || r.bottom > visibleBottom - 8) el.scrollIntoView({ block: "center", behavior: "smooth" });
  });
}

/** Retour OAuth (Apple / Google) par lien profond : échange du code PKCE contre une session. */
async function installDeepLinks() {
  const [{ App }, { supabase }] = await Promise.all([import("@capacitor/app"), import("./supabase")]);
  await App.addListener("appUrlOpen", async ({ url }) => {
    if (!url.startsWith(NATIVE_AUTH_CALLBACK)) return;
    const code = new URL(url.replace(/^com\.akno\.app:\/\//, "https://x/")).searchParams.get("code");
    try { const { Browser } = await import("@capacitor/browser"); await Browser.close(); } catch { /* déjà fermé */ }
    if (code) await supabase.auth.exchangeCodeForSession(code);
  });
}

/** Ouvre la page OAuth dans le navigateur intégré (natif uniquement). */
export async function openOAuthNative(url: string) {
  const { Browser } = await import("@capacitor/browser");
  await Browser.open({ url, presentationStyle: "popover" });
}

let installed = false;
/** À appeler tout en haut de main.tsx, avant le premier appel réseau. Ne fait rien sur le web. */
export function installNative() {
  if (installed || !isNative()) return;
  installed = true;
  installHaptics();
  const html = document.documentElement;
  html.classList.add("native", `native-${Capacitor.getPlatform()}`);
  void import("@capacitor/status-bar").then(({ StatusBar, Style }) => StatusBar.setStyle({ style: Style.Dark })).catch(() => undefined);
  void installKeyboard().catch(() => undefined);
  void installDeepLinks().catch(() => undefined);
}

/** Masque l'écran de lancement natif dès que le splash web (identique) est affiché. */
export function hideNativeSplash() {
  if (!isNative()) return;
  void import("@capacitor/splash-screen").then(({ SplashScreen }) => SplashScreen.hide({ fadeOutDuration: 200 })).catch(() => undefined);
}
