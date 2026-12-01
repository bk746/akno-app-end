import { useLayoutEffect, useRef, useState } from "react";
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
  TabBar,
  type TabId,
} from "./components/TabBar/TabBar";

export function App() {
  const topBarRef = useRef<HTMLElement>(null);
  const agendaTopBarRef = useRef<HTMLElement>(null);
  const chantierTopBarRef = useRef<HTMLElement>(null);
  const facturationTopBarRef = useRef<HTMLElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<TabId>("reception");
  const appleMapPreloadRef = useRef<HTMLDivElement>(null);
  // ChantierPage reste montée (cachée) après sa première ouverture : carte déjà chargée au retour.
  const chantierVisitedRef = useRef(false);
  if (tab === "chantier") chantierVisitedRef.current = true;

  useLayoutEffect(() => {
    setAppleMapPreloadMount(appleMapPreloadRef.current);
    return () => setAppleMapPreloadMount(null);
  }, []);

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
        {tab === "chantier" && <ChantierTopBar ref={chantierTopBarRef} />}
        {chantierVisitedRef.current && (
          <div
            style={{
              display: tab === "chantier" ? undefined : "none",
              visibility: tab === "chantier" ? undefined : "hidden",
              pointerEvents: tab === "chantier" ? undefined : "none",
            }}
            aria-hidden={tab === "chantier" ? undefined : true}
          >
            <ChantierPage
              headerRef={chantierTopBarRef}
              active={tab === "chantier"}
            />
          </div>
        )}
        {tab === "devis" && (
          <>
            <FacturationTopBar ref={facturationTopBarRef} />
            <FacturationPage headerRef={facturationTopBarRef} />
          </>
        )}
      </div>
      <TabBar active={tab} onChange={setTab} />
    </div>
  );
}

export default App;