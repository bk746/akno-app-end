import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { motion, useReducedMotion } from "motion/react";
import AppleMap, {
  APPLE_MAP_PRELOAD_INITIAL,
  setAppleMapPreloadMount,
} from "./components/ChantierMap/AppleMap";
import { Reception } from "./Reception";
import { TopBar } from "./TopBar";
import { AgendaPage, AgendaTopBar } from "./pages/AgendaPage";
import { ChantierPage, ChantierTopBar } from "./pages/ChantierPage";
import {
  FacturationPage,
  FacturationTopBar,
} from "./pages/FacturationPage";
import {
  AccountPage,
  AccountTopBar,
} from "./components/TabBar/AccountPage";
import {
  TabBar,
  type TabId,
} from "./components/TabBar/TabBar";
import { setTopColor } from "./lib/statusBarColor";
import { supabase } from "./lib/supabase";
import { OnboardingApp } from "./onboarding/OnboardingApp";
import { isOnboardingPending } from "./onboarding/onboardingPending";
import { Welcome } from "./onboarding/Welcome";
import {
  parseRdvIdFromUrl,
  queueAppointmentDeepLink,
  stripRdvSearchParam,
} from "./components/AppointmentFiche/AppointmentFiche";
import {
  parseChantierIdFromUrl,
  queueChantierDeepLink,
  stripChantierSearchParam,
} from "./components/ChantierFiche/ChantierFiche";
import {
  consumePendingNotificationNav,
  ensurePushServiceWorker,
} from "./lib/push";
import "./onboarding/OnboardingLayout.css";

export function App() {
  const topBarRef = useRef<HTMLDivElement>(null);
  const agendaTopBarRef = useRef<HTMLDivElement>(null);
  const chantierTopBarRef = useRef<HTMLDivElement>(null);
  const facturationTopBarRef = useRef<HTMLDivElement>(null);
  const accountTopBarRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<TabId>("reception");
  const appleMapPreloadRef = useRef<HTMLDivElement>(null);
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [onboardingOverlay, setOnboardingOverlay] = useState(false);
  const reduceMotion = useReducedMotion() ?? false;
  const handledRdvRef = useRef<{ id: string; at: number } | null>(null);

  useEffect(() => {
    void ensurePushServiceWorker();
  }, []);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data: { session: s } }) => setSession(s));
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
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

    const openChantierDeepLink = (sourceUrl?: string): boolean => {
      const id = parseChantierIdFromUrl(sourceUrl ?? window.location.href);
      if (!id) return false;
      queueChantierDeepLink(id);
      stripChantierSearchParam();
      setTab("chantier");
      return true;
    };

    const flushPendingNavigation = async () => {
      const cached = await consumePendingNotificationNav();
      if (cached && (openRdvDeepLink(cached) || openChantierDeepLink(cached))) {
        return;
      }
      if (openRdvDeepLink()) return;
      openChantierDeepLink();
    };

    void flushPendingNavigation();

    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; url?: string } | null;
      if (data?.type !== "akno-navigate" || typeof data.url !== "string") return;
      if (parseRdvIdFromUrl(data.url)) openRdvDeepLink(data.url);
      else if (parseChantierIdFromUrl(data.url)) openChantierDeepLink(data.url);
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
    setAppleMapPreloadMount(appleMapPreloadRef.current);
    return () => setAppleMapPreloadMount(null);
  }, []);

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

  if (showOnboardingLayer) {
    return (
      <div className="root app-onboarding-exit">
        {onboardingOverlay && !pending && (
          <motion.div
            className="app-onboarding-exit__underlay"
            initial={reduceMotion ? false : { scale: 0.96, opacity: 1 }}
            animate={
              reduceMotion
                ? { opacity: 1 }
                : { scale: 1, opacity: 1, transition: { duration: 0.45, ease: "easeOut" } }
            }
          >
            <TopBar ref={topBarRef} />
            <Reception headerRef={topBarRef} />
            <TabBar active="reception" onChange={setTab} />
          </motion.div>
        )}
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
              setTab("reception");
            });
          }}
        />
      </div>
    );
  }

  return (
    <div ref={rootRef} className="root">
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
        <AppleMap
          preload
          items={[]}
          selected={null}
          layer="sat"
          me={null}
          initial={APPLE_MAP_PRELOAD_INITIAL}
          onSelect={() => {}}
        />
      </div>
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
        <div hidden={tab !== "chantier"}>
          <ChantierTopBar ref={chantierTopBarRef} />
          <ChantierPage
            headerRef={chantierTopBarRef}
            tabActive={tab === "chantier"}
          />
        </div>
        {tab === "devis" && (
          <>
            <FacturationTopBar ref={facturationTopBarRef} />
            <FacturationPage headerRef={facturationTopBarRef} />
          </>
        )}
        {tab === "compte" && (
          <>
            <AccountTopBar ref={accountTopBarRef} />
            <AccountPage headerRef={accountTopBarRef} />
          </>
        )}
      </div>
      <TabBar active={tab} onChange={setTab} />
    </div>
  );
}

export default App;