import { useRef, useState } from "react";
import { Reception } from "./Reception";
import { TopBar } from "./TopBar";
import {
  TabBar,
  TabPlaceholder,
  type TabId,
} from "./components/TabBar/TabBar";

export function App() {
  const topBarRef = useRef<HTMLElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<TabId>("reception");

  return (
    <div ref={rootRef} className="root">
      <div className="app-pages">
        {tab === "reception" && (
          <>
            <TopBar ref={topBarRef} />
            <Reception headerRef={topBarRef} />
          </>
        )}
        {tab === "agenda" && <TabPlaceholder title="Agenda" />}
        {tab === "chantier" && <TabPlaceholder title="Chantier" />}
        {tab === "devis" && <TabPlaceholder title="Devis" />}
      </div>
      <TabBar active={tab} onChange={setTab} />
    </div>
  );
}

export default App;