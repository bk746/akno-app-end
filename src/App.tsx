import {
  lazy,
  Suspense,
  startTransition,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Session } from "@supabase/supabase-js";
import { Reception } from "./Reception";
import { TopBar } from "./TopBar";
import { AgendaPage, AgendaTopBar } from "./pages/AgendaPage";
import {
  AccountPage,
  AccountTopBar,
} from "./components/TabBar/AccountPage";
import {
  TabBar,
  type TabId,
} from "./components/TabBar/TabBar";
import { setTopColor } from "./lib/statusBarColor";
import { peekStoredSession } from "./lib/sessionUser";
import { supabase } from "./lib/supabase";
import { useReceptionLocked } from "./lib/receptionLock";
import { useAccountState } from "./lib/accountApi";
import { OnboardingApp } from "./onboarding/OnboardingApp";
import { isOnboardingPending } from "./onboarding/onboardingPending";
import { Welcome } from "./onboarding/Welcome";
import {
  parseRdvIdFromUrl,
  queueAppointmentDeepLink,
  stripRdvSearchParam,
} from "./components/AppointmentFiche/AppointmentFiche";
import {
  consumePendingNotificationNav,
  ensurePushServiceWorker,
} from "./lib/push";
import "./onboarding/OnboardingLayout.css";

const ChantierPage = lazy(() =>
  import("./pages/ChantierPage").then((m) => ({ default: m.ChantierPage })),
);
const ChantierTopBar = lazy(() =>
  import("./pages/ChantierPage").then((m) => ({ default: m.ChantierTopBar })),
);
const FacturationPage = lazy(() =>
  import("./pages/FacturationPage").then((m) => ({
    default: m.FacturationPage,
  })),
);
const FacturationTopBar = lazy(() =>
  import("./pages/FacturationPage").then((m) => ({
    default: m.FacturationTopBar,
  })),
);
const ClientsPage = lazy(() =>
  import("./pages/ClientsPage").then((m) => ({ default: m.ClientsPage })),
);
const AppleMapPreload = lazy(() =>
  import("./components/ChantierMap/AppleMap").then((m) => ({
    default: m.default,
  })),
);

async function openChantierDeepLinkFromUrl(sourceUrl?: string): Promise<boolean> {
  const mod = await import("./components/ChantierFiche/ChantierFiche");
  const id = mod.parseChantierIdFromUrl(sourceUrl ?? window.location.href);
  if (!id) return false;
  mod.queueChantierDeepLink(id);
  mod.stripChantierSearchParam();
  return true;
}

function sameSession(a: Session | null | undefined, b: Session | null): boolean {
  if (!a || !b) return a === b;
  if (a.user.id !== b.user.id) return false;
  try {
    return JSON.stringify(a.user.user_metadata ?? {}) === JSON.stringify(b.user.user_metadata ?? {});
  } catch {
    return false;
  }
}

const LITE_FLAG_KEY = "akno.planLite";
function readLiteFlag(): boolean {
  try {
    return localStorage.getItem(LITE_FLAG_KEY) === "1";
  } catch {
    return false;
  }
}
function writeLiteFlag(lite: boolean) {
  try {
    if (lite) localStorage.setItem(LITE_FLAG_KEY, "1");
    else localStorage.removeItem(LITE_FLAG_KEY);
  } catch {
    /* stockage indisponible */
  }
}

