/* AD-105 · Feuille de la fiche chantier (style Plans) : propre geste, sans useSheetGesture (verrouillé).
   - Ouverture : glisse du bas jusqu'au cran médian (spring iOS, transform uniquement).
   - Crans : haut / médian / bas. Le contenu ne défile qu'au cran du haut ; tirer vers le bas en haut
     de liste fait descendre la feuille. Relâcher sous le cran bas (ou un lancer fort) ferme la fiche :
     elle glisse jusqu'en bas puis prévient la page.
   - Interruptible : un doigt posé arrête l'animation là où elle est.
   - Haptique légère à chaque changement de cran. Respecte « Réduire les animations ». */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useTransform,
  type AnimationPlaybackControls,
} from "motion/react";
import { hapticTap } from "../ClientFiche/haptics";
import { keyboardHeight, onKeyboardChange } from "../../lib/keyboard";
import "./FicheSheet.css";

export type FicheSnap = "top" | "mid" | "low";

/** Spring proche des feuilles UIKit (amorti critique, ~0,45 s). */
const SHEET_SPRING = { type: "spring" as const, stiffness: 400, damping: 40, mass: 1 };
const DRAG_SLOP_PX = 6;
const CLOSE_EXTRA_PX = 70;
/** Espace minimal entre le dernier bloc de la fiche et la barre d'onglets. */
const FICHE_TAB_GAP_PX = 16;

function readSafeTop(): number {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;top:0;left:0;padding-top:env(safe-area-inset-top);visibility:hidden;pointer-events:none;";
  document.body.appendChild(probe);
  const v = parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  return v;
}

export function ficheSnapPositions(layerHeight: number, safeTop = readSafeTop()) {
  return {
    top: Math.round(safeTop + 12),
    mid: Math.round(layerHeight * 0.42),
    low: Math.round(layerHeight * 0.66),
  };
}

function rubber(y: number, min: number, max: number): number {
  if (y < min) return min - (min - y) / 3;
  if (y > max) return y;
  return y;
}

export type FicheSheetProps = {
  open: boolean;
  header: ReactNode;
  children: ReactNode;
  overlay?: ReactNode;
  sheetRef?: RefObject<HTMLDivElement | null>;
  /** Barre du haut de la page (fondue quand la fiche monte au cran du haut). */
  topBar?: HTMLElement | null;
  onRequestClose: () => void;
  onClosed: () => void;
  /** Cran visé (au départ de l'animation) : position du haut de la feuille en px. */
  onSnapTarget?: (snap: FicheSnap, topPx: number, layerHeight: number) => void;
};

