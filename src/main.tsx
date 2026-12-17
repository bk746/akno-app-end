import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
// AD-74 · pages publiques (client de l'artisan) chargées à la demande : hors bundle de démarrage de l'app.
const Legal = lazy(() => import("./components/Legal"));
const PublicBookingPage = lazy(() =>
  import("./pages/PublicBookingPage").then((m) => ({ default: m.PublicBookingPage })),
);
const PublicDevisPage = lazy(() =>
  import("./pages/PublicDocPage").then((m) => ({ default: m.PublicDevisPage })),
);
const PublicFacturePage = lazy(() =>
  import("./pages/PublicDocPage").then((m) => ({ default: m.PublicFacturePage })),
);
// AD-35 · tableau de bord admin (/admin), chargé à la demande ; accès vérifié côté serveur (/api/admin).
const AdminPage = lazy(() => import("./pages/AdminPage"));
import { PremiersPasProvider } from "./components/onboarding/PremiersPas";
import { GuidedMissionHost, GuidedTourHost } from "./components/tour/GuidedTour";
import { LEGAL_DOC_BY_PATH } from "./lib/legal";
import { installNativePush, installPushPromptOnFirstGesture, syncPushIfGranted } from "./lib/push";
import { supabase } from "./lib/supabase";
import { installSessionCleanup } from "./lib/sessionCleanup";
import { handleCheckoutReturn } from "./lib/checkoutReturn";
import { LockGate } from "./components/LockScreen";
import { AppToastHost, showToast } from "./components/AppToast";
import { PasswordRecoveryHost } from "./components/PasswordRecovery";
import { AbonnementHost } from "./components/Abonnement/AbonnementScreen";
import "./index.css";
import "./styles/large-screen.css";
import "./styles/pushed-nav-light.css";
import { installTouchScrollGuard } from "./lib/touchScrollGuard";
import { startTabPreload } from "./lib/preloadTabs";
import { LaunchSplash } from "./components/LaunchSplash/LaunchSplash";
import { hideNativeSplash, installNative, isNative } from "./lib/native";
import { installKeyboardTracking } from "./lib/keyboard";
import { installIconBadge } from "./lib/iconBadge";

// AD-9 · Capacitor : haptique, barre d'état, clavier, liens profonds (natif uniquement, rien sur le web).
installNative();
// AD-103 · hauteur du clavier (natif : événements Capacitor ; web : visualViewport) → --kb, html.kb-open.
installKeyboardTracking();
// AD-103 · iOS n'applique :active (état pressé des boutons et des lignes) que si un écouteur touchstart existe.
document.addEventListener("touchstart", () => undefined, { passive: true });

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

function isAdminPathname(pathname: string): boolean {
  return (pathname.replace(/\/$/, "") || "/") === "/admin";
}

function Root() {
  if (isAdminPathname(window.location.pathname))
    return (
      <LockGate>
        <Suspense fallback={null}>
          <AdminPage />
        </Suspense>
        <AppToastHost />
      </LockGate>
    );
  const publicDoc = publicDocFromPathname(window.location.pathname);
  if (publicDoc)
    return (
      <Suspense fallback={null}>
        {publicDoc.kind === "devis" ? (
          <PublicDevisPage token={publicDoc.token} />
        ) : (
          <PublicFacturePage token={publicDoc.token} />
        )}
      </Suspense>
    );
  const publicBooking = publicBookingFromPathname(window.location.pathname);
  if (publicBooking)
    return (
      <Suspense fallback={null}>
        <PublicBookingPage {...publicBooking} />
      </Suspense>
    );
  const doc = legalDocFromPathname(window.location.pathname);
  if (doc)
    return (
      <Suspense fallback={null}>
        <Legal doc={doc} />
      </Suspense>
    );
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
  const pwa = isIosPwa() || isNative(); // AD-9 · l'app native s'affiche plein écran comme la PWA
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

// Fond noir figé sur iPhone : seul ce qui défile vraiment défile (voir lib/touchScrollGuard.ts).
installTouchScrollGuard(isAppPath);
if (isAppPath()) {
  // AD-51 · purge des données locales à la déconnexion / au changement de compte, retour Stripe hors onboarding.
  installSessionCleanup();
  // AD-56 · données et écrans des onglets préchargés : aucun temps mort au premier passage.
  startTabPreload();
  void handleCheckoutReturn(showToast);
}

void syncPushIfGranted();
if (isAppPath()) installPushPromptOnFirstGesture();
// AD-104 · app native iOS : notifications Apple (APNs), le push web n'existe pas dans la webview.
if (isAppPath()) installNativePush();
// AD-129 · app native : pastille de l'icône = total des pastilles de la barre d'onglets, 0 à la déconnexion.
if (isAppPath()) installIconBadge();
supabase.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
    void syncPushIfGranted();
  }
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LaunchSplash />
    <Root />
  </StrictMode>,
);
hideNativeSplash();
