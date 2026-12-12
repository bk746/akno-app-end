import {
  Component,
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ErrorInfo,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import {
  animate,
  LayoutGroup,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type MotionStyle,
} from "motion/react";
import {
  MOTION_FADE,
  MOTION_NAV_GESTURE_SLOP,
  MOTION_NAV_HORIZONTAL_BIAS,
  MOTION_NAV_VELOCITY_WINDOW_MS,
  motionListRowInsert,
  motionNavDismissProgress,
  motionTransitionStandard,
  shouldCompleteNavPop,
} from "../lib/motion";
import ChevronLeftIcon from "../components/PushPage/chevron.left.svg?react";
import {
  Bell,
  BellRing,
  Copy,
  File,
  FileText,
  History,
  Pause,
  Pencil,
  Send,
  Trash2,
} from "lucide-react";
import {
  IosDeleteConfirm,
  LongPressMenuArea,
  type IosContextMenuItem,
  type LongPressMenuConfig,
} from "../components/ui/IosContextMenu";
import { showToast } from "../components/AppToast";
import { postManualRelance, postPauseRelance } from "../lib/relancesApi";
import { MorphMenu } from "../components/MorphMenu/MorphMenu";
import { AppleSheet } from "../components/AppleSheet/AppleSheet";
import { AnimatedNumber } from "../components/Facturation/AnimatedNumber";
import { SegmentedSwipe } from "../components/Facturation/SegmentedSwipe";
import { FacturationSheetEmpty } from "../components/Facturation/FacturationSheetEmpty";
import { DevisFiche } from "../components/Facturation/DevisFiche";
import { FactureFiche } from "../components/Facturation/FactureFiche";
import {
  DocList,
  type DocListItem,
  type DocListSection,
} from "../components/Facturation/DocList";
import {
  SheetTitleProvider,
  useHoistedSheetTitle,
} from "../components/Facturation/sheetTitle";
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
  countDevisEnAttente,
  formatDevisAmountTtc,
  getAllDevis,
  getDevisDetail,
  isDevisRemoteLoaded,
  isDevisUnread,
  subscribeDevisStore,
  type Devis,
} from "../store/devis";
import { peekSessionUserId } from "../lib/sessionUser";
import {
  createFactureFromDevis,
  deleteFacture,
  factureDeletionBlockedReason,
  FACTURE_AVOIR_STATUS_COLOR,
  FACTURE_AVOIR_STATUS_LABEL,
  FACTURE_STATUS_COLOR,
  FACTURE_STATUS_LABEL,
  ensureFacturesLoaded,
  isFacturesRemoteLoaded,
  factureEmissionShortLabel,
  formatFactureAmountTtc,
  formatFactureDisplayNumber,
  getAllFactures,
  getFactureDetail,
  getRecentFacturesAndAvoirs,
  subscribeUserFactures,
  sumFacturesEmisesNonPayeesTtc,
  type Facture,
  type FactureStatus,
} from "../store/factures";
import { SuccessHud } from "../components/SuccessHud";
import {
  ensureNewRelanceDraft,
  fetchRelancesForArtisan,
  peekRelancesCache,
  getRelanceDetail,
} from "../store/relances";
import {
  cloneFacturationSettings,
  loadRelancesSettingsFromArtisans,
  type FacturationSettings,
} from "../store/facturationSettings";
import EllipsisIcon from "../assets/icons/ellipsis.svg?react";
import PlusIcon from "../assets/icons/plus.svg?react";
import "../components/BotHeader/BotHeader.css";
import "./FacturationBot.css";
import { SetupGate } from "../components/setup/SetupGate";
import "./FacturationPage.css";
import "../components/PushPage/PushPage.css";

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
type EyeG = { l: number; r: number; y: number; rx: number; ry: number };
const EYES: EyeG = { l: 109, r: 165, y: 117, rx: 14.5, ry: 31 };
const P = ["#E8F8EE", "#FFFFFF", "#B8F0C8", "#34C759", "#D4F5DC"];

const FACTURATION_METRIC_CAPTIONS = [
  "devis en attente de signature",
  "à encaisser",
  "relances actives",
] as const;

/** Échantillons pour la largeur fixe du montant animé (évite le décalage horizontal). */
const METRIC_VALUE_WIDTH_SAMPLES = [
  "0",
  "5",
  "12",
  "4",
  "0 €",
  "3 240 €",
  "15 000 €",
] as const;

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

export type FacturationNavFiche = {
  doc: "devis" | "facture";
  id: string;
};

export type FacturationNavFrame =
  | { kind: "historique"; segment: "devis" | "factures" }
  | { kind: "fiche"; fiche: FacturationNavFiche };

