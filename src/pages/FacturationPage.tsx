import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import {
  MOTION_FADE,
  motionListRowInsert,
  motionTransitionStandard,
} from "../lib/motion";
import { Bell, File, FileText, History } from "lucide-react";
import { MorphMenu } from "../components/MorphMenu/MorphMenu";
import { AppleSheet } from "../components/AppleSheet/AppleSheet";
import { AnimatedNumber } from "../components/Facturation/AnimatedNumber";
import { SegmentedSwipe } from "../components/Facturation/SegmentedSwipe";
import { DevisFiche } from "../components/Facturation/DevisFiche";
import { FactureFiche } from "../components/Facturation/FactureFiche";
import {
  DocList,
  type DocListItem,
  type DocListSection,
} from "../components/Facturation/DocList";
import { RelancesList } from "../components/Facturation/RelancesList";
import { RelanceFiche } from "../components/Facturation/RelanceFiche";
import { FacturationReglages } from "../components/Facturation/FacturationReglages";
import { PushPage } from "../components/PushPage/PushPage";
import { ModalSheet } from "../components/ModalSheet/ModalSheet";
import {
  NouveauDoc,
  type NouveauDocLaunch,
} from "../components/Facturation/NouveauDoc";
import { HistoriqueDocs } from "../components/Facturation/HistoriqueDocs";
import {
  DEVIS_STATUS_COLOR,
  DEVIS_STATUS_LABEL,
  deleteDevis,
  duplicateDevisDirect,
  formatDevisAmountTtc,
  getAllDevis,
  getDevisDetail,
  isDevisUnread,
  type Devis,
} from "../store/devis";
import {
  createFactureFromDevis,
  FACTURE_AVOIR_STATUS_COLOR,
  FACTURE_AVOIR_STATUS_LABEL,
  FACTURE_STATUS_COLOR,
  FACTURE_STATUS_LABEL,
  factureEmissionShortLabel,
  formatFactureAmountTtc,
  getAllFactures,
  getFactureDetail,
  getRecentFacturesAndAvoirs,
  isFactureUnread,
  type Facture,
  type FactureStatus,
} from "../store/factures";
import { SuccessHud } from "../components/SuccessHud";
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
let facturationHistoryOpenHandler: (() => void) | undefined;
let facturationPlusButtonEl: HTMLButtonElement | null = null;

function registerFacturationPlusOpenHandler(handler: () => void) {
  facturationPlusOpenHandler = handler;
  return () => {
    if (facturationPlusOpenHandler === handler) facturationPlusOpenHandler = undefined;
  };
}

function registerFacturationHistoryOpenHandler(handler: () => void) {
  facturationHistoryOpenHandler = handler;
  return () => {
    if (facturationHistoryOpenHandler === handler) {
      facturationHistoryOpenHandler = undefined;
    }
  };
}

function registerFacturationPlusButton(el: HTMLButtonElement | null) {
  facturationPlusButtonEl = el;
}

const NEW_ENTITY_ID = "new";
const DOC_SHEET_DISMISS_MS = 350;
/** Durée alignée sur `PushPage` (`PUSH_MS`). */
const PUSH_PAGE_DISMISS_MS = 500;

type DocFicheScope = "main" | "historique";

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

.facturation-devis-row--exit {
  transition: opacity 0.28s ease-out, transform 0.28s ease-out;
  opacity: 0;
  transform: scale(0.96);
}

.facturation-devis-unread-dot {
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #007aff;
}

.facturation-devis-row__sep {
  position: absolute;
  right: 20px;
  bottom: 0;
  left: 72px;
  height: 0.5px;
  background: #e5e5ea;
}

.facturation-devis-row__sep--unread {
  left: 90px;
}

.facturation-devis-row:active,
.facturation-facture-row:active,
.facturation-relance-row:active {
  transform: scale(0.98);
}

.facturation-page__dot--inactive {
  background: #8e8e93;
}

.top-bar__icon--history {
  width: 18px;
  height: 18px;
}

body[data-akno-facturation-nouveau-doc] > .modal-sheet-portal {
  z-index: 27000 !important;
}

.facturation-factures-composite > .doc-list-root {
  padding-bottom: 0;
}

.facturation-factures-composite__tail {
  margin: 0;
  padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 120px);
  background: #fff;
}

