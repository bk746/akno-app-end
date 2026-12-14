/* AD-103 · Clavier iOS : une seule source de vérité pour sa hauteur, et des éléments qui suivent son mouvement.

   App native (Capacitor, Keyboard.resize = "none") : la webview n'est plus redimensionnée (avant, elle
   rétrécissait d'un coup et tout le contenu sautait). Les événements keyboardWillShow / keyboardWillHide
   arrivent AU DÉBUT de l'animation du clavier, avec sa hauteur finale : on publie cette hauteur tout de suite
   (variable CSS --kb, classe html.kb-open) et les éléments concernés glissent avec la courbe du clavier.
   PWA / Safari : repli sur visualViewport (comportement inchangé, la page n'est jamais redimensionnée). */
import { isNative } from "./native";

/** Durée et courbe de l'animation du clavier iOS (UIKeyboardAnimationCurve ≈ ce cubic-bezier). */
export const KEYBOARD_DURATION_MS = 250;
export const KEYBOARD_EASING = "cubic-bezier(0.38, 0.7, 0.125, 1)";
/** En dessous, ce n'est pas un clavier (arrondis, barre d'outils Safari). */
const MIN_KEYBOARD_PX = 60;

export type KeyboardSource = "native" | "viewport";
type Listener = (height: number, source: KeyboardSource) => void;

let height = 0;
let installed = false;
const listeners = new Set<Listener>();

/** Hauteur actuelle du clavier en px (0 = fermé). En natif, valeur finale dès le début de l'animation. */
export function keyboardHeight(): number {
  return height;
}

export function onKeyboardChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function publish(next: number, source: KeyboardSource) {
  const h = Math.max(0, Math.round(next));
  if (Math.abs(h - height) < 1) return;
  height = h;
  const html = document.documentElement;
  html.style.setProperty("--kb", `${h}px`);
  html.classList.toggle("kb-open", h > 0);
  for (const fn of listeners) fn(h, source);
}

function viewportKeyboardHeight(): number {
  const vv = window.visualViewport;
  if (!vv) return 0;
  const hidden = window.innerHeight - vv.height - vv.offsetTop;
  return hidden >= MIN_KEYBOARD_PX ? hidden : 0;
}

/** À appeler une fois au démarrage (main.tsx). */
export function installKeyboardTracking(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  document.documentElement.style.setProperty("--kb", "0px");
  if (isNative()) {
    void import("@capacitor/keyboard")
      .then(async ({ Keyboard }) => {
        await Keyboard.addListener("keyboardWillShow", (info) => publish(info.keyboardHeight, "native"));
        await Keyboard.addListener("keyboardWillHide", () => publish(0, "native"));
      })
      .catch(() => undefined);
    return;
  }
  const vv = window.visualViewport;
  if (!vv) return;
  const sync = () => publish(viewportKeyboardHeight(), "viewport");
  vv.addEventListener("resize", sync);
  vv.addEventListener("scroll", sync);
}

const prefersReducedMotion = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * FLIP : `mutate` change la mise en page (marge du clavier, classe…). Les éléments donnés sont mesurés avant
 * et après, replacés visuellement où ils étaient, puis glissent jusqu'à leur nouvelle place avec la durée et la
 * courbe du clavier : ils suivent le clavier au lieu de sauter. Transform uniquement pendant l'animation.
 */
export function moveWithKeyboard(elements: Iterable<HTMLElement>, mutate: () => void): void {
  const list = Array.from(elements);
  if (list.length === 0 || prefersReducedMotion()) {
    mutate();
    return;
  }
  const before = list.map((el) => el.getBoundingClientRect().top);
  mutate();
  for (const el of list) {
    el.style.transition = "none";
    el.style.transform = "";
  }
  const deltas = list.map((el, i) => before[i]! - el.getBoundingClientRect().top);
  let moved = false;
  list.forEach((el, i) => {
    const d = deltas[i]!;
    if (Math.abs(d) < 1) return;
    moved = true;
    el.style.transform = `translate3d(0, ${d}px, 0)`;
  });
  if (!moved) {
    for (const el of list) el.style.transition = "";
    return;
  }
  // Lecture de mise en page : la position de départ est appliquée avant la transition.
  void list[0]!.offsetHeight;
  list.forEach((el, i) => {
    if (Math.abs(deltas[i]!) < 1) {
      el.style.transition = "";
      return;
    }
    el.style.transition = `transform ${KEYBOARD_DURATION_MS}ms ${KEYBOARD_EASING}`;
    el.style.transform = "translate3d(0, 0, 0)";
    const clear = (e: TransitionEvent) => {
      if (e.target !== el || e.propertyName !== "transform") return;
      el.removeEventListener("transitionend", clear);
      el.style.transition = "";
      el.style.transform = "";
    };
    el.addEventListener("transitionend", clear);
  });
}
