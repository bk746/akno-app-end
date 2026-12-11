import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import Legal from "./components/Legal";
import { PublicBookingPage } from "./pages/PublicBookingPage";
import { PublicDevisPage, PublicFacturePage } from "./pages/PublicDocPage";
import { PremiersPasProvider } from "./components/onboarding/PremiersPas";
import { GuidedMissionHost, GuidedTourHost } from "./components/tour/GuidedTour";
import { LEGAL_DOC_BY_PATH } from "./lib/legal";
import { syncPushIfGranted } from "./lib/push";
import { supabase } from "./lib/supabase";
import { installSessionCleanup } from "./lib/sessionCleanup";
import { handleCheckoutReturn } from "./lib/checkoutReturn";
import { LockGate } from "./components/LockScreen";
import { AppToastHost, showToast } from "./components/AppToast";
import { PasswordRecoveryHost } from "./components/PasswordRecovery";
import { AbonnementHost } from "./components/Abonnement/AbonnementScreen";
import "./index.css";
import "./styles/large-screen.css";

function legalDocFromPathname(pathname: string): string | null {
  const path = pathname.replace(/\/$/, "") || "/";
  return LEGAL_DOC_BY_PATH[path] ?? null;
}

function publicBookingFromPathname(
  pathname: string,
): { token?: string; slug?: string } | null {
  const normalized = pathname.replace(/\/$/, "") || "/";
  const slugMatch = /^\/r\/([^/]+)$/.exec(normalized);
  if (slugMatch) return { slug: decodeURIComponent(slugMatch[1]) };
  const tokenMatch = /^\/reserver\/([^/]+)$/.exec(normalized);
  if (tokenMatch) return { token: decodeURIComponent(tokenMatch[1]) };
  return null;
}

/** Pages client : signature du devis (/accept/:token) et règlement de la facture (/payer/:token). */
function publicDocFromPathname(
  pathname: string,
): { kind: "devis" | "facture"; token: string } | null {
  const normalized = pathname.replace(/\/$/, "") || "/";
  const devis = /^\/accept\/([^/]+)$/.exec(normalized);
  if (devis) return { kind: "devis", token: decodeURIComponent(devis[1]) };
  const facture = /^\/payer\/([^/]+)$/.exec(normalized);
  if (facture) return { kind: "facture", token: decodeURIComponent(facture[1]) };
  return null;
}

function Root() {
  const publicDoc = publicDocFromPathname(window.location.pathname);
  if (publicDoc)
    return publicDoc.kind === "devis" ? (
      <PublicDevisPage token={publicDoc.token} />
    ) : (
      <PublicFacturePage token={publicDoc.token} />
    );
  const publicBooking = publicBookingFromPathname(window.location.pathname);
  if (publicBooking) return <PublicBookingPage {...publicBooking} />;
  const doc = legalDocFromPathname(window.location.pathname);
  if (doc) return <Legal doc={doc} />;
  return (
    <LockGate>
      <PremiersPasProvider>
        <App />
        <GuidedTourHost />
        <GuidedMissionHost />
      </PremiersPasProvider>
      <AbonnementHost />
      <PasswordRecoveryHost />
      <AppToastHost />
    </LockGate>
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

const isAppPath = () => {
  const path = window.location.pathname;
  return (
    !publicBookingFromPathname(path) &&
    !publicDocFromPathname(path) &&
    !legalDocFromPathname(path)
  );
};

const TOUCH_SCROLL_ALLOW_SELECTOR =
  ".sheet, .modal-sheet, .push-page, .maplibregl-map, .leaflet-container, [class*=\"onboarding\"], [role=\"dialog\"]";

function touchMoveShouldAllow(start: HTMLElement | null): boolean {
  let el: HTMLElement | null = start;
  while (el && el !== document.body) {
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (el.matches(TOUCH_SCROLL_ALLOW_SELECTOR)) return true;
    const { overflowY } = window.getComputedStyle(el);
    if (
      (overflowY === "auto" || overflowY === "scroll") &&
      el.scrollHeight > el.clientHeight
    ) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

document.addEventListener(
  "touchmove",
  (e) => {
    if (!isAppPath()) return;
    if (e.touches.length > 1) {
      e.preventDefault();
      return;
    }
    const target = e.target instanceof HTMLElement ? e.target : null;
    if (touchMoveShouldAllow(target)) return;
    e.preventDefault();
  },
  { passive: false },
);
if (isAppPath()) {
  // AD-51 · purge des données locales à la déconnexion / au changement de compte, retour Stripe hors onboarding.
  installSessionCleanup();
  void handleCheckoutReturn(showToast);
}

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
/**
 * Précharge le module de l'onglet Chantier quand l'app est au repos, pour que
 * sa première ouverture n'affiche pas d'écran noir pendant le chargement.
 */
function preloadChantierTab() {
  const path = window.location.pathname;
  if (
    publicBookingFromPathname(path) ||
    publicDocFromPathname(path) ||
    legalDocFromPathname(path)
  )
    return;
  const run = () => {
    void import("./pages/ChantierPage").catch(() => undefined);
  };
  const idle = (
    window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    }
  ).requestIdleCallback;
  window.setTimeout(() => {
    if (idle) idle(run, { timeout: 3000 });
    else run();
  }, 1500);
}
preloadChantierTab();