.facturation-section-see-all {
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  color: #007aff;
  font-size: 17px;
  font-weight: 400;
  line-height: 1.2;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.facturation-section-see-all:active {
  opacity: 0.5;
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
            aria-label="Historique"
            onClick={(e) => {
              e.stopPropagation();
              facturationHistoryOpenHandler?.();
            }}
          >
            <History
              className="top-bar__icon top-bar__icon--history"
              aria-hidden
              strokeWidth={2.2}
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

function devisRecencyRank(devis: Devis): number {
  const match = devis.number.match(/(\d+)\s*$/);
  return match ? Number.parseInt(match[1]!, 10) : 0;
}

function sortDevisNewestFirst(items: readonly Devis[]): Devis[] {
  return [...items].sort(
    (a, b) => devisRecencyRank(b) - devisRecencyRank(a),
  );
}

type DevisHomeListItem = DocListItem & { showUnreadDot: boolean };

function devisToListItem(
  devis: Devis,
  exitingDevisId: string | null,
): DevisHomeListItem {
  const statusLabel = DEVIS_STATUS_LABEL[devis.status];
  const amount = formatDevisAmountTtc(devis.amountTtc);
  return {
    id: devis.id,
    rowClassName:
      exitingDevisId === devis.id
        ? "facturation-devis-row facturation-devis-row--exit"
        : "facturation-devis-row",
    avatarBackground: DEVIS_STATUS_COLOR[devis.status],
    initials: devis.initials,
    name: devis.clientName,
    amount,
    subtitle: devis.subject,
    rightText: devis.dateShort,
    ariaLabel: `${devis.clientName}, ${amount}, ${statusLabel}`,
    showUnreadDot: isDevisUnread(devis.id),
  };
}

const DEVIS_LIST_TOP_PAD = 24;

const DevisHomeListRow = memo(function DevisHomeListRow({
  item,
  entering,
  onOpen,
  onEnteringDone,
  reduceMotion,
}: {
  item: DevisHomeListItem;
  entering: boolean;
  onOpen: (id: string) => void;
  onEnteringDone: () => void;
  reduceMotion: boolean;
}) {
  const insert = motionListRowInsert(reduceMotion, entering);

  return (
    <motion.li
      layout={!reduceMotion}
      initial={insert.initial}
      animate={insert.animate}
      transition={insert.transition}
      onAnimationComplete={() => {
        if (entering) onEnteringDone();
      }}
      style={{
        margin: 0,
        padding: 0,
        listStyle: "none",
        overflow: entering && !reduceMotion ? "hidden" : undefined,
      }}
    >
      <button
        type="button"
        className={item.rowClassName}
        style={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          gap: 12,
          boxSizing: "border-box",
          width: "100%",
          height: 68,
          margin: 0,
          padding: "12px 20px",
          border: "none",
          background: "#fff",
          textAlign: "left",
          font: "inherit",
          color: "inherit",
          cursor: "pointer",
          WebkitTapHighlightColor: "transparent",
        }}
        aria-label={item.ariaLabel}
        onClick={() => onOpen(item.id)}
      >
        <motion.span
          className="facturation-devis-unread-dot"
          aria-label="Nouveau"
          initial={false}
          animate={{
            opacity: item.showUnreadDot ? 1 : 0,
            width: item.showUnreadDot ? 10 : 0,
          }}
          transition={reduceMotion ? MOTION_FADE : { duration: 0.22 }}
          style={{ flexShrink: 0, overflow: "hidden", display: "block" }}
        />
        <span
          style={{
            display: "flex",
            flexShrink: 0,
            alignItems: "center",
            justifyContent: "center",
            width: 40,
            height: 40,
            borderRadius: "50%",
            color: "#fff",
            fontSize: 15,
            fontWeight: 600,
            background: item.avatarBackground,
          }}
          aria-hidden
        >
          {item.initials}
        </span>
        <span
          style={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            gap: 2,
          }}
        >
          <span
            style={{
              display: "flex",
              alignItems: "baseline",
              justifyContent: "space-between",
              gap: 12,
              minWidth: 0,
            }}
          >
            <span
              style={{
                margin: 0,
                overflow: "hidden",
                color: "#000",
                fontSize: 17,
                fontWeight: 600,
                lineHeight: 1.2,
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {item.name}
            </span>
            <span
              style={{
                flexShrink: 0,
                color: "#000",
                fontSize: 17,
                fontWeight: 600,
                fontVariantNumeric: "tabular-nums",
                lineHeight: 1.2,
              }}
            >
              {item.amount}
            </span>
          </span>
          <span
            style={{
              display: "flex",
              alignItems: "baseline",
              justifyContent: "space-between",
              gap: 12,
              minWidth: 0,
            }}
          >
            <span
              style={{
                margin: 0,
                flex: 1,
                minWidth: 0,
                overflow: "hidden",
                color: "#8e8e93",
                fontSize: 15,
                fontWeight: 400,
                lineHeight: 1.2,
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {item.subtitle}
            </span>
            <span
              style={{
                flexShrink: 0,
                color: item.rightAccentColor ?? "#8e8e93",
                fontSize: 15,
                fontWeight: 400,
                lineHeight: 1.2,
              }}
            >
              {item.rightText}
            </span>
          </span>
        </span>
        <span
          className={
            item.showUnreadDot
              ? "facturation-devis-row__sep facturation-devis-row__sep--unread"
              : "facturation-devis-row__sep"
          }
          aria-hidden
        />
      </button>
    </motion.li>
  );
});

const DevisHomeDocList = memo(function DevisHomeDocList({
  sections,
  enteringDevisId,
  onOpenItem,
  onEnteringAnimationDone,
}: {
  sections: DocListSection[];
  enteringDevisId: string | null;
  onOpenItem: (id: string) => void;
  onEnteringAnimationDone: () => void;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const rootRef = useRef<HTMLDivElement>(null);
  const visible = sections.filter((s) => s.items.length > 0);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const scrollHost = root.closest<HTMLElement>(".sheet-content");
    if (!scrollHost) return;
    scrollHost.classList.add("doc-list-scroll-host");
    return () => {
      scrollHost.classList.remove("doc-list-scroll-host");
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className="doc-list-root facturation-doc-list"
      style={{
        margin: 0,
        paddingTop: DEVIS_LIST_TOP_PAD,
        paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 120px)",
        background: "#fff",
        overflow: "visible",
        overscrollBehavior: "contain",
      }}
    >
      <LayoutGroup>
        {visible.map((section, index) => (
          <section key={section.title}>
            <h3
              style={{
                margin: 0,
                marginTop: index === 0 ? 0 : 36,
                padding: "0 20px 10px",
                color: section.titleColor ?? "#000",
                fontSize: 20,
                fontWeight: 700,
                lineHeight: 1.2,
                letterSpacing: -0.02,
              }}
            >
              {section.title}
            </h3>
            <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
              {(section.items as DevisHomeListItem[]).map((item) => (
                <DevisHomeListRow
                  key={item.id}
                  item={item}
                  entering={item.id === enteringDevisId}
                  onOpen={onOpenItem}
                  onEnteringDone={onEnteringAnimationDone}
                  reduceMotion={reduceMotion}
                />
              ))}
            </ul>
          </section>
        ))}
      </LayoutGroup>
    </div>
  );
});

const FacturationDevisList = memo(function FacturationDevisList({
  listTick,
  exitingDevisId,
  enteringDevisId,
  onEnteringAnimationDone,
  onOpenDevis,
}: {
  listTick: number;
  exitingDevisId: string | null;
  enteringDevisId: string | null;
  onEnteringAnimationDone: () => void;
  onOpenDevis: (id: string) => void;
}) {
  const sections = useMemo((): DocListSection[] => {
    void listTick;
    void exitingDevisId;
    const all = getAllDevis();
    const aValider = sortDevisNewestFirst(
      all.filter((d) => d.status === "en_attente" || d.status === "brouillon"),
    );
    const autres = sortDevisNewestFirst(
      all.filter(
        (d) => d.status !== "en_attente" && d.status !== "brouillon",
      ),
    );
    const out: DocListSection[] = [];
    if (aValider.length > 0) {
      out.push({
        title: `À valider (${aValider.length})`,
        items: aValider.map((d) => devisToListItem(d, exitingDevisId)),
      });
    }
    if (autres.length > 0) {
      out.push({
        title: "Récents",
        items: autres.map((d) => devisToListItem(d, exitingDevisId)),
      });
    }
    return out;
  }, [listTick, exitingDevisId]);

  const handleOpen = useCallback(
    (id: string) => {
      onOpenDevis(id);
    },
    [onOpenDevis],
  );

  return (
    <DevisHomeDocList
      sections={sections}
      enteringDevisId={enteringDevisId}
      onOpenItem={handleOpen}
      onEnteringAnimationDone={onEnteringAnimationDone}
    />
  );
});

const FACTURE_SECTION_COLOR: Record<FactureStatus, string> = {
  en_retard: "#FF3B30",
  a_encaisser: "#FF9500",
  payee: "#34C759",
};

const OVERDUE_RED = "#FF3B30";

const MONTH_INDEX: Record<string, number> = {
  janv: 0,
  jan: 0,
  "févr": 1,
  fev: 1,
  fév: 1,
  mars: 2,
  mar: 2,
  avr: 3,
  mai: 4,
  juin: 5,
  juil: 6,
  août: 7,
  aout: 7,
  sept: 8,
  oct: 9,
  nov: 10,
  déc: 11,
  dec: 11,
};

function parseFrenchShortDate(line: string): Date | null {
  const m = line
    .trim()
    .replace(/\.$/, "")
    .match(/^(\d{1,2})\s+([a-zàâéèêëîïôùûüç]+)$/i);
  if (!m) return null;
  const day = Number.parseInt(m[1]!, 10);
  const monthKey = m[2]!.toLowerCase().replace(/\./g, "");
  const month = MONTH_INDEX[monthKey];
  if (month === undefined) return null;
  const year = new Date().getFullYear();
  return new Date(year, month, day);
}

function overdueDaysFromDueLine(dueLine: string): number {
  const due = parseFrenchShortDate(dueLine);
  if (!due) return 0;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  due.setHours(0, 0, 0, 0);
  const diffMs = today.getTime() - due.getTime();
  return Math.max(0, Math.round(diffMs / 86_400_000));
}

function factureRecencyRank(facture: Facture): number {
  const match = facture.number.match(/(\d+)\s*$/);
  return match ? Number.parseInt(match[1]!, 10) : 0;
}

function sortFacturesNewestFirst(items: readonly Facture[]): Facture[] {
  return [...items].sort(
    (a, b) => factureRecencyRank(b) - factureRecencyRank(a),
  );
}

function rightTextForFacture(facture: Facture): {
  text: string;
  accentColor?: string;
} {
  if (facture.status === "payee") {
    return {
      text: facture.dateLine.replace(/^payée le\s+/i, "").trim(),
    };
  }
  if (facture.status === "en_retard") {
    const days = overdueDaysFromDueLine(facture.dateLine);
    return { text: `+${days} j`, accentColor: OVERDUE_RED };
  }
  return { text: facture.dateLine };
}

function factureToListItem(facture: Facture): DocListItem {
  const amount = formatFactureAmountTtc(facture.amountTtc);
  const subtitle = `${facture.typeLabel} · ${facture.devisNumber}`;
  const right = rightTextForFacture(facture);
  return {
    id: facture.id,
    rowClassName: "facturation-facture-row",
    avatarBackground: FACTURE_STATUS_COLOR[facture.status],
    initials: facture.initials,
    name: facture.clientName,
    amount,
    subtitle,
    rightText: right.text,
    rightAccentColor: right.accentColor,
    ariaLabel: `${facture.clientName}, ${amount}, ${subtitle}`,
  };
}

function factureToRecentHomeItem(facture: Facture): DevisHomeListItem {
  const isAvoir = facture.factureType === "avoir";
  const emission = factureEmissionShortLabel(facture.id);
  const subtitle = `${facture.number} · ${emission}`;
  const statusLabel = isAvoir
    ? FACTURE_AVOIR_STATUS_LABEL
    : FACTURE_STATUS_LABEL[facture.status];
  const statusColor = isAvoir
    ? FACTURE_AVOIR_STATUS_COLOR
    : FACTURE_STATUS_COLOR[facture.status];
  const amount = formatFactureAmountTtc(facture.amountTtc);
  return {
    id: facture.id,
    rowClassName: "facturation-devis-row",
    avatarBackground: statusColor,
    initials: facture.initials,
    name: facture.clientName,
    amount,
    subtitle,
    rightText: statusLabel,
    rightAccentColor: statusColor,
    ariaLabel: `${facture.clientName}, ${amount}, ${subtitle}, ${statusLabel}`,
    showUnreadDot: isFactureUnread(facture.id),
  };
}

const FactureRecentesSection = memo(function FactureRecentesSection({
  items,
  enteringFactureId,
  statusSectionCount,
  onOpenFacture,
  onSeeAll,
  onEnteringAnimationDone,
}: {
  items: readonly Facture[];
  enteringFactureId: string | null;
  statusSectionCount: number;
  onOpenFacture: (id: string) => void;
  onSeeAll: () => void;
  onEnteringAnimationDone: () => void;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const homeItems = items.map(factureToRecentHomeItem);

  return (
    <div className="facturation-factures-composite__tail">
      <LayoutGroup>
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            justifyContent: "space-between",
            gap: 12,
            marginTop: statusSectionCount > 0 ? 36 : 0,
            padding: "0 20px 10px",
          }}
        >
          <h3
            style={{
              margin: 0,
              color: "#000",
              fontSize: 20,
              fontWeight: 700,
              lineHeight: 1.2,
              letterSpacing: -0.02,
            }}
          >
            Récentes
          </h3>
          <button
            type="button"
            className="facturation-section-see-all"
            onClick={onSeeAll}
          >
            Tout voir
          </button>
        </div>
        <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
          {homeItems.map((item) => (
            <DevisHomeListRow
              key={item.id}
              item={item}
              entering={item.id === enteringFactureId}
              onOpen={onOpenFacture}
              onEnteringDone={onEnteringAnimationDone}
              reduceMotion={reduceMotion}
            />
          ))}
        </ul>
      </LayoutGroup>
    </div>
  );
});

const FacturationFacturesList = memo(function FacturationFacturesList({
  listTick,
  enteringFactureId,
  onEnteringAnimationDone,
  onOpenFacture,
  onSeeAllHistorique,
}: {
  listTick: number;
  enteringFactureId: string | null;
  onEnteringAnimationDone: () => void;
  onOpenFacture: (id: string) => void;
  onSeeAllHistorique: () => void;
}) {
  const sections = useMemo((): DocListSection[] => {
    void listTick;
    const all = getAllFactures();
    const enRetard = sortFacturesNewestFirst(
      all.filter((f) => f.status === "en_retard"),
    );
    const aEncaisser = sortFacturesNewestFirst(
      all.filter((f) => f.status === "a_encaisser"),
    );
    const payees = sortFacturesNewestFirst(
      all.filter((f) => f.status === "payee"),
    );
    const out: DocListSection[] = [];
    if (enRetard.length > 0) {
      out.push({
        title: `En retard (${enRetard.length})`,
        titleColor: FACTURE_SECTION_COLOR.en_retard,
        items: enRetard.map(factureToListItem),
      });
    }
    if (aEncaisser.length > 0) {
      out.push({
        title: "À encaisser",
        titleColor: FACTURE_SECTION_COLOR.a_encaisser,
        items: aEncaisser.map(factureToListItem),
      });
    }
    if (payees.length > 0) {
      out.push({
        title: "Payées",
        titleColor: FACTURE_SECTION_COLOR.payee,
        items: payees.map(factureToListItem),
      });
    }
    return out;
  }, [listTick]);

  const recent = useMemo(() => {
    void listTick;
    return getRecentFacturesAndAvoirs(5);
  }, [listTick]);

  const handleOpen = useCallback(
    (id: string) => {
      onOpenFacture(id);
    },
    [onOpenFacture],
  );

  const visibleStatus = sections.filter((s) => s.items.length > 0);
  const showRecent = recent.length > 0;

  if (!showRecent) {
    return <DocList sections={sections} onOpenItem={handleOpen} />;
  }

  return (
    <div className="facturation-factures-composite">
      <DocList sections={sections} onOpenItem={handleOpen} />
      <FactureRecentesSection
        items={recent}
        enteringFactureId={enteringFactureId}
        statusSectionCount={visibleStatus.length}
        onOpenFacture={handleOpen}
        onSeeAll={onSeeAllHistorique}
        onEnteringAnimationDone={onEnteringAnimationDone}
      />
    </div>
  );
});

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
  const [historiqueOpen, setHistoriqueOpen] = useState(false);
  const [nouveauDocOpen, setNouveauDocOpen] = useState(false);
  const [nouveauDocType, setNouveauDocType] = useState<"devis" | "facture">(
    "devis",
  );
  const [docLaunch, setDocLaunch] = useState<NouveauDocLaunch | null>(null);
  const [listTick, setListTick] = useState(0);
  const [devisFicheTick, setDevisFicheTick] = useState(0);
  const [exitingDevisId, setExitingDevisId] = useState<string | null>(null);
  const [enteringDevisId, setEnteringDevisId] = useState<string | null>(null);
  const [enteringFactureId, setEnteringFactureId] = useState<string | null>(
    null,
  );
  const pendingDevisCreateIdRef = useRef<string | null>(null);
  const pendingFactureCreateIdRef = useRef<string | null>(null);
  const [historiqueSegment, setHistoriqueSegment] = useState<
    "devis" | "factures"
  >("devis");
  const devisFicheScopeRef = useRef<DocFicheScope>("main");
  const factureFicheScopeRef = useRef<DocFicheScope>("main");
  const clearDevisFicheIdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const clearFactureFicheIdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const [successHud, setSuccessHud] = useState<{
    title: string;
    subtitle: string;
  } | null>(null);
  const facturationSettings = useFacturationSettings();

  const refreshLists = () => setListTick((t) => t + 1);

  const revealHud = useCallback(
    (title: string, subtitle: string, delayMs = DOC_SHEET_DISMISS_MS) => {
      window.setTimeout(() => {
        setSuccessHud({ title, subtitle });
      }, delayMs);
    },
    [],
  );

  const openNouveauDoc = (launch: NouveauDocLaunch) => {
    setDocLaunch(launch);
    setNouveauDocType(launch.type);
    setNouveauDocOpen(true);
  };
  const { value, caption } = DEMO_METRICS[segment];

  useEffect(
    () => registerFacturationPlusOpenHandler(() => setPlusOpen(true)),
    [],
  );

  useEffect(
    () =>
      registerFacturationHistoryOpenHandler(() => {
        setHistoriqueSegment("devis");
        setHistoriqueOpen(true);
      }),
    [],
  );

  useEffect(() => {
    if (nouveauDocOpen) {
      document.body.setAttribute("data-akno-facturation-nouveau-doc", "");
    } else {
      document.body.removeAttribute("data-akno-facturation-nouveau-doc");
    }
    return () => document.body.removeAttribute("data-akno-facturation-nouveau-doc");
  }, [nouveauDocOpen]);

  useEffect(() => {
    openFacturationReglagesHandler = () => setReglagesOpen(true);
    return () => {
      openFacturationReglagesHandler = null;
    };
  }, []);
  /** Pas de titre feuille : alignement du 1er titre de section identique sur les 3 onglets. */
  const sheetTitle = "";

  const cancelClearDevisFicheId = useCallback(() => {
    if (clearDevisFicheIdTimerRef.current != null) {
      window.clearTimeout(clearDevisFicheIdTimerRef.current);
      clearDevisFicheIdTimerRef.current = null;
    }
  }, []);

  const cancelClearFactureFicheId = useCallback(() => {
    if (clearFactureFicheIdTimerRef.current != null) {
      window.clearTimeout(clearFactureFicheIdTimerRef.current);
      clearFactureFicheIdTimerRef.current = null;
    }
  }, []);

  const scheduleClearDevisFicheId = useCallback(() => {
    cancelClearDevisFicheId();
    clearDevisFicheIdTimerRef.current = window.setTimeout(() => {
      clearDevisFicheIdTimerRef.current = null;
      setDevisFicheId(null);
    }, PUSH_PAGE_DISMISS_MS);
  }, [cancelClearDevisFicheId]);

  const scheduleClearFactureFicheId = useCallback(() => {
    cancelClearFactureFicheId();
    clearFactureFicheIdTimerRef.current = window.setTimeout(() => {
      clearFactureFicheIdTimerRef.current = null;
      setFactureFicheId(null);
    }, PUSH_PAGE_DISMISS_MS);
  }, [cancelClearFactureFicheId]);

  const openDevisFiche = useCallback(
    (id: string, scope: DocFicheScope = "main") => {
      cancelClearDevisFicheId();
      devisFicheScopeRef.current = scope;
      setDevisFicheId(id);
      setDevisFicheOpen(true);
    },
    [cancelClearDevisFicheId],
  );

  /** `PushPage` appelle `onClose` une fois l’animation terminée. */
  const closeDevisFiche = useCallback(() => {
    setDevisFicheOpen(false);
    devisFicheScopeRef.current = "main";
    scheduleClearDevisFicheId();
  }, [scheduleClearDevisFicheId]);

  const openFactureFiche = useCallback(
    (id: string, scope: DocFicheScope = "main") => {
      cancelClearFactureFicheId();
      factureFicheScopeRef.current = scope;
      setFactureFicheId(id);
      setFactureFicheOpen(true);
    },
    [cancelClearFactureFicheId],
  );

  const closeFactureFiche = useCallback(() => {
    setFactureFicheOpen(false);
    factureFicheScopeRef.current = "main";
    scheduleClearFactureFicheId();
  }, [scheduleClearFactureFicheId]);

  const resetHistoriqueScopedDocFiches = useCallback(() => {
    if (devisFicheScopeRef.current === "historique") {
      cancelClearDevisFicheId();
      setDevisFicheOpen(false);
      setDevisFicheId(null);
      devisFicheScopeRef.current = "main";
    }
    if (factureFicheScopeRef.current === "historique") {
      cancelClearFactureFicheId();
      setFactureFicheOpen(false);
      setFactureFicheId(null);
      factureFicheScopeRef.current = "main";
    }
  }, [cancelClearDevisFicheId, cancelClearFactureFicheId]);

  const closeHistorique = useCallback(() => {
    setHistoriqueOpen(false);
    setHistoriqueSegment("devis");
    resetHistoriqueScopedDocFiches();
  }, [resetHistoriqueScopedDocFiches]);

  const openRelanceFiche = useCallback((id: string) => {
    setRelanceFicheId(id);
    setRelanceFicheOpen(true);
  }, []);

  const closeRelanceFiche = useCallback(() => {
    setRelanceFicheOpen(false);
    setRelanceFicheId(null);
  }, []);

  const closeNouveauDoc = useCallback(() => {
    setNouveauDocOpen(false);
    setDocLaunch(null);
  }, []);

  const handleNouveauDocSheetClosed = useCallback(() => {
    const pendingId = pendingDevisCreateIdRef.current;
    if (pendingId) {
      pendingDevisCreateIdRef.current = null;
      setEnteringDevisId(pendingId);
      setSegment(0);
      window.requestAnimationFrame(() => refreshLists());
    }
    const pendingFactureId = pendingFactureCreateIdRef.current;
    if (pendingFactureId) {
      pendingFactureCreateIdRef.current = null;
      setEnteringFactureId(pendingFactureId);
      setSegment(1);
      window.requestAnimationFrame(() => refreshLists());
    }
    closeNouveauDoc();
  }, [closeNouveauDoc]);

  const handleDevisCreateWillClose = useCallback((devisId: string) => {
    pendingDevisCreateIdRef.current = devisId;
  }, []);

  const closeReglages = useCallback(() => setReglagesOpen(false), []);

  const handleFacturerSolde = useCallback(
    (devisId: string) => {
      const factureId = createFactureFromDevis(devisId, "solde");
      if (!factureId) return;
      const number = getFactureDetail(factureId)?.number ?? "";
      window.requestAnimationFrame(() => refreshLists());
      setDevisFicheOpen(false);
      setDevisFicheId(null);
      setFactureFicheId(factureId);
      setFactureFicheOpen(true);
      setSegment(1);
      revealHud("Facture créée", number, 0);
    },
    [revealHud],
  );

  const handleFacturerAcompte = useCallback(
    (devisId: string, percent: number) => {
      const factureId = createFactureFromDevis(devisId, "acompte", percent);
      if (!factureId) return;
      const number = getFactureDetail(factureId)?.number ?? "";
      window.requestAnimationFrame(() => refreshLists());
      setFactureFicheId(factureId);
      setFactureFicheOpen(true);
      setSegment(1);
      revealHud("Facture créée", number, 0);
    },
    [revealHud],
  );

  const startNewDevis = () => {
    setSegment(0);
    setPlusOpen(false);
    openNouveauDoc({ type: "devis", mode: "create" });
  };

  const startNewFacture = () => {
    setSegment(1);
    setPlusOpen(false);
    openNouveauDoc({ type: "facture", mode: "create" });
  };

  const startNewRelance = () => {
    setSegment(2);
    setPlusOpen(false);
    if (getRelanceDetail(NEW_ENTITY_ID)) openRelanceFiche(NEW_ENTITY_ID);
  };

  const finishDocumentCreation = useCallback(
    (docType: "devis" | "facture", docId: string) => {
      const launch = docLaunch;
      const detail =
        docType === "devis" ? getDevisDetail(docId) : getFactureDetail(docId);
      const number = detail?.number ?? "";

      if (
        docType === "devis" &&
        devisFicheOpen &&
        launch?.mode === "edit"
      ) {
        setDevisFicheId(docId);
        setDevisFicheTick((t) => t + 1);
        setNouveauDocOpen(false);
        setDocLaunch(null);
        return;
      }

      if (docType === "devis" && launch?.mode !== "edit") {
        return;
      }

      if (docType === "facture" && launch?.mode !== "edit") {
        pendingFactureCreateIdRef.current = docId;
        setNouveauDocOpen(false);
        setDocLaunch(null);
        setSegment((prev) => (prev === 1 ? prev : 1));
        revealHud("Facture créée", number);
        window.requestAnimationFrame(() => refreshLists());
        return;
      }

      if (docType === "devis") {
        setDevisFicheId(docId);
        setDevisFicheOpen(true);
      } else if (docType === "facture") {
        setFactureFicheId(docId);
        setFactureFicheOpen(true);
      }

      setNouveauDocOpen(false);
      setDocLaunch(null);

      if (launch?.mode !== "edit") {
        setSegment((prev) => {
          const target = docType === "facture" ? 1 : 0;
          return prev === target ? prev : target;
        });
        revealHud(
          docType === "devis" ? "Devis créé" : "Facture créée",
          number,
        );
      }

      window.requestAnimationFrame(() => refreshLists());
    },
    [devisFicheOpen, docLaunch, revealHud],
  );

  const handleSuccessHudHidden = useCallback(() => {
    setSuccessHud(null);
  }, []);

  const handleDevisEnteringAnimationDone = useCallback(() => {
    setEnteringDevisId(null);
  }, []);

  const handleFactureEnteringAnimationDone = useCallback(() => {
    setEnteringFactureId(null);
  }, []);

  const openHistoriqueFactures = useCallback(() => {
    setHistoriqueSegment("factures");
    setHistoriqueOpen(true);
  }, []);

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
              <FacturationDevisList
                listTick={listTick}
                exitingDevisId={exitingDevisId}
                enteringDevisId={enteringDevisId}
                onEnteringAnimationDone={handleDevisEnteringAnimationDone}
                onOpenDevis={openDevisFiche}
              />
            ) : segment === 1 ? (
              <FacturationFacturesList
                listTick={listTick}
                enteringFactureId={enteringFactureId}
                onEnteringAnimationDone={handleFactureEnteringAnimationDone}
                onOpenFacture={openFactureFiche}
                onSeeAllHistorique={openHistoriqueFactures}
              />
            ) : (
              <RelancesList onOpenRelance={openRelanceFiche} />
            )}
          </div>
        </AppleSheet>
      </div>
      {createPortal(
        <PushPage
          open={historiqueOpen}
          onClose={closeHistorique}
          title=""
          transparentHeader
        >
          <HistoriqueDocs
            listTick={listTick}
            initialSegment={historiqueSegment}
            onUnmount={resetHistoriqueScopedDocFiches}
            onOpenDevis={(id) => {
              openDevisFiche(id, "historique");
            }}
            onOpenFacture={(id) => {
              openFactureFiche(id, "historique");
            }}
          />
        </PushPage>,
        document.body,
      )}
      {createPortal(
        <PushPage
          open={devisFicheOpen}
          onClose={closeDevisFiche}
          title=""
          transparentHeader
        >
          {devisFicheId ? (
            <DevisFiche
              key={devisFicheId}
              devisId={devisFicheId}
              detailRevision={devisFicheTick}
              onEditDevis={() =>
                openNouveauDoc({
                  type: "devis",
                  mode: "edit",
                  sourceId: devisFicheId,
                })
              }
              onDuplicateDevis={() => {
                const newId = duplicateDevisDirect(devisFicheId);
                if (!newId) return;
                const number = getDevisDetail(newId)?.number ?? "";
                refreshLists();
                setDevisFicheId(newId);
                setDevisFicheTick((t) => t + 1);
                revealHud("Devis dupliqué", number, 0);
              }}
              onFacturerSolde={handleFacturerSolde}
              onFacturerAcompte={handleFacturerAcompte}
              onDevisSigned={() => {
                const number = getDevisDetail(devisFicheId)?.number ?? "";
                window.requestAnimationFrame(() => refreshLists());
                revealHud("Devis signé", number, DOC_SHEET_DISMISS_MS);
              }}
              onOpenFacture={(factureId) => {
                openFactureFiche(factureId, devisFicheScopeRef.current);
                setSegment(1);
              }}
              onDevisDeleted={() => {
                const id = devisFicheId;
                if (!id) return;
                closeDevisFiche();
                setExitingDevisId(id);
                refreshLists();
                window.setTimeout(() => {
                  deleteDevis(id);
                  setExitingDevisId(null);
                  refreshLists();
                }, 280);
              }}
              onDocumentsChanged={refreshLists}
            />
          ) : null}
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
            <FactureFiche
              factureId={factureFicheId}
              onOpenNouveauDoc={openNouveauDoc}
              onOpenDevis={(devisId) => openDevisFiche(devisId)}
              onFactureDeleted={() => {
                refreshLists();
                closeFactureFiche();
              }}
              onDocumentsChanged={refreshLists}
            />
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
          onClose={closeReglages}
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
      {createPortal(
        <ModalSheet
          open={nouveauDocOpen}
          onClose={handleNouveauDocSheetClosed}
          title=""
          headerBackground="#F2F2F7"
        >
          {nouveauDocOpen ? (
            <NouveauDoc
              key={JSON.stringify(
                docLaunch ?? { type: nouveauDocType, mode: "create" },
              )}
              type={docLaunch?.type ?? nouveauDocType}
              mode={docLaunch?.mode ?? "create"}
              sourceId={docLaunch?.sourceId}
              onClose={handleNouveauDocSheetClosed}
              onDevisCreateWillClose={handleDevisCreateWillClose}
              onCreated={(id) => {
                const docType = docLaunch?.type ?? nouveauDocType;
                finishDocumentCreation(docType, id);
              }}
              onSaved={(id) => {
                refreshLists();
                if (devisFicheOpen && devisFicheId === id) {
                  setDevisFicheTick((t) => t + 1);
                }
                setNouveauDocOpen(false);
                setDocLaunch(null);
              }}
            />
          ) : null}
        </ModalSheet>,
        document.body,
      )}
      <SuccessHud
        open={successHud != null}
        title={successHud?.title ?? ""}
        subtitle={successHud?.subtitle}
        onHidden={handleSuccessHudHidden}
      />
      <MorphMenu
        open={plusOpen}
        onClose={() => setPlusOpen(false)}
        getAnchor={() => facturationPlusButtonEl}
        menuItems={[
          {
            label: "Nouveau devis",
            icon: <File size={20} strokeWidth={2} />,
            onSelect: startNewDevis,
          },
          {
            label: "Nouvelle facture",
            icon: <FileText size={20} strokeWidth={2} />,
            onSelect: startNewFacture,
          },
          {
            label: "Nouvelle relance",
            icon: <Bell size={20} strokeWidth={2} />,
            onSelect: startNewRelance,
          },
        ]}
      />
    </>
  );
}

export default FacturationPage;