import {
  forwardRef,
  useEffect,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { motion, useReducedMotion } from "motion/react";
import { Bell, FileText, Receipt } from "lucide-react";
import { MorphMenu } from "../components/MorphMenu/MorphMenu";
import { AppleSheet } from "../components/AppleSheet/AppleSheet";
import { AnimatedNumber } from "../components/Facturation/AnimatedNumber";
import { SegmentedSwipe } from "../components/Facturation/SegmentedSwipe";
import { DevisList } from "../components/Facturation/DevisList";
import { DevisFiche } from "../components/Facturation/DevisFiche";
import { FacturesList } from "../components/Facturation/FacturesList";
import { FactureFiche } from "../components/Facturation/FactureFiche";
import { RelancesList } from "../components/Facturation/RelancesList";
import { RelanceFiche } from "../components/Facturation/RelanceFiche";
import { FacturationReglages } from "../components/Facturation/FacturationReglages";
import { PushPage } from "../components/PushPage/PushPage";
import { getDevisDetail } from "../store/devis";
import { getFactureDetail } from "../store/factures";
import { getRelanceDetail } from "../store/relances";
import {
  cloneFacturationSettings,
  type FacturationSettings,
} from "../store/facturationSettings";
import EllipsisIcon from "../assets/icons/ellipsis.svg?react";
import PlusIcon from "../assets/icons/plus.svg?react";
import "../components/BotHeader/BotHeader.css";
import "./FacturationBot.css";
import "./FacturationPage.css";

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
type EyeG = { l: number; r: number; y: number; rx: number; ry: number };
const EYES: EyeG = { l: 109, r: 165, y: 117, rx: 14.5, ry: 31 };
const P = ["#E8F8EE", "#FFFFFF", "#B8F0C8", "#34C759", "#D4F5DC"];

const DEMO_METRICS = [
  { value: "5", caption: "devis en attente de signature" },
  { value: "3 240 €", caption: "à encaisser" },
  { value: "4", caption: "relances actives" },
] as const;

const METRIC_VALUE_STRINGS = DEMO_METRICS.map((m) => m.value);

let openFacturationReglagesHandler: (() => void) | null = null;

let facturationPlusOpenHandler: (() => void) | undefined;
let facturationPlusButtonEl: HTMLButtonElement | null = null;

function registerFacturationPlusOpenHandler(handler: () => void) {
  facturationPlusOpenHandler = handler;
  return () => {
    if (facturationPlusOpenHandler === handler) facturationPlusOpenHandler = undefined;
  };
}

function registerFacturationPlusButton(el: HTMLButtonElement | null) {
  facturationPlusButtonEl = el;
}

const NEW_ENTITY_ID = "new";

function useFacturationPlusMenuLabels(open: boolean) {
  useEffect(() => {
    if (!open) return;
    let tries = 0;
    let iconRoots: Root[] = [];
    const apply = () => {
      const panel = document.querySelector(".morph-menu__panel");
      if (!panel) {
        if (++tries < 24) requestAnimationFrame(apply);
        return;
      }
      const labels = panel.querySelectorAll(".morph-menu__row-label");
      if (labels.length < 2) {
        if (++tries < 24) requestAnimationFrame(apply);
        return;
      }
      labels[0].textContent = "Nouveau devis";
      labels[1].textContent = "Nouvelle facture";
      const icons = panel.querySelectorAll(".morph-menu__row-icon");
      iconRoots.forEach((r) => r.unmount());
      iconRoots = [];
      if (icons[0]) {
        const root = createRoot(icons[0]);
        root.render(<FileText size={20} strokeWidth={2} />);
        iconRoots.push(root);
      }
      if (icons[1]) {
        const root = createRoot(icons[1]);
        root.render(<Receipt size={20} strokeWidth={2} />);
        iconRoots.push(root);
      }
    };
    requestAnimationFrame(apply);
    return () => {
      iconRoots.forEach((r) => r.unmount());
    };
  }, [open]);
}

function useFacturationPlusThirdRowFrame(open: boolean) {
  const [frame, setFrame] = useState<{
    top: number;
    right: number;
    width: number;
  } | null>(null);

  useEffect(() => {
    if (!open) {
      setFrame(null);
      return;
    }
    const sync = () => {
      const panel = document.querySelector(".morph-menu__panel");
      if (!panel) return;
      const r = panel.getBoundingClientRect();
      setFrame({
        top: r.bottom,
        right: window.innerWidth - r.right,
        width: r.width,
      });
    };
    sync();
    const id = window.setInterval(sync, 32);
    return () => window.clearInterval(id);
  }, [open]);

  return frame;
}

function FacturationPlusMenuThirdRow({
  open,
  onPick,
}: {
  open: boolean;
  onPick: () => void;
}) {
  const frame = useFacturationPlusThirdRowFrame(open);
  if (!open || !frame) return null;

  return createPortal(
    <div
      style={{
        position: "fixed",
        top: frame.top,
        right: frame.right,
        width: frame.width,
        zIndex: 40000,
        boxSizing: "border-box",
        overflow: "hidden",
        background: "rgba(44, 44, 46, 0.78)",
        border: "0.5px solid rgba(255, 255, 255, 0.12)",
        borderTop: "none",
        borderBottomLeftRadius: 22,
        borderBottomRightRadius: 22,
        WebkitBackdropFilter: "blur(40px) saturate(180%)",
        backdropFilter: "blur(40px) saturate(180%)",
      }}
    >
      <div className="morph-menu__sep" />
      <button
        type="button"
        role="menuitem"
        className="morph-menu__row"
        style={{ width: "100%" }}
        onClick={onPick}
      >
        <span className="morph-menu__row-label">Nouvelle relance</span>
        <span className="morph-menu__row-icon" aria-hidden>
          <Bell size={20} strokeWidth={2} />
        </span>
      </button>
    </div>,
    document.body,
  );
}

const FACTURATION_PAGE_CSS = `
.facturation-page-root {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-height: 0;
  /* Sibling après la top bar : ne pas capter les taps du bandeau (feuille en position fixed). */
  pointer-events: none;
}

.facturation-page-root .facturation-seg,
.facturation-page-root .sheet {
  pointer-events: auto;
}

.facturation-page-root .sheet-veil {
  pointer-events: none;
}

.facturation-page__top-bar {
  z-index: 10;
  pointer-events: auto;
}

.facturation-sheet-list {
  margin: 0;
  padding: 0;
}

.facturation-page-root .sheet-content:not(.sheet-content--locked) {
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
}

.facturation-page-root .sheet-content.sheet-content--locked {
  overflow: hidden;
  touch-action: none;
}

.facturation-devis-row:active,
.facturation-facture-row:active,
.facturation-relance-row:active {
  transform: scale(0.98);
}

.facturation-page__dot--inactive {
  background: #8e8e93;
}

`;

/** État partagé top bar ↔ indicateur « Relance activée » (comme handlers Agenda/Chantier). */
const facturationSettingsStore = {
  settings: cloneFacturationSettings(),
  listeners: new Set<() => void>(),
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  },
  setSettings(next: FacturationSettings) {
    this.settings = next;
    this.listeners.forEach((l) => l());
  },
};

