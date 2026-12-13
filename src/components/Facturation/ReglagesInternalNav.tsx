import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
} from "motion/react";
import {
  MOTION_NAV_GESTURE_SLOP,
  MOTION_NAV_HORIZONTAL_BIAS,
  MOTION_NAV_VELOCITY_WINDOW_MS,
  motionPushPanelPhase,
  motionTransitionStandard,
  shouldCompleteNavPop,
} from "../../lib/motion";
import ChevronLeftIcon from "../PushPage/chevron.left.svg?react";

export type ReglagesNavApi = {
  push: (key: string, screen: ReactElement) => void;
  pop: () => void;
  depth: number;
};

const ReglagesNavContext = createContext<ReglagesNavApi | null>(null);

/* AD-97 · Garde de sortie d'un sous-écran : appelée avant le retour par glissement (et par la flèche
   ronde de la page quand le sous-écran n'a pas de bouton Retour). Renvoie true si on peut quitter ;
   false = le panneau revient en place (l'écran affiche alors sa feuille « Enregistrer les modifications ? »). */
export type ReglagesLeaveGuard = () => boolean;
type GuardRegistry = {
  set: (index: number, guard: ReglagesLeaveGuard) => void;
  clear: (index: number, guard: ReglagesLeaveGuard) => void;
};
const ReglagesGuardRegistryContext = createContext<GuardRegistry | null>(null);
const ReglagesPanelIndexContext = createContext<number | null>(null);

export function useReglagesLeaveGuard(guard: ReglagesLeaveGuard | null): void {
  const registry = useContext(ReglagesGuardRegistryContext);
  const index = useContext(ReglagesPanelIndexContext);
  const guardRef = useRef(guard);
  guardRef.current = guard;
  useEffect(() => {
    if (!registry || index === null) return;
    const guardFn: ReglagesLeaveGuard = () => (guardRef.current ? guardRef.current() : true);
    registry.set(index, guardFn);
    return () => registry.clear(index, guardFn);
  }, [registry, index]);
}

export function useReglagesNav(): ReglagesNavApi {
  const ctx = useContext(ReglagesNavContext);
  if (!ctx) {
    throw new Error("useReglagesNav doit être utilisé dans ReglagesInternalNavHost");
  }
  return ctx;
}

type Frame = { key: string; screen: ReactElement };

function swallowPointerToParent(e: ReactPointerEvent) {
  e.stopPropagation();
}

