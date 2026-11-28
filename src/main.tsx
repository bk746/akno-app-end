import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Sheet } from "./Sheet";
import { TopBar } from "./TopBar";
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

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <div className="root">
      <TopBar />
      <Sheet />
    </div>
  </StrictMode>,
);