export function App() {
  const topBarRef = useRef<HTMLDivElement>(null);
  const agendaTopBarRef = useRef<HTMLDivElement>(null);
  const chantierTopBarRef = useRef<HTMLDivElement>(null);
  const facturationTopBarRef = useRef<HTMLDivElement>(null);
  const accountTopBarRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Forfait Lite : la réceptionniste est verrouillée, l'app s'ouvre sur l'Agenda. Le forfait est
  // mémorisé sur l'appareil pour ouvrir directement le bon onglet, sans passer par Réception.
  const [tab, setTab] = useState<TabId>(() => (readLiteFlag() ? "agenda" : "reception"));
  const receptionLocked = useReceptionLocked();
  const { state: accountLoadState } = useAccountState();
  const appleMapPreloadRef = useRef<HTMLDivElement>(null);
  const [mapPreloadReady, setMapPreloadReady] = useState(false);
  // AD-74 · session déjà stockée sur l'appareil : l'app s'affiche tout de suite (plus d'écran noir
  // pendant le rafraîchissement du jeton). getSession / onAuthStateChange confirment ensuite, et
  // basculent sur l'écran de connexion si la session est refusée. Sans session locale : on attend.
  const [session, setSession] = useState<Session | null | undefined>(
    () => peekStoredSession<Session>() ?? undefined,
  );
  const [onboardingOverlay, setOnboardingOverlay] = useState(false);

  useEffect(() => {
    if (accountLoadState !== "ok") return;
    writeLiteFlag(receptionLocked);
    if (receptionLocked && !onboardingOverlay) setTab((t) => (t === "reception" ? "agenda" : t));
  }, [receptionLocked, accountLoadState, onboardingOverlay]);
  const handledRdvRef = useRef<{ id: string; at: number } | null>(null);

  useEffect(() => {
    void ensurePushServiceWorker();
  }, []);

  useEffect(() => {
    // AD-74b · même compte, mêmes métadonnées : on garde l'objet session actuel. Sinon chaque
    // confirmation (session locale → getSession, INITIAL_SESSION, TOKEN_REFRESHED) re-rendait toute
    // l'app et rejouait l'arrivée des pages ouvertes (PushPage).
    const apply = (s: Session | null) => setSession((prev) => (sameSession(prev, s) ? prev : s));
    void supabase.auth.getSession().then(({ data: { session: s } }) => apply(s));
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, s) => apply(s));
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;

    const openRdvDeepLink = (sourceUrl?: string): boolean => {
      const id = parseRdvIdFromUrl(sourceUrl ?? window.location.href);
      if (!id) return false;
      const now = Date.now();
      const prev = handledRdvRef.current;
      if (prev && prev.id === id && now - prev.at < 5000) return true;
      handledRdvRef.current = { id, at: now };
      queueAppointmentDeepLink(id);
      stripRdvSearchParam();
      setTab("agenda");
      return true;
    };

    const flushPendingNavigation = async () => {
      const cached = await consumePendingNotificationNav();
      if (cached) {
        if (openRdvDeepLink(cached)) return;
        if (await openChantierDeepLinkFromUrl(cached)) {
          startTransition(() => setTab("chantier"));
          return;
        }
      }
      if (openRdvDeepLink()) return;
      if (await openChantierDeepLinkFromUrl()) {
        startTransition(() => setTab("chantier"));
      }
    };

    void flushPendingNavigation();

    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; url?: string } | null;
      if (data?.type !== "akno-navigate" || typeof data.url !== "string") return;
      if (parseRdvIdFromUrl(data.url)) openRdvDeepLink(data.url);
      else void openChantierDeepLinkFromUrl(data.url).then((ok) => {
        if (ok) startTransition(() => setTab("chantier"));
      });
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") void flushPendingNavigation();
    };

    const onFocus = () => {
      void flushPendingNavigation();
    };

    navigator.serviceWorker?.addEventListener("message", onSwMessage);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);

    return () => {
      navigator.serviceWorker?.removeEventListener("message", onSwMessage);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
    };
  }, [session]);

  useLayoutEffect(() => {
    if (!mapPreloadReady) return;
    void import("./components/ChantierMap/AppleMap").then((m) => {
      m.setAppleMapPreloadMount(appleMapPreloadRef.current);
    });
    return () => {
      void import("./components/ChantierMap/AppleMap").then((m) => {
        m.setAppleMapPreloadMount(null);
      });
    };
  }, [mapPreloadReady]);

  useEffect(() => {
    if (!session) return undefined;
    const schedule = () => setMapPreloadReady(true);
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(schedule, { timeout: 4000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(schedule, 2500);
    return () => window.clearTimeout(id);
  }, [session]);

  useLayoutEffect(() => {
    setTopColor("#000");
  }, [tab]);

  if (session === undefined) {
    return <div className="root" aria-busy="true" />;
  }

  if (!session) {
    return <Welcome />;
  }

  const pending = isOnboardingPending(session.user.user_metadata);
  const showOnboardingLayer = pending || onboardingOverlay;
  /* AD-103 · une seule arborescence pour l'app : pendant la fin de l'onboarding, l'app est montée
     sous la couche d'onboarding EXACTEMENT comme elle le sera ensuite (mêmes éléments, mêmes positions).
     À la sortie, la couche s'efface en fondu et rien n'est remonté : plus d'écran noir ni d'apparition
     d'un coup de la barre d'onglets et de la modale « Configure… ». */
  const showApp = !pending;

  return (
    <div
      ref={rootRef}
      className={showOnboardingLayer ? "root app-onboarding-exit" : "root"}
    >
      {showApp && mapPreloadReady ? (
        <div
          ref={appleMapPreloadRef}
          style={{
            position: "fixed",
            left: 0,
            top: 0,
            width: 1,
            height: 1,
            overflow: "hidden",
            opacity: 0,
            pointerEvents: "none",
            zIndex: -1,
          }}
          aria-hidden
        >
          <Suspense fallback={null}>
            <AppleMapPreload
              preload
              items={[]}
              selected={null}
              layer="sat"
              me={null}
              initial={{ lat: 45.8992, lng: 6.1294, zoom: 12 }}
              onSelect={() => {}}
            />
          </Suspense>
        </div>
      ) : null}
      {showApp ? (
        <div className="app-pages">
          {tab === "reception" && (
            <>
              <TopBar ref={topBarRef} />
              <Reception headerRef={topBarRef} />
            </>
          )}
          {tab === "agenda" && (
            <>
              <AgendaTopBar ref={agendaTopBarRef} />
              <AgendaPage headerRef={agendaTopBarRef} />
            </>
          )}
          {tab === "chantier" && (
            <Suspense fallback={null}>
              <ChantierTopBar ref={chantierTopBarRef} />
              <ChantierPage
                headerRef={chantierTopBarRef}
                tabActive
              />
            </Suspense>
          )}
          {tab === "devis" && (
            <Suspense fallback={null}>
              <FacturationTopBar ref={facturationTopBarRef} />
              <FacturationPage headerRef={facturationTopBarRef} />
            </Suspense>
          )}
          {tab === "clients" && (
            <Suspense fallback={null}>
              <ClientsPage />
            </Suspense>
          )}
          {tab === "compte" && (
            <>
              <AccountTopBar ref={accountTopBarRef} />
              <AccountPage headerRef={accountTopBarRef} />
            </>
          )}
        </div>
      ) : null}
      {showApp ? <TabBar active={tab} onChange={setTab} /> : null}
      {showOnboardingLayer ? (
        <OnboardingApp
          key={`onboarding-${session.user.id}`}
          resumePending={pending}
          bootOnboardingStep={session.user.user_metadata?.onboarding_step}
          onRevealAppUnderlay={() => {
            setOnboardingOverlay(true);
            setTab("reception");
          }}
          onSignupComplete={() => {
            setOnboardingOverlay(false);
            void supabase.auth.refreshSession().then(({ data: { session: s } }) => {
              setSession(s);
              setTab(readLiteFlag() ? "agenda" : "reception");
            });
          }}
        />
      ) : null}
    </div>
  );
}

export default App;