function useFacturationSettings(): FacturationSettings {
  const [, tick] = useState(0);
  useEffect(() => facturationSettingsStore.subscribe(() => tick((n) => n + 1)), []);
  return facturationSettingsStore.settings;
}

function FacturationBotEyes({ g = EYES }: { g?: EyeG }) {
  const reduce = useReducedMotion();
  const [blink, setBlink] = useState(false);
  const [look, setLook] = useState({ x: 0, y: 0 });
  useEffect(() => {
    if (reduce) return;
    let alive = true;
    const ts: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, f: () => void) =>
      ts.push(setTimeout(() => alive && f(), ms));
    const doBlink = () => {
      setBlink(true);
      at(120, () => setBlink(false));
      if (Math.random() < 0.22) {
        at(260, () => setBlink(true));
        at(380, () => setBlink(false));
      }
      at(rnd(3000, 6000), doBlink);
    };
    const amp = 9;
    const doLook = () => {
      const r = Math.random();
      const t =
        r < 0.3
          ? { x: -amp, y: rnd(-2, 2) }
          : r < 0.6
            ? { x: amp, y: rnd(-2, 2) }
            : r < 0.75
              ? { x: rnd(-3, 3), y: -amp * 0.7 }
              : r < 0.85
                ? { x: rnd(-3, 3), y: amp * 0.5 }
                : { x: rnd(-3, 3), y: rnd(-2, 2) };
      setLook(t);
      if (Math.random() < 0.4)
        at(rnd(180, 320), () =>
          setLook({
            x: t.x + rnd(-2.5, 2.5),
            y: t.y + rnd(-1.5, 1.5),
          }),
        );
      at(rnd(700, 1600), () => setLook({ x: 0, y: 0 }));
      at(rnd(2200, 5000), doLook);
    };
    at(rnd(800, 3000), doBlink);
    at(rnd(1200, 3500), doLook);
    return () => {
      alive = false;
      ts.forEach(clearTimeout);
    };
  }, [reduce]);
  return (
    <motion.g
      animate={{ x: look.x, y: look.y }}
      transition={{ type: "spring", stiffness: 260, damping: 20, mass: 0.6 }}
    >
      <motion.g
        style={{ transformBox: "fill-box", transformOrigin: "center" }}
        animate={{ scaleY: blink ? 0.1 : 1 }}
        transition={
          blink
            ? { duration: 0.06, ease: "easeIn" }
            : { type: "spring", stiffness: 500, damping: 30 }
        }
      >
        <ellipse cx={g.l} cy={g.y} rx={g.rx} ry={g.ry} fill="#000" />
        <ellipse cx={g.r} cy={g.y} rx={g.rx} ry={g.ry} fill="#000" />
      </motion.g>
    </motion.g>
  );
}

