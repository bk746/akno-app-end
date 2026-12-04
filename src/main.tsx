import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";

const standalone =
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as any).standalone;
const setH = () => {
  if (standalone)
    document.documentElement.style.setProperty(
      "--app-h",
      `${window.screen.height}px`,
    );
};
setH();
window.addEventListener("resize", setH);

const blockPinchZoom = (e: Event) => e.preventDefault();
document.addEventListener("gesturestart", blockPinchZoom, { passive: false });
document.addEventListener("gesturechange", blockPinchZoom, { passive: false });
document.addEventListener("gestureend", blockPinchZoom, { passive: false });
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