export function FicheSheet({
  open,
  header,
  children,
  overlay,
  sheetRef: externalSheetRef,
  topBar,
  onRequestClose,
  onClosed,
  onSnapTarget,
}: FicheSheetProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const layerRef = useRef<HTMLDivElement>(null);
  const innerSheetRef = useRef<HTMLDivElement>(null);
  const sheetRef = externalSheetRef ?? innerSheetRef;
  const contentRef = useRef<HTMLDivElement>(null);
  const y = useMotionValue(typeof window !== "undefined" ? window.innerHeight : 900);
  const animRef = useRef<AnimationPlaybackControls | null>(null);
  const snapsRef = useRef({ top: 60, mid: 350, low: 560, height: 844 });
  const snapRef = useRef<FicheSnap>("mid");
  const [atTop, setAtTop] = useState(false);
  const openRef = useRef(open);
  openRef.current = open;
  const cbRef = useRef({ onRequestClose, onClosed, onSnapTarget });
  cbRef.current = { onRequestClose, onClosed, onSnapTarget };

  const measure = useCallback(() => {
    const layer = layerRef.current;
    const h = layer?.clientHeight || window.innerHeight;
    const s = ficheSnapPositions(h);
    snapsRef.current = { ...s, height: h };
    // Marge basse du contenu : la feuille peut dépasser la zone visible (hauteur réelle < --app-h) ; on garantit
    // que le dernier bloc, une fois défilé, s'arrête au moins 16 px au-dessus de la barre d'onglets.
    const sheet = sheetRef.current;
    const content = contentRef.current;
    if (layer && sheet && content) {
      const tab = document.querySelector<HTMLElement>(".tab-bar");
      const tabTop = tab ? tab.getBoundingClientRect().top - layer.getBoundingClientRect().top : h;
      const need = Math.ceil(s.top + sheet.offsetHeight - Math.min(tabTop, h) + FICHE_TAB_GAP_PX);
      content.style.setProperty("--fiche-pad-bottom", Math.max(0, need) + "px");
    }
    return snapsRef.current;
  }, [sheetRef]);

  const setSnapState = useCallback((snap: FicheSnap) => {
    snapRef.current = snap;
    setAtTop(snap === "top");
  }, []);

  const animateTo = useCallback(
    (target: number, velocity = 0, onDone?: () => void) => {
      animRef.current?.stop();
      if (reduceMotion) {
        y.jump(target);
        animRef.current = null;
        onDone?.();
        return;
      }
      animRef.current = animate(y, target, {
        ...SHEET_SPRING,
        velocity,
        onComplete: () => {
          animRef.current = null;
          onDone?.();
        },
      });
    },
    [reduceMotion, y],
  );

  const goToSnap = useCallback(
    (snap: FicheSnap, velocity = 0, haptic = false) => {
      const s = snapsRef.current;
      const changed = snap !== snapRef.current;
      setSnapState(snap);
      if (haptic && changed) void hapticTap("light");
      if (snap !== "top" && contentRef.current) contentRef.current.scrollTop = 0;
      cbRef.current.onSnapTarget?.(snap, s[snap], s.height);
      animateTo(s[snap], velocity);
    },
    [animateTo, setSnapState],
  );

  const closeSheet = useCallback(
    (velocity = 0) => {
      const s = snapsRef.current;
      animateTo(s.height + 40, Math.max(velocity, 0), () => {
        if (!openRef.current) cbRef.current.onClosed();
      });
    },
    [animateTo],
  );

  // Ouverture / fermeture pilotées par la page.
  const mountedRef = useRef(false);
  useLayoutEffect(() => {
    const s = measure();
    if (open) {
      if (!mountedRef.current) y.jump(s.height + 40);
      goToSnap("mid");
    } else if (mountedRef.current) {
      closeSheet();
    }
    mountedRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => () => animRef.current?.stop(), []);

  // Rotation / redimensionnement : recale le cran courant sans animation.
  useEffect(() => {
    const onResize = () => {
      const s = measure();
      if (openRef.current && !animRef.current) y.jump(s[snapRef.current]);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [measure, y]);

  // Barre du haut de la page : s'efface quand la feuille monte au-dessus du cran médian.
  const topBarSavedRef = useRef<{ opacity: string; transform: string; transition: string } | null>(null);
  useEffect(() => {
    if (!topBar) return undefined;
    topBarSavedRef.current = {
      opacity: topBar.style.opacity,
      transform: topBar.style.transform,
      transition: topBar.style.transition,
    };
    return () => {
      const saved = topBarSavedRef.current;
      if (saved) {
        topBar.style.opacity = saved.opacity;
        topBar.style.transform = saved.transform;
        topBar.style.transition = saved.transition;
      }
    };
  }, [topBar]);
  useMotionValueEvent(y, "change", (v) => {
    if (!topBar) return;
    const s = snapsRef.current;
    const p = v >= s.mid ? 0 : v <= s.top ? 1 : (s.mid - v) / (s.mid - s.top);
    topBar.style.transition = "none";
    topBar.style.opacity = String(1 - p);
    topBar.style.transform = p > 0 ? "translateY(" + (-8 * p).toFixed(2) + "px) scale(" + (1 - 0.04 * p).toFixed(4) + ")" : "";
    topBar.style.pointerEvents = p > 0.5 ? "none" : "";
  });

  const veilOpacity = useTransform(y, (v) => {
    const s = snapsRef.current;
    if (v >= s.mid) return 0;
    return Math.min(0.3, (0.3 * (s.mid - v)) / Math.max(1, s.mid - s.top));
  });

  // Geste tactile (passive: false pour pouvoir bloquer le défilement quand la feuille suit le doigt).
  useEffect(() => {
    const sheet = sheetRef.current;
    const content = contentRef.current;
    if (!sheet || !content) return undefined;
    let tracking = false;
    let mode: "pending" | "drag" | "scroll" = "pending";
    let startY = 0;
    let startX = 0;
    let startSheetY = 0;
    let samples: { t: number; y: number }[] = [];

    const begin = (clientX: number, clientY: number) => {
      animRef.current?.stop();
      animRef.current = null;
      tracking = true;
      mode = "pending";
      startY = clientY;
      startX = clientX;
      startSheetY = y.get();
      samples = [{ t: performance.now(), y: clientY }];
    };

    const move = (clientX: number, clientY: number, target: EventTarget | null, prevent: () => void) => {
      if (!tracking) return;
      const dy = clientY - startY;
      const dx = clientX - startX;
      const now = performance.now();
      samples.push({ t: now, y: clientY });
      if (samples.length > 6) samples.shift();
      if (mode === "pending") {
        if (dy === 0 && dx === 0) return;
        // Geste horizontal (bandeau météo, photos) : on laisse le défilement natif.
        if (Math.abs(dx) > Math.abs(dy)) {
          if (Math.abs(dx) >= DRAG_SLOP_PX) mode = "scroll";
          return;
        }
        const inContent = target instanceof Node && content.contains(target);
        const s = snapsRef.current;
        const sheetAtTop = Math.abs(startSheetY - s.top) < 2;
        const contentScrolls = inContent && sheetAtTop && (dy < 0 || content.scrollTop > 0);
        if (contentScrolls) {
          if (Math.abs(dy) >= DRAG_SLOP_PX) mode = "scroll";
          return;
        }
        // iOS : bloquer dès le premier mouvement, sinon le défilement natif démarre et ne se laisse plus annuler.
        prevent();
        if (Math.abs(dy) < DRAG_SLOP_PX) return;
        mode = "drag";
        startY = clientY;
        startSheetY = y.get();
      }
      if (mode !== "drag") return;
      prevent();
      const s = snapsRef.current;
      y.set(rubber(startSheetY + (clientY - startY), s.top, s.height));
    };

    const end = () => {
      if (!tracking) return;
      tracking = false;
      if (mode !== "drag") {
        // Simple appui : si une animation a été interrompue, on reprend vers le cran le plus proche.
        if (mode === "pending" && openRef.current) {
          const s = snapsRef.current;
          const cur = y.get();
          if (Math.abs(cur - s[snapRef.current]) > 2) goToSnap(snapRef.current);
        }
        return;
      }
      const first = samples[0];
      const last = samples[samples.length - 1];
      const dt = Math.max(1, last.t - first.t);
      const v = (last.y - first.y) / dt; // px/ms, > 0 vers le bas
      const s = snapsRef.current;
      const cur = y.get();
      const projected = cur + v * 180;
      if (projected > s.low + CLOSE_EXTRA_PX || (v > 1.1 && cur > s.mid)) {
        void hapticTap("light");
        cbRef.current.onRequestClose();
        closeSheet(v * 1000);
        return;
      }
      const order: FicheSnap[] = ["top", "mid", "low"];
      let best: FicheSnap = "mid";
      let bestD = Infinity;
      for (const k of order) {
        const d = Math.abs(projected - s[k]);
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      }
      goToSnap(best, v * 1000, true);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      begin(e.touches[0].clientX, e.touches[0].clientY);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      move(e.touches[0].clientX, e.touches[0].clientY, e.target, () => {
        if (e.cancelable) e.preventDefault();
      });
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      if (e.target instanceof Element && e.target.closest("button, a, input, textarea, select, label")) return;
      begin(e.clientX, e.clientY);
      const mm = (ev: PointerEvent) => move(ev.clientX, ev.clientY, ev.target, () => ev.preventDefault());
      const mu = () => {
        window.removeEventListener("pointermove", mm);
        window.removeEventListener("pointerup", mu);
        end();
      };
      window.addEventListener("pointermove", mm);
      window.addEventListener("pointerup", mu);
    };
    sheet.addEventListener("touchstart", onTouchStart, { passive: true });
    sheet.addEventListener("touchmove", onTouchMove, { passive: false });
    sheet.addEventListener("touchend", end);
    sheet.addEventListener("touchcancel", end);
    sheet.addEventListener("pointerdown", onPointerDown);
    return () => {
      sheet.removeEventListener("touchstart", onTouchStart);
      sheet.removeEventListener("touchmove", onTouchMove);
      sheet.removeEventListener("touchend", end);
      sheet.removeEventListener("touchcancel", end);
      sheet.removeEventListener("pointerdown", onPointerDown);
    };
  }, [closeSheet, goToSnap, sheetRef, y]);

  // Un focus (clavier iOS) peut faire défiler les conteneurs masqués : on les garde calés à 0.
  useEffect(() => {
    const els = [layerRef.current, sheetRef.current].filter((e): e is HTMLDivElement => e != null);
    const reset = (e: Event) => {
      const t = e.currentTarget as HTMLElement;
      if (t.scrollTop !== 0) t.scrollTop = 0;
    };
    for (const e of els) e.addEventListener("scroll", reset);
    return () => {
      for (const e of els) e.removeEventListener("scroll", reset);
    };
  }, [sheetRef]);

  // Clavier : un champ de la fiche prend le focus → cran du haut, puis le champ est amené à l'écran.
  useEffect(() => {
    const content = contentRef.current;
    if (!content) return undefined;
    let timer = 0;
    const reveal = (el: Element | null) => {
      if (!(el instanceof HTMLElement) || !content.contains(el)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        // Défilement du seul contenu (scrollIntoView ferait aussi défiler les conteneurs masqués).
        const cr = content.getBoundingClientRect();
        const er = el.getBoundingClientRect();
        const visibleBottom = Math.min(cr.bottom, window.innerHeight - keyboardHeight());
        const target = cr.top + Math.max(80, (visibleBottom - cr.top) * 0.4);
        const delta = er.top - target;
        if (Math.abs(delta) > 4) {
          content.scrollTo({ top: content.scrollTop + delta, behavior: reduceMotion ? "auto" : "smooth" });
        }
      }, 320);
    };
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target;
      if (!(t instanceof HTMLElement)) return;
      if (!t.matches("input, textarea, [contenteditable='true']")) return;
      if ((t as HTMLInputElement).type === "file") return;
      if (snapRef.current !== "top") goToSnap("top");
      reveal(t);
    };
    content.addEventListener("focusin", onFocusIn);
    const off = onKeyboardChange((h) => {
      if (h > 0) reveal(document.activeElement);
    });
    return () => {
      window.clearTimeout(timer);
      content.removeEventListener("focusin", onFocusIn);
      off();
    };
  }, [goToSnap, reduceMotion]);

  return (
    <div ref={layerRef} className="fiche-sheet-layer">
      <motion.div className="fiche-sheet-veil" style={{ opacity: veilOpacity }} aria-hidden />
      <motion.div
        ref={sheetRef}
        className="fiche-sheet chantier-fiche-sheet"
        style={{ y }}
        role="dialog"
        aria-modal={false}
      >
        <div className="fiche-sheet__header">
          <div className="fiche-sheet__grabber" aria-hidden>
            <span />
          </div>
          {header}
        </div>
        <div
          ref={contentRef}
          className={"fiche-sheet__content" + (atTop ? " fiche-sheet__content--scroll" : "")}
        >
          {children}
        </div>
        {overlay}
      </motion.div>
    </div>
  );
}