function FacturationBot({ size = 120 }: { size?: number }) {
  const v = {
    width: size,
    height: size,
    "--o0": P[0],
    "--o1": P[1],
    "--o2": P[2],
    "--o3": P[3],
    "--o4": P[4],
    "--od": "-4s",
    "--os": `${Math.max(1, size * 0.06)}px`,
    "--oa": ".32",
  } as CSSProperties;
  return (
    <span aria-hidden className="orb" style={v}>
      <span className="orb-in">
        <span className="orb-rot">
          <i />
          <i />
          <i />
          <i />
        </span>
      </span>
      <span className="orb-sh" />
      <svg viewBox="0 0 267 267" width={size} height={size} className="orb-ey">
        <FacturationBotEyes />
      </svg>
    </span>
  );
}

export const FacturationTopBar = forwardRef<HTMLDivElement>(
  function FacturationTopBar(_props, ref) {
    return (
      <header className="top-bar facturation-page__top-bar">
        <h1 className="top-bar__title">Facturation</h1>
        <div ref={ref} className="top-bar__motion">
        <div className="top-bar__pill">
          <button
            ref={(node) => registerFacturationPlusButton(node)}
            type="button"
            className="top-bar__btn"
            aria-label="Ajouter"
            aria-haspopup="menu"
            onClick={(e) => {
              e.stopPropagation();
              facturationPlusOpenHandler?.();
            }}
          >
            <PlusIcon
              className="top-bar__icon top-bar__icon--plus"
              aria-hidden
            />
          </button>
          <button
            type="button"
            className="top-bar__btn"
            aria-label="Réglages"
            onClick={(e) => {
              e.stopPropagation();
              openFacturationReglagesHandler?.();
            }}
          >
            <EllipsisIcon
              className="top-bar__icon top-bar__icon--ellipsis"
              aria-hidden
            />
          </button>
        </div>
        </div>
      </header>
    );
  },
);

function FacturationBotHeader({
  value,
  caption,
  relanceActive,
}: {
  value: string;
  caption: string;
  relanceActive: boolean;
}) {
  const statusLabel = relanceActive ? "Relance activée" : "Relance désactivée";
  return (
    <section
      className="bot-header"
      aria-label={relanceActive ? "Relances automatiques activées" : "Relances automatiques désactivées"}
    >
      <div className="bot-header__avatar" aria-hidden>
        <div className="bot-header__image-wrap">
          <FacturationBot size={120} />
        </div>
      </div>
      <p className="bot-header__status-row">
        <span
          className={
            relanceActive
              ? "bot-header__dot facturation-page__dot--active"
              : "bot-header__dot facturation-page__dot--inactive"
          }
          aria-hidden
        />
        <span>{statusLabel}</span>
      </p>
      <AnimatedNumber
        value={value}
        caption={caption}
        valueStrings={METRIC_VALUE_STRINGS}
      />
    </section>
  );
}

type FacturationPageProps = {
  headerRef: RefObject<HTMLElement | null>;
};

