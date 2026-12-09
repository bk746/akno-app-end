import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import Legal from "./components/Legal";
import { PublicBookingPage } from "./pages/PublicBookingPage";
import { PremiersPasProvider } from "./components/onboarding/PremiersPas";
import { GuidedMissionHost, GuidedTourHost } from "./components/tour/GuidedTour";
import { LEGAL_DOC_BY_PATH } from "./lib/legal";
import { syncPushIfGranted } from "./lib/push";
import { supabase } from "./lib/supabase";
import "./index.css";
import "./styles/large-screen.css";

function legalDocFromPathname(pathname: string): string | null {
  const path = pathname.replace(/\/$/, "") || "/";
  return LEGAL_DOC_BY_PATH[path] ?? null;
}

function publicBookingTokenFromPathname(pathname: string): string | null {
  const normalized = pathname.replace(/\/$/, "") || "/";
  const match = /^\/reserver\/([^/]+)$/.exec(normalized);
  return match ? decodeURIComponent(match[1]) : null;
}

function Root() {
  const publicToken = publicBookingTokenFromPathname(window.location.pathname);
  if (publicToken) return <PublicBookingPage token={publicToken} />;
  const doc = legalDocFromPathname(window.location.pathname);
  if (doc) return <Legal doc={doc} />;
  return (
    <PremiersPasProvider>
      <App />
      <GuidedTourHost />
      <GuidedMissionHost />
    </PremiersPasProvider>
  );
}

function isIosPwa(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}

const setH = () => {
  const pwa = isIosPwa();
  document.documentElement.classList.toggle("ios-pwa", pwa);
  document.documentElement.style.setProperty(
    "--app-h",
    `${window.innerHeight}px`,
  );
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

void syncPushIfGranted();
supabase.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
    void syncPushIfGranted();
  }
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);