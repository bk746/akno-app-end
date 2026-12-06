import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";

function isIosPwa(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}

const setH = () => {
  const pwa = isIosPwa();
  document.documentElement.classList.toggle("ios-pwa", pwa);
  if (pwa) {
    document.documentElement.style.setProperty(
      "--app-h",
      `${window.screen.height}px`,
    );
  }
};
setH();
window.addEventListener("resize", setH);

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