function ReglagesSlidePanel({
  children,
  isTop,
  onPop,
  canLeave,
  zIndex,
  index,
}: {
  children: ReactNode;
  isTop: boolean;
  onPop: () => void;
  canLeave: () => boolean;
  zIndex: number;
  index: number;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const transition = motionTransitionStandard(reduceMotion);
  const panelRef = useRef<HTMLDivElement>(null);
  const dragX = useMotionValue(0);
  const dismissingRef = useRef(false);
  const viewportRef = useRef(
    typeof window !== "undefined" ? window.innerWidth : 390,
  );
  const dragRef = useRef({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    samples: [] as { x: number; t: number }[],
  });

  const onPointerDown = useCallback(
    (e: ReactPointerEvent) => {
      if (!isTop || reduceMotion || dismissingRef.current) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.stopPropagation();
      const panel = panelRef.current;
      if (!panel) return;
      dragRef.current = {
        active: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        samples: [{ x: e.clientX, t: e.timeStamp }],
      };
      panel.setPointerCapture(e.pointerId);
    },
    [isTop, reduceMotion],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent) => {
      if (!dragRef.current.active || e.pointerId !== dragRef.current.pointerId) {
        return;
      }
      e.stopPropagation();
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (dx < MOTION_NAV_GESTURE_SLOP && Math.abs(dy) > Math.abs(dx)) {
        return;
      }
      if (dx <= 0) {
        dragX.set(0);
        return;
      }
      const biased = dx * MOTION_NAV_HORIZONTAL_BIAS;
      dragX.set(biased);
      const samples = dragRef.current.samples;
      samples.push({ x: e.clientX, t: e.timeStamp });
      const cutoff = e.timeStamp - MOTION_NAV_VELOCITY_WINDOW_MS;
      dragRef.current.samples = samples.filter((s) => s.t >= cutoff);
    },
    [dragX],
  );

  const onPointerUp = useCallback(
    (e: ReactPointerEvent) => {
      if (!dragRef.current.active || e.pointerId !== dragRef.current.pointerId) {
        return;
      }
      e.stopPropagation();
      dragRef.current.active = false;
      panelRef.current?.releasePointerCapture(e.pointerId);
      const dx = dragX.get();
      const samples = dragRef.current.samples;
      const v =
        samples.length >= 2
          ? (samples[samples.length - 1]!.x - samples[0]!.x) /
            Math.max(1, samples[samples.length - 1]!.t - samples[0]!.t)
          : 0;
      const width = viewportRef.current;
      if (shouldCompleteNavPop(dx, width, v) && canLeave()) {
        dismissingRef.current = true;
        if (reduceMotion) {
          dragX.set(0);
          dismissingRef.current = false;
          onPop();
          return;
        }
        void animate(dragX, width, {
          ...transition,
          onComplete: () => {
            dismissingRef.current = false;
            onPop();
          },
        });
        return;
      }
      if (reduceMotion) {
        dragX.set(0);
        return;
      }
      void animate(dragX, 0, { type: "spring", stiffness: 520, damping: 42 });
    },
    [canLeave, dragX, onPop, reduceMotion, transition],
  );

  return (
    <motion.div
      ref={panelRef}
      className="reglages-internal-panel"
      data-reglages-panel={index}
      style={{
        position: "absolute",
        inset: 0,
        zIndex,
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        background: "#f2f2f7",
        x: isTop ? dragX : 0,
        touchAction: isTop ? "pan-y pinch-zoom" : "none",
        pointerEvents: isTop ? "auto" : "none",
      }}
      initial={motionPushPanelPhase(reduceMotion, "initial")}
      animate={motionPushPanelPhase(reduceMotion, "animate")}
      exit={motionPushPanelPhase(reduceMotion, "exit")}
      transition={transition}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <ReglagesPanelIndexContext.Provider value={index}>
        {children}
      </ReglagesPanelIndexContext.Provider>
    </motion.div>
  );
}

export function ReglagesPushNav({
  title,
  onBack,
  onOk,
  okDisabled,
  okLabel = "OK",
}: {
  title: string;
  onBack: () => void;
  onOk?: () => void;
  okDisabled?: boolean;
  okLabel?: string;
}) {
  return (
    <header
      style={{
        flex: "none",
        paddingTop: "calc(env(safe-area-inset-top, 0px) + 6px)",
        background: "#f2f2f7",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          height: 44,
          padding: "0 8px",
          boxSizing: "border-box",
        }}
      >
        <button
          type="button"
          onClick={onBack}
          aria-label="Retour"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 44,
            height: 44,
            margin: 0,
            padding: 0,
            border: "none",
            background: "transparent",
            cursor: "pointer",
            WebkitTapHighlightColor: "transparent",
          }}
        >
          <ChevronLeftIcon width={22} height={22} aria-hidden />
        </button>
        <h1
          style={{
            flex: 1,
            minWidth: 0,
            margin: 0,
            padding: "0 4px",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            fontSize: 17,
            fontWeight: 600,
            textAlign: "center",
            color: "#000",
          }}
        >
          {title}
        </h1>
        {onOk ? (
          <button
            type="button"
            disabled={okDisabled}
            onClick={onOk}
            style={{
              minWidth: 52,
              margin: 0,
              padding: "0 4px",
              border: "none",
              background: "transparent",
              color: okDisabled ? "#c7c7cc" : "#007aff",
              fontSize: 17,
              fontWeight: 600,
              textAlign: "right",
              cursor: okDisabled ? "default" : "pointer",
            }}
          >
            {okLabel}
          </button>
        ) : (
          <span style={{ width: 52, flexShrink: 0 }} aria-hidden />
        )}
      </div>
    </header>
  );
}

