import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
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

  useEffect(() => {
    void supabase.auth.getSession().then(({ data: { session: s } }) => setSession(s));
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => subscription.unsubscribe();
  }, []);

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

  if (isOnboardingPending(session.user.user_metadata)) {
    return (
      <OnboardingApp
        initialScreen="signup-password"
        resumePending
        onSignupComplete={() => {
          void supabase.auth.refreshSession().then(({ data: { session: s } }) => {
            setSession(s);
            setTab("reception");
          });
        }}
      />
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
        {tab === "chantier" && (
          <>
            <ChantierTopBar ref={chantierTopBarRef} />
            <ChantierPage headerRef={chantierTopBarRef} />
          </>
        )}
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