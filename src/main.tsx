import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <div className="root">
      <div className="sheet">
        <div className="sheet-handle" />
      </div>
    </div>
  </StrictMode>,
);