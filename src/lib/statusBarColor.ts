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
}