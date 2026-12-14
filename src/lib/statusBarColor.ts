/** Durée du glissement PushPage (`PUSH_MS` dans PushPage.tsx). */
export const TOP_COLOR_TRANSITION_MS = 500;

const DEFAULT_EASING = "cubic-bezier(0.32, 0.72, 0, 1)";

export function setTopColor(
  color: string,
  durationMs = 0,
  easing = DEFAULT_EASING,
): void {
  const transition =
    durationMs > 0 ? `background-color ${durationMs}ms ${easing}` : "none";

  document.documentElement.style.transition = transition;
  document.body.style.transition = transition;
  document.documentElement.style.background = color;
  document.body.style.background = color;
  syncNativeStatusBar(color);
}

/** AD-9 · App native : texte de la barre d'état sombre sur fond clair, blanc sur fond noir (sans effet sur le web). */
function syncNativeStatusBar(color: string): void {
  const cap = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (!cap?.isNativePlatform?.()) return;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return;
  const h = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  const light = 0.299 * r + 0.587 * g + 0.114 * b > 160;
  void import("@capacitor/status-bar")
    .then(({ StatusBar, Style }) => StatusBar.setStyle({ style: light ? Style.Light : Style.Dark }))
    .catch(() => undefined);
}