export function ReglagesInternalNavHost({ children }: { children: ReactNode }) {
  const [frames, setFrames] = useState<Frame[]>([]);
  const hostRef = useRef<HTMLDivElement>(null);
  const depthRef = useRef(0);

  const push = useCallback((key: string, screen: ReactElement) => {
    setFrames((prev) => [...prev, { key, screen }]);
  }, []);

  const pop = useCallback(() => {
    setFrames((prev) => (prev.length > 0 ? prev.slice(0, -1) : prev));
  }, []);

  const depth = frames.length;
  depthRef.current = depth;
  const popRef = useRef(pop);
  popRef.current = pop;
  const guardsRef = useRef(new Map<number, ReglagesLeaveGuard>());
  const [registry] = useState<GuardRegistry>(() => ({
    set: (index, guard) => {
      guardsRef.current.set(index, guard);
    },
    clear: (index, guard) => {
      if (guardsRef.current.get(index) === guard) guardsRef.current.delete(index);
    },
  }));
  const canLeaveIndex = useCallback((index: number) => {
    const guard = guardsRef.current.get(index);
    return guard ? guard() : true;
  }, []);

  // AD-88 · La flèche ronde « < » de la page Réglages (PushPage, verrouillée, z-index 100) reste
  // posée AU-DESSUS des sous-écrans internes : sans ce garde-fou, un tap dessus ferme toute la
  // page Réglages (2 retours). Tant qu'un sous-écran est ouvert, on intercepte ce bouton et on
  // revient d'un seul cran : on déclenche le « Retour » du sous-écran (pour garder ses règles,
  // ex. annuler le brouillon), sinon on dépile simplement. À la racine, rien n'est intercepté :
  // le bouton ferme la page Réglages comme avant.
  useEffect(() => {
    const host = hostRef.current;
    const btn = host
      ?.closest(".push-page")
      ?.querySelector<HTMLButtonElement>(".push-page-back");
    if (!host || !btn) return;
    let pressed = false;
    const onDown = (e: PointerEvent) => {
      if (depthRef.current === 0) return;
      e.stopPropagation();
      pressed = true;
    };
    const onUp = (e: PointerEvent) => {
      if (!pressed) return;
      pressed = false;
      if (depthRef.current === 0) return;
      e.stopPropagation();
      const panels = host.querySelectorAll<HTMLElement>(
        `[data-reglages-panel="${depthRef.current - 1}"]`,
      );
      const top = panels[panels.length - 1];
      const inner = top?.querySelector<HTMLButtonElement>(
        'header button[aria-label="Retour"]',
      );
      if (inner) inner.click();
      else if (canLeaveIndex(depthRef.current - 1)) popRef.current();
    };
    const onCancel = () => {
      pressed = false;
    };
    btn.addEventListener("pointerdown", onDown);
    btn.addEventListener("pointerup", onUp);
    btn.addEventListener("pointercancel", onCancel);
    return () => {
      btn.removeEventListener("pointerdown", onDown);
      btn.removeEventListener("pointerup", onUp);
      btn.removeEventListener("pointercancel", onCancel);
    };
  }, [canLeaveIndex]);

  const api: ReglagesNavApi = {
    push,
    pop,
    depth,
  };

  return (
    <ReglagesNavContext.Provider value={api}>
      <ReglagesGuardRegistryContext.Provider value={registry}>
      <div
        ref={hostRef}
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          flex: 1,
          minHeight: 0,
          height: "100%",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            pointerEvents: depth > 0 ? "none" : "auto",
          }}
        >
          {children}
        </div>
        {depth > 0 ? (
          <div
            aria-hidden
            style={{
              position: "absolute",
              inset: 0,
              zIndex: 19,
              pointerEvents: "auto",
            }}
            onPointerDown={swallowPointerToParent}
            onPointerMove={swallowPointerToParent}
            onPointerUp={swallowPointerToParent}
            onPointerCancel={swallowPointerToParent}
          />
        ) : null}
        <AnimatePresence initial={false}>
          {frames.map((frame, index) => (
            <ReglagesSlidePanel
              key={frame.key}
              isTop={index === frames.length - 1}
              onPop={pop}
              canLeave={() => canLeaveIndex(index)}
              zIndex={20 + index}
              index={index}
            >
              {frame.screen}
            </ReglagesSlidePanel>
          ))}
        </AnimatePresence>
      </div>
      </ReglagesGuardRegistryContext.Provider>
    </ReglagesNavContext.Provider>
  );
}