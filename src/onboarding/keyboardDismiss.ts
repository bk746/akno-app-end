import { isNative } from "../lib/native";
import { KEYBOARD_DURATION_MS } from "../lib/keyboard";

/** Ferme le clavier tout de suite (blur + hide natif) sans attendre la fin de l'animation. */
export function dismissKeyboard(): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement) {
    active.blur();
  }
  if (isNative()) {
    void import("@capacitor/keyboard")
      .then(({ Keyboard }) => Keyboard.hide())
      .catch(() => undefined);
  }
}

export async function dismissKeyboardAndWait(): Promise<void> {
  dismissKeyboard();

  if (isNative()) {
    await new Promise((r) => window.setTimeout(r, KEYBOARD_DURATION_MS + 40));
    return;
  }

  const vv = window.visualViewport;
  if (!vv) {
    await new Promise((r) => window.setTimeout(r, 320));
    return;
  }

  const threshold = 24;
  const deadline = Date.now() + 700;
  while (Date.now() < deadline) {
    const keyboardLikelyOpen =
      window.innerHeight - vv.height - vv.offsetTop > threshold;
    if (!keyboardLikelyOpen) break;
    await new Promise((r) => window.setTimeout(r, 40));
  }
  await new Promise((r) => window.setTimeout(r, 80));
}