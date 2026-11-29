import { StrictMode, useRef } from "react";
import { createRoot } from "react-dom/client";
import { Reception } from "./Reception";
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

function App() {
  const topBarRef = useRef<HTMLElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  return (
    <div ref={rootRef} className="root">
      <TopBar ref={topBarRef} backdropRef={rootRef} />
      <Reception headerRef={topBarRef} />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);