function historiqueFrameInStack(
  stack: readonly FacturationNavFrame[],
): Extract<FacturationNavFrame, { kind: "historique" }> | null {
  const f = stack.find((x) => x.kind === "historique");
  return f?.kind === "historique" ? f : null;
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

.facturation-factures-composite .doc-list-root {
  flex: none;
  flex-grow: 0;
  height: auto;
  min-height: 0;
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

.facturation-nav-portal {
  position: fixed;
  inset: 0;
  z-index: 25000;
  pointer-events: none;
}

.facturation-nav-portal--active {
  pointer-events: auto;
}

.facturation-nav-layer {
  position: fixed;
  inset: 0;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  background: #f2f2f7;
  overflow: hidden;
  will-change: transform, opacity;
}

.facturation-nav-layer--under {
  z-index: 1;
  pointer-events: none;
}

.facturation-nav-layer--top {
  z-index: 2;
  touch-action: pan-y;
}

.facturation-nav-layer .push-page-nav {
  flex: none;
  height: calc(env(safe-area-inset-top, 0px) + 6px + 44px);
  pointer-events: none;
}

.facturation-nav-layer .push-page-content {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.facturation-nav-layer--transparent {
  background: #f2f2f7;
}

.facturation-nav-layer--transparent .push-page-nav {
  position: absolute;
  inset: 0;
  z-index: 100;
  height: auto;
  pointer-events: none;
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
            data-tour="devis-create"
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
      className="bot-header facturation-page__bot-header"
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
        valueStrings={METRIC_VALUE_WIDTH_SAMPLES}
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

/** Le 1er titre est dans l'en-tête de la feuille (comme « Récents » sur Réception) : la liste démarre sous l'en-tête. */
const DEVIS_LIST_TOP_PAD = 0;
const FACTURATION_LIST_SECTION_GAP = 28;
/** Titre de section : même style que `.recall-section-title` de Réception (22 pt gras, noir). */
const FACTURATION_SECTION_TITLE: CSSProperties = {
  margin: 0,
  padding: "0 20px 8px",
  color: "#000",
  fontSize: 22,
  fontWeight: 700,
};
const FACTURATION_LIST_BOTTOM_PAD =
  "calc(env(safe-area-inset-bottom, 0px) + 120px)";

const FACTURATION_FACTURE_ROW: CSSProperties = {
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
};

const FacturationFactureListRow = memo(function FacturationFactureListRow({
  item,
  onOpen,
}: {
  item: DocListItem;
  onOpen: (id: string) => void;
}) {
  const rightStyle: CSSProperties = item.rightAccentColor
    ? { color: item.rightAccentColor, fontSize: 15, fontWeight: 400, lineHeight: 1.2, flexShrink: 0 }
    : {
        flexShrink: 0,
        color: "#8e8e93",
        fontSize: 15,
        fontWeight: 400,
        lineHeight: 1.2,
      };

  return (
    <button
      type="button"
      data-ctx-id={item.id}
      className={item.rowClassName}
      style={FACTURATION_FACTURE_ROW}
      aria-label={item.ariaLabel}
      onClick={() => onOpen(item.id)}
    >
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
            <span style={rightStyle}>{item.rightText}</span>
          </span>
        </span>
      <span
        style={{
          position: "absolute",
          right: 20,
          bottom: 0,
          left: 72,
          height: 0.5,
          background: "#e5e5ea",
        }}
        aria-hidden
      />
    </button>
  );
});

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
        data-ctx-id={item.id}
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
  const hoisted = useHoistedSheetTitle(visible[0]?.title ?? null);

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
        paddingBottom: FACTURATION_LIST_BOTTOM_PAD,
        background: "#fff",
        overflow: "visible",
        overscrollBehavior: "contain",
      }}
    >
      <LayoutGroup>
        {visible.map((section, index) => (
          <section key={section.title}>
            {index === 0 && hoisted ? null : (
              <h3
                style={{
                  ...FACTURATION_SECTION_TITLE,
                  marginTop: index === 0 ? 0 : FACTURATION_LIST_SECTION_GAP,
                }}
              >
                {section.title}
              </h3>
            )}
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

  const devisEmpty = sections.every((s) => s.items.length === 0);
  // AD-56 · pas de « Aucun devis » pendant le tout premier chargement.
  const devisLoaded = isDevisRemoteLoaded();
  useHoistedSheetTitle(devisEmpty && devisLoaded ? "Devis" : null);

  if (devisEmpty) {
    return devisLoaded ? <FacturationSheetEmpty segment={0} /> : null;
  }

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
  const match = String(facture.number ?? "").match(/(\d+)\s*$/);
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
  const dateLine = String(facture.dateLine ?? "—");
  if (facture.status === "payee") {
    return {
      text: dateLine.replace(/^payée le\s+/i, "").trim() || "—",
    };
  }
  if (facture.status === "en_retard") {
    const days = overdueDaysFromDueLine(dateLine);
    return { text: `+${days} j`, accentColor: OVERDUE_RED };
  }
  return { text: dateLine };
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
  const subtitle = `${formatFactureDisplayNumber(facture.number)} · ${emission || "—"}`;
  const statusLabel = isAvoir
    ? FACTURE_AVOIR_STATUS_LABEL
    : FACTURE_STATUS_LABEL[facture.status];
  const statusColor = isAvoir
    ? FACTURE_AVOIR_STATUS_COLOR
    : FACTURE_STATUS_COLOR[facture.status];
  const amount = formatFactureAmountTtc(facture.amountTtc);
  return {
    id: facture.id,
    rowClassName: "facturation-facture-row",
    avatarBackground: statusColor,
    initials: facture.initials,
    name: facture.clientName,
    amount,
    subtitle,
    rightText: statusLabel,
    rightAccentColor: statusColor,
    ariaLabel: `${facture.clientName}, ${amount}, ${subtitle}, ${statusLabel}`,
    showUnreadDot: false,
  };
}

function factureRecentToListItem(facture: Facture): DocListItem {
  const home = factureToRecentHomeItem(facture);
  return {
    id: home.id,
    rowClassName: home.rowClassName,
    avatarBackground: home.avatarBackground,
    initials: home.initials,
    name: home.name,
    amount: home.amount,
    subtitle: home.subtitle,
    rightText: home.rightText,
    rightAccentColor: home.rightAccentColor,
    ariaLabel: home.ariaLabel,
  };
}

const FactureRecentesSection = memo(function FactureRecentesSection({
  items,
  enteringFactureId,
  hasStatusAbove,
  hoisted,
  onOpenFacture,
  onSeeAll,
  onEnteringAnimationDone,
}: {
  items: readonly Facture[];
  enteringFactureId: string | null;
  hasStatusAbove: boolean;
  /** Titre « Récentes » affiché dans l'en-tête de la feuille : « Tout voir » passe sous la liste. */
  hoisted: boolean;
  onOpenFacture: (id: string) => void;
  onSeeAll: () => void;
  onEnteringAnimationDone: () => void;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const listItems = items.map(factureRecentToListItem);

  return (
    <section>
      {hoisted ? null : (
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            justifyContent: "space-between",
            gap: 12,
            marginTop: hasStatusAbove ? FACTURATION_LIST_SECTION_GAP : 0,
            padding: "0 20px 8px",
          }}
        >
          <h3 style={{ ...FACTURATION_SECTION_TITLE, padding: 0 }}>Récentes</h3>
          <button
            type="button"
            className="facturation-section-see-all"
            onClick={onSeeAll}
          >
            Tout voir
          </button>
        </div>
      )}
      <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
        {listItems.map((item) =>
          item.id === enteringFactureId ? (
            <RecentFactureEnteringRow
              key={item.id}
              item={item}
              onOpen={onOpenFacture}
              onEnteringDone={onEnteringAnimationDone}
              reduceMotion={reduceMotion}
            />
          ) : (
            <li
              key={item.id}
              style={{ margin: 0, padding: 0, listStyle: "none", contain: "content" }}
            >
              <FacturationFactureListRow
                item={item}
                onOpen={onOpenFacture}
              />
            </li>
          ),
        )}
      </ul>
      {hoisted ? (
        <div style={{ padding: "4px 20px 0" }}>
          <button
            type="button"
            className="facturation-section-see-all"
            style={{ minHeight: 44 }}
            onClick={onSeeAll}
          >
            Tout voir
          </button>
        </div>
      ) : null}
    </section>
  );
});

const RecentFactureEnteringRow = memo(function RecentFactureEnteringRow({
  item,
  onOpen,
  onEnteringDone,
  reduceMotion,
}: {
  item: DocListItem;
  onOpen: (id: string) => void;
  onEnteringDone: () => void;
  reduceMotion: boolean;
}) {
  const insert = motionListRowInsert(reduceMotion, true);
  return (
    <motion.li
      layout={!reduceMotion}
      initial={insert.initial}
      animate={insert.animate}
      transition={insert.transition}
      onAnimationComplete={onEnteringDone}
      style={{
        margin: 0,
        padding: 0,
        listStyle: "none",
        overflow: reduceMotion ? undefined : "hidden",
      }}
    >
      <FacturationFactureListRow item={item} onOpen={onOpen} />
    </motion.li>
  );
});

const FacturesHomeCombinedList = memo(function FacturesHomeCombinedList({
  sections,
  recent,
  enteringFactureId,
  onOpenFacture,
  onSeeAll,
  onEnteringAnimationDone,
}: {
  sections: DocListSection[];
  recent: readonly Facture[];
  enteringFactureId: string | null;
  onOpenFacture: (id: string) => void;
  onSeeAll: () => void;
  onEnteringAnimationDone: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const visible = sections.filter((s) => s.items.length > 0);
  const hoisted = useHoistedSheetTitle(
    visible[0]?.title ?? (recent.length > 0 ? "Récentes" : null),
  );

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
        paddingBottom: FACTURATION_LIST_BOTTOM_PAD,
        background: "#fff",
        overflow: "visible",
        overscrollBehavior: "contain",
      }}
    >
      <LayoutGroup>
        {visible.map((section, index) => (
          <section key={section.title}>
            {index === 0 && hoisted ? null : (
              <h3
                style={{
                  ...FACTURATION_SECTION_TITLE,
                  marginTop: index === 0 ? 0 : FACTURATION_LIST_SECTION_GAP,
                }}
              >
                {section.title}
              </h3>
            )}
            <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
              {section.items.map((item) => (
                <li
                  key={item.id}
                  style={{
                    margin: 0,
                    padding: 0,
                    listStyle: "none",
                    contain: "content",
                  }}
                >
                  <FacturationFactureListRow
                    item={item}
                    onOpen={onOpenFacture}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
        {recent.length > 0 ? (
          <FactureRecentesSection
            items={recent}
            enteringFactureId={enteringFactureId}
            hasStatusAbove={visible.length > 0}
            hoisted={hoisted && visible.length === 0}
            onOpenFacture={onOpenFacture}
            onSeeAll={onSeeAll}
            onEnteringAnimationDone={onEnteringAnimationDone}
          />
        ) : null}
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

  const showRecent = recent.length > 0;
  const isListEmpty =
    sections.every((s) => s.items.length === 0) && recent.length === 0;

  // AD-56 · pas de « Aucune facture » pendant le tout premier chargement.
  const facturesLoaded = isFacturesRemoteLoaded(peekSessionUserId());
  useHoistedSheetTitle(isListEmpty && facturesLoaded ? "Factures" : null);

  if (isListEmpty) {
    return facturesLoaded ? <FacturationSheetEmpty segment={1} /> : null;
  }

  if (!showRecent) {
    return <DocList sections={sections} onOpenItem={handleOpen} />;
  }

  return (
    <div className="facturation-factures-composite">
      <FacturesHomeCombinedList
        sections={sections}
        recent={recent}
        enteringFactureId={enteringFactureId}
        onOpenFacture={handleOpen}
        onSeeAll={onSeeAllHistorique}
        onEnteringAnimationDone={onEnteringAnimationDone}
      />
    </div>
  );
});

type FacturationNavStackProps = {
  stack: FacturationNavFrame[];
  onPop: () => void;
  listTick: number;
  onHistoriqueSegmentChange: (segment: "devis" | "factures") => void;
  onHistoriqueOpenDevis: (id: string) => void;
  onHistoriqueOpenFacture: (id: string) => void;
  renderDevisFiche: (id: string) => ReactNode;
  renderFactureFiche: (id: string) => ReactNode;
};

type NavDragMode = "idle" | "pending" | "swipe";

type NavDragSample = { x: number; t: number };

const FacturationNavStack = memo(function FacturationNavStack({
  stack,
  onPop,
  listTick,
  onHistoriqueSegmentChange,
  onHistoriqueOpenDevis,
  onHistoriqueOpenFacture,
  renderDevisFiche,
  renderFactureFiche,
}: FacturationNavStackProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const transition = motionTransitionStandard(reduceMotion);
  const topPanelRef = useRef<HTMLDivElement>(null);
  const dragX = useMotionValue(0);
  const viewportWidthRef = useRef(
    typeof window !== "undefined" ? window.innerWidth : 390,
  );
  const popPendingRef = useRef(false);
  const dragModeRef = useRef<NavDragMode>("idle");
  const dragRef = useRef({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    startTranslate: 0,
    samples: [] as NavDragSample[],
  });

  const histFrame = historiqueFrameInStack(stack);
  const topFrame = stack[stack.length - 1] ?? null;
  const ficheUnderHistorique =
    histFrame != null && topFrame?.kind === "fiche";
  const historiqueOnTop = topFrame?.kind === "historique";
  const ficheOnTop = topFrame?.kind === "fiche";

  const underX = useTransform(dragX, (v) => {
    if (!ficheUnderHistorique) return "0%";
    const p = motionNavDismissProgress(v, viewportWidthRef.current);
    return `${-30 * (1 - p)}%`;
  });
  const underOpacity = useTransform(dragX, (v) => {
    if (!ficheUnderHistorique) return 1;
    const p = motionNavDismissProgress(v, viewportWidthRef.current);
    return 0.92 + p * 0.08;
  });

  const topXPercent = useTransform(dragX, (v) => {
    const p = motionNavDismissProgress(v, viewportWidthRef.current);
    return `${p * 100}%`;
  });
  const topOpacityDrag = useTransform(dragX, (v) => {
    const p = motionNavDismissProgress(v, viewportWidthRef.current);
    return 1 - p * 0.35;
  });

  const topPanelStyle: MotionStyle = reduceMotion
    ? { x: topXPercent, opacity: topOpacityDrag }
    : { x: dragX };

  const runPopAnimation = useCallback(() => {
    if (popPendingRef.current) return;
    popPendingRef.current = true;
    const w = viewportWidthRef.current;
    const complete = () => {
      onPop();
      dragX.set(0);
      popPendingRef.current = false;
    };
    if (reduceMotion) {
      complete();
      return;
    }
    void animate(dragX, w, transition).then(complete);
  }, [dragX, onPop, reduceMotion, transition]);

  const snapPanelOpen = useCallback(() => {
    void animate(dragX, 0, transition);
  }, [dragX, transition]);

  const requestPop = useCallback(() => {
    runPopAnimation();
  }, [runPopAnimation]);

  const panelEnterKey = useMemo(() => {
    if (!topFrame) return "none";
    if (topFrame.kind === "historique") return "historique";
    return `${topFrame.fiche.doc}:${topFrame.fiche.id}`;
  }, [topFrame]);

  useLayoutEffect(() => {
    viewportWidthRef.current = window.innerWidth;
  }, []);

  const prevStackLenRef = useRef(0);
  useEffect(() => {
    const len = stack.length;
    if (len > prevStackLenRef.current) {
      const w = viewportWidthRef.current;
      if (reduceMotion) {
        dragX.set(0);
      } else {
        dragX.set(w);
        void animate(dragX, 0, transition);
      }
    } else if (len < prevStackLenRef.current) {
      dragX.set(0);
    }
    prevStackLenRef.current = len;
  }, [stack.length, dragX, reduceMotion, transition]);

  useEffect(() => {
    const panel = topPanelRef.current;
    if (!panel) return;

    const moveDrag = (clientX: number) => {
      const drag = dragRef.current;
      if (!drag.active) return;
      const dx = Math.max(0, clientX - drag.startX + drag.startTranslate);
      dragX.set(dx);
      const now = performance.now();
      drag.samples = drag.samples
        .filter((s) => now - s.t < MOTION_NAV_VELOCITY_WINDOW_MS * 2)
        .concat({ x: clientX, t: now });
    };

    const endDrag = () => {
      const drag = dragRef.current;
      if (!drag.active) return;
      drag.active = false;
      const w = viewportWidthRef.current;
      const x = dragX.get();
      const now = performance.now();
      const recent = drag.samples.filter(
        (s) => now - s.t <= MOTION_NAV_VELOCITY_WINDOW_MS,
      );
      let velocity = 0;
      if (recent.length >= 2) {
        const first = recent[0]!;
        const last = recent[recent.length - 1]!;
        const dt = last.t - first.t;
        if (dt > 0) velocity = (last.x - first.x) / dt;
      }
      if (shouldCompleteNavPop(x, w, velocity)) {
        runPopAnimation();
      } else {
        snapPanelOpen();
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (popPendingRef.current) return;
      if ((e.target as HTMLElement).closest(".push-page-back")) return;
      dragModeRef.current = "pending";
      dragRef.current = {
        active: false,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startTranslate: dragX.get(),
        samples: [],
      };
    };

    const onPointerMove = (e: PointerEvent) => {
      const mode = dragModeRef.current;
      const drag = dragRef.current;
      if (mode === "idle") return;
      if (e.pointerId !== drag.pointerId) return;

      if (mode === "pending") {
        const dx = e.clientX - drag.startX;
        const dy = e.clientY - drag.startY;
        if (Math.abs(dx) < MOTION_NAV_GESTURE_SLOP && Math.abs(dy) < MOTION_NAV_GESTURE_SLOP) {
          return;
        }
        if (dx > 0 && Math.abs(dx) > Math.abs(dy) * MOTION_NAV_HORIZONTAL_BIAS) {
          dragModeRef.current = "swipe";
          drag.active = true;
          drag.samples = [{ x: e.clientX, t: performance.now() }];
          try {
            panel.setPointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
          e.preventDefault();
          moveDrag(e.clientX);
        } else {
          dragModeRef.current = "idle";
        }
        return;
      }

      if (mode === "swipe" && drag.active) {
        e.preventDefault();
        moveDrag(e.clientX);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const mode = dragModeRef.current;
      const drag = dragRef.current;
      if (e.pointerId !== drag.pointerId) return;
      if (mode === "swipe" && drag.active) {
        try {
          panel.releasePointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        endDrag();
      }
      dragModeRef.current = "idle";
      drag.active = false;
    };

    panel.addEventListener("pointerdown", onPointerDown, { passive: true });
    panel.addEventListener("pointermove", onPointerMove, { passive: false });
    panel.addEventListener("pointerup", onPointerUp, { passive: true });
    panel.addEventListener("pointercancel", onPointerUp, { passive: true });
    return () => {
      panel.removeEventListener("pointerdown", onPointerDown);
      panel.removeEventListener("pointermove", onPointerMove);
      panel.removeEventListener("pointerup", onPointerUp);
      panel.removeEventListener("pointercancel", onPointerUp);
    };
  }, [dragX, panelEnterKey, runPopAnimation, snapPanelOpen]);

  if (stack.length === 0) return null;

  const historiqueBody = histFrame ? (
    <HistoriqueDocs
      listTick={listTick}
      segment={histFrame.segment}
      onSegmentChange={onHistoriqueSegmentChange}
      onOpenDevis={onHistoriqueOpenDevis}
      onOpenFacture={onHistoriqueOpenFacture}
    />
  ) : null;

  const historiqueLayerClassName = ficheUnderHistorique
    ? "facturation-nav-layer facturation-nav-layer--under"
    : "facturation-nav-layer facturation-nav-layer--top facturation-nav-layer--transparent";

  const historiqueLayerStyle: MotionStyle = ficheUnderHistorique
    ? { x: underX, opacity: underOpacity }
    : topPanelStyle;

  return createPortal(
    <div className="facturation-nav-portal facturation-nav-portal--active">
      {histFrame ? (
        <motion.div
          key="nav-historique-layer"
          ref={historiqueOnTop ? topPanelRef : undefined}
          className={historiqueLayerClassName}
          style={historiqueLayerStyle}
          initial={false}
        >
          {historiqueOnTop ? <CardNavBack onPress={requestPop} /> : null}
          <div className="push-page-content">{historiqueBody}</div>
        </motion.div>
      ) : null}

      {ficheOnTop ? (
        <motion.div
          ref={topPanelRef}
          className="facturation-nav-layer facturation-nav-layer--top facturation-nav-layer--transparent"
          style={topPanelStyle}
        >
          <CardNavBack onPress={requestPop} />
          <div className="push-page-content">
            {topFrame?.kind === "fiche" && topFrame.fiche.doc === "devis"
              ? renderDevisFiche(topFrame.fiche.id)
              : topFrame?.kind === "fiche"
                ? renderFactureFiche(topFrame.fiche.id)
                : null}
          </div>
        </motion.div>
      ) : null}
    </div>,
    document.body,
  );
});

/** Bouton retour même chrome que PushPage (lecture seule). */
const CardNavBack = memo(function CardNavBack({
  onPress,
}: {
  onPress: () => void;
}) {
  const backPressRef = useRef(false);
  return (
    <div className="push-page-nav">
      <button
        type="button"
        className="push-page-back"
        aria-label="Retour"
        onPointerDown={(e) => {
          e.stopPropagation();
          backPressRef.current = true;
        }}
        onPointerUp={(e) => {
          e.stopPropagation();
          if (backPressRef.current) onPress();
          backPressRef.current = false;
        }}
        onPointerCancel={() => {
          backPressRef.current = false;
        }}
      >
        <ChevronLeftIcon className="push-page-back__icon" aria-hidden />
      </button>
    </div>
  );
});

type FacturationPageProps = {
  headerRef: RefObject<HTMLElement | null>;
};

type FacturationCardBoundaryState = { error: Error | null };

class FacturationCardErrorBoundary extends Component<
  { children: ReactNode },
  FacturationCardBoundaryState
> {
  state: FacturationCardBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): FacturationCardBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[Facturation]", error, info.componentStack);
  }

  private handleRetry = () => {
    this.setState({ error: null });
  };

  render() {
    if (this.state.error) {
      return (
        <motion.div
          role="alert"
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 12,
            padding: 24,
            textAlign: "center",
            color: "#3c3c43",
          }}
        >
          <p style={{ margin: 0, fontSize: 17, fontWeight: 600, color: "#000" }}>
            Affichage Facturation indisponible
          </p>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.4 }}>
            Une erreur a bloqué l’affichage. Réessaie ou reviens plus tard.
          </p>
          <button
            type="button"
            onClick={this.handleRetry}
            style={{
              marginTop: 8,
              padding: "10px 18px",
              border: "none",
              borderRadius: 10,
              background: "#007aff",
              color: "#fff",
              fontSize: 17,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Réessayer
          </button>
        </motion.div>
      );
    }
    return this.props.children;
  }
}

export function FacturationPage({ headerRef }: FacturationPageProps) {
  const [segment, setSegment] = useState(1);
  const [navStack, setNavStack] = useState<FacturationNavFrame[]>([]);
  const [relanceFicheOpen, setRelanceFicheOpen] = useState(false);
  const [relanceFicheId, setRelanceFicheId] = useState<string | null>(null);
  const [reglagesOpen, setReglagesOpen] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const [nouveauDocOpen, setNouveauDocOpen] = useState(false);
  const [nouveauDocType, setNouveauDocType] = useState<"devis" | "facture">(
    "devis",
  );
  const [docLaunch, setDocLaunch] = useState<NouveauDocLaunch | null>(null);
  const [listTick, setListTick] = useState(0);
  const [relanceMetric, setRelanceMetric] = useState(() => {
    // AD-56 · compteur déjà connu affiché tout de suite (pas de faux « 0 »).
    const cached = peekRelancesCache(peekSessionUserId());
    return cached ? String(cached.filter((r) => r.bucket !== "envoyee").length) : "0";
  });
  const [devisFicheTick, setDevisFicheTick] = useState(0);
  const [exitingDevisId, setExitingDevisId] = useState<string | null>(null);
  const [enteringDevisId, setEnteringDevisId] = useState<string | null>(null);
  const [enteringFactureId, setEnteringFactureId] = useState<string | null>(
    null,
  );
  const pendingDevisCreateIdRef = useRef<string | null>(null);
  const pendingFactureCreateIdRef = useRef<string | null>(null);
  const [successHud, setSuccessHud] = useState<{
    title: string;
    subtitle: string;
  } | null>(null);
  const facturationSettings = useFacturationSettings();

  const refreshLists = () => setListTick((t) => t + 1);

  useEffect(() => {
    void fetchRelancesForArtisan().then((rows) => {
      const n = rows.filter((r) => r.bucket !== "envoyee").length;
      setRelanceMetric(String(n));
    });
  }, [listTick]);

  useEffect(() => {
    void ensureFacturesLoaded().then(() => refreshLists());
    const unsubDevis = subscribeDevisStore(() => refreshLists());
    const unsubFactures = subscribeUserFactures(() => refreshLists());
    return () => {
      unsubDevis();
      unsubFactures();
    };
  }, []);

  useEffect(() => {
    void loadRelancesSettingsFromArtisans().then((relances) => {
      if (!relances) return;
      facturationSettingsStore.setSettings({
        ...facturationSettingsStore.settings,
        relances,
      });
    });
  }, []);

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
  const botMetric = useMemo(() => {
    void listTick;
    if (segment === 0) {
      return {
        value: String(countDevisEnAttente()),
        caption: FACTURATION_METRIC_CAPTIONS[0],
      };
    }
    if (segment === 1) {
      return {
        value: formatFactureAmountTtc(sumFacturesEmisesNonPayeesTtc()),
        caption: FACTURATION_METRIC_CAPTIONS[1],
      };
    }
    return {
      value: relanceMetric,
      caption: FACTURATION_METRIC_CAPTIONS[2],
    };
  }, [listTick, relanceMetric, segment]);

  useEffect(
    () => registerFacturationPlusOpenHandler(() => setPlusOpen(true)),
    [],
  );

  useEffect(
    () =>
      registerFacturationHistoryOpenHandler(() => {
        setNavStack([{ kind: "historique", segment: "devis" }]);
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
  /**
   * Titre de l'en-tête de la feuille = titre du 1er bloc de la liste, au même endroit que « Récents »
   * sur Réception. Espace insécable tant que la liste n'a pas publié son titre (hauteur d'en-tête stable).
   */
  const [hoistedSheetTitle, setHoistedSheetTitle] = useState<string | null>(null);
  const sheetTitle = hoistedSheetTitle ?? "\u00a0";

  const popNav = useCallback(() => {
    setNavStack((stack) => (stack.length > 0 ? stack.slice(0, -1) : stack));
  }, []);

  const pushNavDevisFiche = useCallback((id: string) => {
    setNavStack((prev) => {
      if (prev[0]?.kind === "historique") {
        return [...prev, { kind: "fiche", fiche: { doc: "devis", id } }];
      }
      return [{ kind: "fiche", fiche: { doc: "devis", id } }];
    });
  }, []);

  const pushNavFactureFiche = useCallback((id: string) => {
    setNavStack((prev) => {
      if (prev[0]?.kind === "historique") {
        return [...prev, { kind: "fiche", fiche: { doc: "facture", id } }];
      }
      return [{ kind: "fiche", fiche: { doc: "facture", id } }];
    });
  }, []);

  const openDevisFiche = pushNavDevisFiche;
  const openFactureFiche = pushNavFactureFiche;

  const setHistoriqueSegmentInStack = useCallback(
    (segment: "devis" | "factures") => {
      setNavStack((prev) =>
        prev.map((frame) =>
          frame.kind === "historique" ? { ...frame, segment } : frame,
        ),
      );
    },
    [],
  );

  const replaceNavTopFiche = useCallback((fiche: FacturationNavFiche) => {
    setNavStack((prev) => {
      if (prev[0]?.kind === "historique") {
        return [prev[0], { kind: "fiche", fiche }];
      }
      return [{ kind: "fiche", fiche }];
    });
  }, []);

  const replaceNavTopWithFacture = useCallback(
    (factureId: string) => {
      replaceNavTopFiche({ doc: "facture", id: factureId });
    },
    [replaceNavTopFiche],
  );

  const topNavFiche = useMemo((): FacturationNavFiche | null => {
    const top = navStack[navStack.length - 1];
    return top?.kind === "fiche" ? top.fiche : null;
  }, [navStack]);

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
      replaceNavTopWithFacture(factureId);
      setSegment(1);
      revealHud("Facture créée", number, 0);
    },
    [replaceNavTopWithFacture, revealHud],
  );

  const handleFacturerAcompte = useCallback(
    (devisId: string, percent: number) => {
      const factureId = createFactureFromDevis(devisId, "acompte", percent);
      if (!factureId) return;
      const number = getFactureDetail(factureId)?.number ?? "";
      window.requestAnimationFrame(() => refreshLists());
      replaceNavTopWithFacture(factureId);
      setSegment(1);
      revealHud("Facture créée", number, 0);
    },
    [replaceNavTopWithFacture, revealHud],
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
    ensureNewRelanceDraft();
    openRelanceFiche(NEW_ENTITY_ID);
  };

  const finishDocumentCreation = useCallback(
    (docType: "devis" | "facture", docId: string) => {
      const launch = docLaunch;
      const detail =
        docType === "devis" ? getDevisDetail(docId) : getFactureDetail(docId);
      const number = detail?.number ?? "";

      if (
        docType === "devis" &&
        topNavFiche?.doc === "devis" &&
        launch?.mode === "edit"
      ) {
        setNavStack((prev) => {
          const next = [...prev];
          const top = next[next.length - 1];
          if (top?.kind === "fiche" && top.fiche.doc === "devis") {
            next[next.length - 1] = {
              kind: "fiche",
              fiche: { doc: "devis", id: docId },
            };
          }
          return next;
        });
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
        pushNavDevisFiche(docId);
      } else if (docType === "facture") {
        pushNavFactureFiche(docId);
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
    [docLaunch, pushNavDevisFiche, pushNavFactureFiche, revealHud, topNavFiche],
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
    setNavStack([{ kind: "historique", segment: "factures" }]);
  }, []);

  const renderDevisFiche = useCallback(
    (devisId: string) => (
      <DevisFiche
        key={devisId}
        devisId={devisId}
        detailRevision={devisFicheTick}
        onEditDevis={() =>
          openNouveauDoc({
            type: "devis",
            mode: "edit",
            sourceId: devisId,
          })
        }
        onDuplicateDevis={() => {
          const newId = duplicateDevisDirect(devisId);
          if (!newId) return;
          const number = getDevisDetail(newId)?.number ?? "";
          refreshLists();
          setNavStack((prev) => {
            const next = [...prev];
            const top = next[next.length - 1];
            if (top?.kind === "fiche" && top.fiche.doc === "devis") {
              next[next.length - 1] = {
                kind: "fiche",
                fiche: { doc: "devis", id: newId },
              };
            }
            return next;
          });
          setDevisFicheTick((t) => t + 1);
          revealHud("Devis dupliqué", number, 0);
        }}
        onFacturerSolde={handleFacturerSolde}
        onFacturerAcompte={handleFacturerAcompte}
        onDevisSigned={() => {
          const number = getDevisDetail(devisId)?.number ?? "";
          window.requestAnimationFrame(() => refreshLists());
          revealHud("Devis signé", number, DOC_SHEET_DISMISS_MS);
        }}
        onOpenFacture={(factureId) => {
          replaceNavTopWithFacture(factureId);
          setSegment(1);
        }}
        onDevisDeleted={() => {
          popNav();
          setExitingDevisId(devisId);
          refreshLists();
          window.setTimeout(() => {
            deleteDevis(devisId);
            setExitingDevisId(null);
            refreshLists();
          }, 280);
        }}
        onDocumentsChanged={refreshLists}
      />
    ),
    [
      devisFicheTick,
      handleFacturerAcompte,
      handleFacturerSolde,
      popNav,
      replaceNavTopWithFacture,
      revealHud,
    ],
  );

  /* ---------- Menu contextuel (appui long) des cartes Devis / Factures / Relances ---------- */
  const [ctxDelete, setCtxDelete] = useState<{
    doc: "devis" | "facture";
    id: string;
  } | null>(null);

  const relanceFromMenu = (
    body: { devis_id?: string; facture_id?: string },
    kind: "send" | "stop",
  ) => {
    void (kind === "send" ? postManualRelance(body) : postPauseRelance(body)).then(
      (res) => {
        if (res.ok) refreshLists();
        showToast(
          res.ok
            ? kind === "send"
              ? "Relance envoyée"
              : "Relances arrêtées"
            : res.error || "Action impossible. Réessaie.",
          res.ok ? "ok" : "error",
        );
      },
    );
  };

  const getDocMenu = (id: string): LongPressMenuConfig | null => {
    if (segment === 0) {
      const devis = getDevisDetail(id);
      if (!devis) return null;
      /* Devis signé ou facturé : ni modification ni suppression (preuve). */
      const locked = devis.status === "signe" || devis.status === "facture";
      const items: IosContextMenuItem[] = [];
      if (!locked) {
        items.push({
          key: "edit",
          label: "Modifier",
          icon: <Pencil size={20} strokeWidth={2} aria-hidden />,
          onSelect: () =>
            openNouveauDoc({ type: "devis", mode: "edit", sourceId: id }),
        });
      }
      items.push({
        key: "duplicate",
        label: "Dupliquer",
        icon: <Copy size={20} strokeWidth={2} aria-hidden />,
        onSelect: () => {
          const newId = duplicateDevisDirect(id);
          if (!newId) {
            showToast("Duplication impossible. Réessaie.", "error");
            return;
          }
          refreshLists();
          revealHud("Devis dupliqué", getDevisDetail(newId)?.number ?? "", 0);
        },
      });
      if (devis.status === "en_attente" || devis.status === "expire") {
        items.push({
          key: "relance",
          label: "Relancer",
          icon: <BellRing size={20} strokeWidth={2} aria-hidden />,
          onSelect: () => relanceFromMenu({ devis_id: id }, "send"),
        });
      }
      items.push({
        key: "delete",
        label: "Supprimer",
        destructive: true,
        icon: <Trash2 size={20} strokeWidth={2} aria-hidden />,
        onSelect: () => {
          if (locked) {
            showToast(
              "Un devis signé est conservé comme preuve : il ne peut pas être supprimé.",
              "error",
            );
            return;
          }
          setCtxDelete({ doc: "devis", id });
        },
      });
      return {
        cardLabel: `Ouvrir le devis de ${devis.clientName}`,
        menuLabel: "Actions devis",
        onOpenCard: () => openDevisFiche(id),
        items,
      };
    }

    if (segment === 1) {
      const facture = getFactureDetail(id);
      if (!facture) return null;
      const isAvoir = facture.factureType === "avoir";
      /* Seul un brouillon (non numéroté) se modifie ou se supprime ; une facture émise s'annule par avoir. */
      const brouillon = facture.statusHeader === "Brouillon";
      const items: IosContextMenuItem[] = [];
      if (brouillon && !isAvoir) {
        items.push({
          key: "edit",
          label: "Modifier",
          icon: <Pencil size={20} strokeWidth={2} aria-hidden />,
          onSelect: () =>
            openNouveauDoc({ type: "facture", mode: "edit", sourceId: id }),
        });
      }
      if (!isAvoir && !brouillon && facture.status !== "payee") {
        items.push({
          key: "relance",
          label: "Relancer",
          icon: <BellRing size={20} strokeWidth={2} aria-hidden />,
          onSelect: () => relanceFromMenu({ facture_id: id }, "send"),
        });
      }
      items.push({
        key: "duplicate",
        label: "Dupliquer",
        icon: <Copy size={20} strokeWidth={2} aria-hidden />,
        onSelect: () =>
          openNouveauDoc({ type: "facture", mode: "duplicate", sourceId: id }),
      });
      items.push({
        key: "delete",
        label: "Supprimer",
        destructive: true,
        icon: <Trash2 size={20} strokeWidth={2} aria-hidden />,
        onSelect: () => {
          const blocked = factureDeletionBlockedReason(id);
          if (blocked) {
            showToast(blocked, "error");
            return;
          }
          setCtxDelete({ doc: "facture", id });
        },
      });
      return {
        cardLabel: `Ouvrir la facture de ${facture.clientName}`,
        menuLabel: isAvoir ? "Actions avoir" : "Actions facture",
        onOpenCard: () => openFactureFiche(id),
        items,
      };
    }

    const relance = getRelanceDetail(id);
    if (!relance) return null;
    const ref = relance.devisId
      ? { devis_id: relance.devisId }
      : relance.factureId
        ? { facture_id: relance.factureId }
        : null;
    const items: IosContextMenuItem[] = [];
    if (ref) {
      items.push({
        key: "send",
        label: "Envoyer maintenant",
        icon: <Send size={20} strokeWidth={2} aria-hidden />,
        onSelect: () => relanceFromMenu(ref, "send"),
      });
    }
    const devisId = relance.devisId;
    const factureId = relance.factureId;
    if (devisId && getDevisDetail(devisId)) {
      items.push({
        key: "doc",
        label: "Voir le devis",
        icon: <File size={20} strokeWidth={2} aria-hidden />,
        onSelect: () => openDevisFiche(devisId),
      });
    } else if (factureId && getFactureDetail(factureId)) {
      items.push({
        key: "doc",
        label: "Voir la facture",
        icon: <FileText size={20} strokeWidth={2} aria-hidden />,
        onSelect: () => openFactureFiche(factureId),
      });
    }
    if (ref) {
      items.push({
        key: "stop",
        label: "Arrêter les relances",
        destructive: true,
        icon: <Pause size={20} strokeWidth={2} aria-hidden />,
        onSelect: () => relanceFromMenu(ref, "stop"),
      });
    }
    return {
      cardLabel: `Ouvrir la relance de ${relance.clientName}`,
      menuLabel: "Actions relance",
      onOpenCard: () => openRelanceFiche(id),
      items,
    };
  };

  const confirmCtxDelete = () => {
    const target = ctxDelete;
    setCtxDelete(null);
    if (!target) return;
    if (target.doc === "devis") {
      /* Même sortie animée que la suppression depuis la fiche. */
      setExitingDevisId(target.id);
      refreshLists();
      window.setTimeout(() => {
        deleteDevis(target.id);
        setExitingDevisId(null);
        refreshLists();
      }, 280);
      return;
    }
    void deleteFacture(target.id).then((ok) => {
      refreshLists();
      if (!ok) showToast("Suppression impossible. Réessaie.", "error");
    });
  };

  const renderFactureFiche = useCallback(
    (factureId: string) => (
      <FactureFiche
        factureId={factureId}
        onOpenNouveauDoc={openNouveauDoc}
        onOpenDevis={(devisId) =>
          replaceNavTopFiche({ doc: "devis", id: devisId })
        }
        onFactureDeleted={() => {
          refreshLists();
          popNav();
        }}
        onDocumentsChanged={refreshLists}
      />
    ),
    [popNav, replaceNavTopFiche],
  );

  return (
    <>
      <style>{FACTURATION_PAGE_CSS}</style>
      <div className="facturation-page-root">
        <FacturationCardErrorBoundary>
          <FacturationBotHeader
            value={botMetric.value}
            caption={botMetric.caption}
            relanceActive={facturationSettings.relances.automaticEnabled}
          />
          <SegmentedSwipe active={segment} onChange={setSegment} />
          <AppleSheet title={sheetTitle} headerRef={headerRef}>
            <SheetTitleProvider value={setHoistedSheetTitle}>
            <div className="facturation-sheet-list">
              <LongPressMenuArea getMenu={getDocMenu}>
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
                <RelancesList
                  listTick={listTick}
                  onOpenRelance={openRelanceFiche}
                />
              )}
              </LongPressMenuArea>
            </div>
            </SheetTitleProvider>
          </AppleSheet>
        </FacturationCardErrorBoundary>
      </div>
      <FacturationNavStack
        stack={navStack}
        onPop={popNav}
        listTick={listTick}
        onHistoriqueSegmentChange={setHistoriqueSegmentInStack}
        onHistoriqueOpenDevis={pushNavDevisFiche}
        onHistoriqueOpenFacture={pushNavFactureFiche}
        renderDevisFiche={renderDevisFiche}
        renderFactureFiche={renderFactureFiche}
      />
      {createPortal(
        <PushPage
          open={relanceFicheOpen}
          onClose={closeRelanceFiche}
          title=""
          transparentHeader
        >
          {relanceFicheId ? (
            <RelanceFiche relanceId={relanceFicheId} onChanged={refreshLists} />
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
                if (topNavFiche?.doc === "devis" && topNavFiche.id === id) {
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
            dataTour: "mission-devis-nouveau",
          },
          {
            label: "Nouvelle facture",
            icon: <FileText size={20} strokeWidth={2} />,
            onSelect: startNewFacture,
            dataTour: "mission-facture-nouveau",
          },
          {
            label: "Nouvelle relance",
            icon: <Bell size={20} strokeWidth={2} />,
            onSelect: startNewRelance,
            dataTour: "mission-relance-nouveau",
          },
        ]}
      />
      <IosDeleteConfirm
        open={ctxDelete != null}
        title={
          ctxDelete?.doc === "facture"
            ? "Supprimer cette facture ?"
            : "Supprimer ce devis ?"
        }
        onCancel={() => setCtxDelete(null)}
        onConfirm={confirmCtxDelete}
      />
      <SetupGate page="facturation" />
    </>
  );
}

export default FacturationPage;