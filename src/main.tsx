import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";

const standalone =
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as { standalone?: boolean }).standalone;

function isInputLikeFocused(): boolean {
  const el = document.activeElement;
  if (!el || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
}

function syncVvFix() {
  const root = document.documentElement;
  if (!standalone) {
    root.classList.remove("vv-fix");
    return;
  }
  if (isInputLikeFocused()) {
    root.classList.remove("vv-fix");
    return;
  }
  const gap = window.screen.height - window.innerHeight;
  if (gap > 0 && gap <= 100) {
    root.classList.add("vv-fix");
  } else {
    root.classList.remove("vv-fix");
  }
}

const setH = () => {
  if (standalone) {
    document.documentElement.style.setProperty(
      "--app-h",
      `${window.screen.height}px`,
    );
  }
  syncVvFix();
};

setH();

window.addEventListener("resize", setH);
window.addEventListener("orientationchange", setH);
window.addEventListener("pageshow", setH);
document.addEventListener("visibilitychange", setH);
window.visualViewport?.addEventListener("resize", setH);
document.addEventListener("focusin", syncVvFix);
document.addEventListener("focusout", () => {
  requestAnimationFrame(syncVvFix);
});

document.addEventListener(
  "touchmove",
  (e) => {
    if (e.touches.length > 1) e.preventDefault();
  },
  { passive: false },
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);