export function FacturationPage({ headerRef }: FacturationPageProps) {
  const [segment, setSegment] = useState(1);
  const [devisFicheOpen, setDevisFicheOpen] = useState(false);
  const [devisFicheId, setDevisFicheId] = useState<string | null>(null);
  const [factureFicheOpen, setFactureFicheOpen] = useState(false);
  const [factureFicheId, setFactureFicheId] = useState<string | null>(null);
  const [relanceFicheOpen, setRelanceFicheOpen] = useState(false);
  const [relanceFicheId, setRelanceFicheId] = useState<string | null>(null);
  const [reglagesOpen, setReglagesOpen] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const facturationSettings = useFacturationSettings();
  const { value, caption } = DEMO_METRICS[segment];

  useEffect(
    () => registerFacturationPlusOpenHandler(() => setPlusOpen(true)),
    [],
  );

  useFacturationPlusMenuLabels(plusOpen);

  useEffect(() => {
    openFacturationReglagesHandler = () => setReglagesOpen(true);
    return () => {
      openFacturationReglagesHandler = null;
    };
  }, []);
  /** Pas de titre feuille : alignement du 1er titre de section identique sur les 3 onglets. */
  const sheetTitle = "";

  const openDevisFiche = (id: string) => {
    setDevisFicheId(id);
    setDevisFicheOpen(true);
  };

  /** Même fermeture que `PushPage` `onClose` après le swipe (état `open` → false). */
  const closeDevisFiche = () => {
    setDevisFicheOpen(false);
    setDevisFicheId(null);
  };

  const openFactureFiche = (id: string) => {
    setFactureFicheId(id);
    setFactureFicheOpen(true);
  };

  const closeFactureFiche = () => {
    setFactureFicheOpen(false);
    setFactureFicheId(null);
  };

  const openRelanceFiche = (id: string) => {
    setRelanceFicheId(id);
    setRelanceFicheOpen(true);
  };

  const closeRelanceFiche = () => {
    setRelanceFicheOpen(false);
    setRelanceFicheId(null);
  };

  const startNewDevis = () => {
    setSegment(0);
    setPlusOpen(false);
    if (getDevisDetail(NEW_ENTITY_ID)) openDevisFiche(NEW_ENTITY_ID);
  };

  const startNewFacture = () => {
    setSegment(1);
    setPlusOpen(false);
    if (getFactureDetail(NEW_ENTITY_ID)) openFactureFiche(NEW_ENTITY_ID);
  };

  const startNewRelance = () => {
    setSegment(2);
    setPlusOpen(false);
    if (getRelanceDetail(NEW_ENTITY_ID)) openRelanceFiche(NEW_ENTITY_ID);
  };

  return (
    <>
      <style>{FACTURATION_PAGE_CSS}</style>
      <div className="facturation-page-root">
        <FacturationBotHeader
          value={value}
          caption={caption}
          relanceActive={facturationSettings.relances.automaticEnabled}
        />
        <SegmentedSwipe active={segment} onChange={setSegment} />
        <AppleSheet title={sheetTitle} headerRef={headerRef}>
          <div className="facturation-sheet-list">
            {segment === 0 ? (
              <DevisList onOpenDevis={openDevisFiche} />
            ) : segment === 1 ? (
              <FacturesList onOpenFacture={openFactureFiche} />
            ) : (
              <RelancesList onOpenRelance={openRelanceFiche} />
            )}
          </div>
        </AppleSheet>
      </div>
      {createPortal(
        <PushPage
          open={devisFicheOpen}
          onClose={closeDevisFiche}
          title=""
          transparentHeader
        >
          {devisFicheId ? <DevisFiche devisId={devisFicheId} /> : null}
        </PushPage>,
        document.body,
      )}
      {createPortal(
        <PushPage
          open={factureFicheOpen}
          onClose={closeFactureFiche}
          title=""
          transparentHeader
        >
          {factureFicheId ? (
            <FactureFiche factureId={factureFicheId} />
          ) : null}
        </PushPage>,
        document.body,
      )}
      {createPortal(
        <PushPage
          open={relanceFicheOpen}
          onClose={closeRelanceFiche}
          title=""
          transparentHeader
        >
          {relanceFicheId ? (
            <RelanceFiche relanceId={relanceFicheId} />
          ) : null}
        </PushPage>,
        document.body,
      )}
      {createPortal(
        <PushPage
          open={reglagesOpen}
          onClose={() => setReglagesOpen(false)}
          title=""
          transparentHeader
        >
          <FacturationReglages
            settings={facturationSettingsStore.settings}
            onSettingsChange={(next) =>
              facturationSettingsStore.setSettings(next)
            }
          />
        </PushPage>,
        document.body,
      )}
      <MorphMenu
        open={plusOpen}
        onClose={() => setPlusOpen(false)}
        getAnchor={() => facturationPlusButtonEl}
        onNewAppointment={startNewDevis}
        onNewTask={startNewFacture}
      />
      <FacturationPlusMenuThirdRow
        open={plusOpen}
        onPick={startNewRelance}
      />
    </>
  );
}

export default FacturationPage;