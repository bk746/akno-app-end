/* VERROUILLÉ — validé sur iPhone par Keryan le 29/11/2026 (en-tête « À rappeler » mis à jour ce jour). Ne pas modifier sans son accord explicite. */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type RefObject,
} from "react";
import { animate } from "motion/react";

/**
 * Ressort de calage après un lâcher : reprend la vitesse du doigt.
 * zeta ≈ 0.8 : quasi aucun dépassement quand on lâche sans vitesse,
 * rebond net et proportionnel à la vitesse d'un flick, arrêt en ~0,4 s.
 */
const SNAP_SPRING = {
  type: "spring",
  stiffness: 420,
  damping: 32,
  mass: 1,
  restDelta: 0.5,
  restSpeed: 5,
} as const;
/** Vitesse max transmise au ressort au lâcher (px/s). */
const SNAP_VELOCITY_MAX = 4500;
/** Dépassement max autorisé au-delà des crans extrêmes pendant le rebond (px). */
const SNAP_OVERSHOOT_MAX = 40;
const NO_TRANSITION = { sheet: "none", veil: "none", bar: "none" } as const;
const VELOCITY_WINDOW_MS = 80;
const VELOCITY_PROJECTION_MS = 200;
const GESTURE_SLOP = 6;
const HIGH_SNAP_TOLERANCE = 2;
const TOP_OVERSCROLL_MAX = 8;
const TOP_OVERSCROLL_RESISTANCE = 60;
const CSS_LOW_TOP = 0.65;
const SPRING = { type: "spring", stiffness: 320, damping: 34 } as const;
const DISMISS_THRESHOLD_PX = 60;

type GestureMode = "idle" | "pending" | "sheet" | "scroll";

type SnapLimits = {
  minY: number;
  midY: number;
  maxY: number;
};

type InitialSnap = "bottom" | "mid" | "top";

function initialSnapIndex(snap: InitialSnap | undefined): number {
  if (snap === "top") return 0;
  if (snap === "mid") return 1;
  return 2;
}

type UseSheetGestureArgs = {
  sheetRef: RefObject<HTMLDivElement | null>;
  veilRef: RefObject<HTMLDivElement | null>;
  contentRef: RefObject<HTMLDivElement | null>;
  topBarRef: RefObject<HTMLElement | null>;
  /** Fraction de l'écran du bord haut en position basse (défaut : 0.65). */
  openTop?: number;
  /** Monte depuis le bas au montage avec un spring. */
  animateIn?: boolean;
  /** Cran initial au montage (défaut : bas, inchangé pour l’existant). */
  initialSnap?: InitialSnap;
  /** true : redescend à 100 % avec un spring puis appelle onDismiss. */
  closing?: boolean;
  /** Appelée une fois la feuille sortie (glisser vers le bas ou closing). */
  onDismiss?: () => void;
};

function readSafeAreaInsetTop(): number {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;top:0;left:0;padding-top:env(safe-area-inset-top);visibility:hidden;pointer-events:none;";
  document.body.appendChild(probe);
  const top = parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  return top;
}

function readSheetCssTopPx(sheet: HTMLElement, layoutHeight: number): number {
  const topPx = parseFloat(getComputedStyle(sheet).top);
  if (Number.isFinite(topPx)) return topPx;
  return layoutHeight * CSS_LOW_TOP;
}

function readHighSnapTopInRoot(
  root: HTMLElement,
  topBar: HTMLElement | null,
): number {
  const rootRect = root.getBoundingClientRect();
  const header =
    topBar?.closest("header.top-bar") ??
    topBar?.closest<HTMLElement>(".top-bar") ??
    topBar;
  if (header) {
    const headerRect = header.getBoundingClientRect();
    return Math.max(0, headerRect.bottom - rootRect.top);
  }
  return Math.max(0, readSafeAreaInsetTop() + 12 - rootRect.top);
}

function withRubberBand(y: number, minY: number, maxY: number): number {
  if (y > maxY) return maxY + (y - maxY) / 3;
  if (y < minY) {
    const pull = minY - y;
    const offset =
      TOP_OVERSCROLL_MAX *
      (1 - 1 / (pull / TOP_OVERSCROLL_RESISTANCE + 1));
    return minY - offset;
  }
  return y;
}

function computeVeilOpacity(y: number, midY: number, minY: number): number {
  if (y >= midY) return 0;
  const span = midY - minY;
  if (span === 0) return y <= minY ? 0.4 : 0;
  return Math.min(0.4, 0.4 * ((midY - y) / span));
}

function computeBarProgress(y: number, midY: number, minY: number): number {
  if (y >= midY) return 0;
  if (y <= minY) return 1;
  const span = midY - minY;
  if (span === 0) return 0;
  return (midY - y) / span;
}

function readTranslateYFromTransform(transform: string): number | null {
  if (!transform || transform === "none") return 0;
  const match3d = transform.match(/^matrix3d\((.+)\)$/);
  if (match3d) {
    const parts = match3d[1].split(",").map((v) => parseFloat(v.trim()));
    return Number.isFinite(parts[13]) ? parts[13] : null;
  }
  const match2d = transform.match(/^matrix\((.+)\)$/);
  if (match2d) {
    const parts = match2d[1].split(",").map((v) => parseFloat(v.trim()));
    return Number.isFinite(parts[5]) ? parts[5] : null;
  }
  return null;
}

function nearestSnapIndex(y: number, positions: [number, number, number]): number {
  let index = 0;
  let best = Infinity;
  positions.forEach((p, i) => {
    const d = Math.abs(y - p);
    if (d < best) {
      best = d;
      index = i;
    }
  });
  return index;
}

export function useSheetGesture({
  sheetRef,
  veilRef,
  contentRef,
  topBarRef,
  openTop,
  animateIn,
  initialSnap,
  closing,
  onDismiss,
}: UseSheetGestureArgs) {
  const startingSnapIndex =
    initialSnap === undefined ? 2 : initialSnapIndex(initialSnap);
  const introRef = useRef(false);
  const dismissingRef = useRef(false);
  const springRef = useRef<{ stop: () => void } | null>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const dismissEnabled = openTop !== undefined && onDismiss !== undefined;
  const dismissEnabledRef = useRef(dismissEnabled);
  dismissEnabledRef.current = dismissEnabled;
  const limitsRef = useRef<SnapLimits>({ minY: 0, midY: 0, maxY: 0 });
  const translateRef = useRef(0);
  const snapIndexRef = useRef(startingSnapIndex);
  const snapTargetIndexRef = useRef(startingSnapIndex);
  const modeRef = useRef<GestureMode>("idle");
  const gestureRef = useRef({
    pointerId: -1,
    startY: 0,
    startTranslate: 0,
    startScrollTop: 0,
    lastPointerY: 0,
    fromGrabber: false,
    samples: [] as { y: number; t: number }[],
  });
  const reducedMotionRef = useRef(false);
  const pendingYRef = useRef<number | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const listScrollResetRafRef = useRef<number | null>(null);
  /** Appelé quand le ressort de calage en cours se termine (reset du scroll). */
  const snapDoneRef = useRef<(() => void) | null>(null);
  const listAtTopRef = useRef(true);

  const snapPositions = useCallback((): [number, number, number] => {
    const { minY, midY, maxY } = limitsRef.current;
    return [minY, midY, maxY];
  }, []);

  const paintMotionFrame = useCallback(
    (
      y: number,
      transitions: { sheet: string; veil: string; bar: string },
    ) => {
      const sheet = sheetRef.current;
      const veil = veilRef.current;
      const bar = topBarRef.current;
      const { midY, minY } = limitsRef.current;

      if (sheet) {
        sheet.style.transform = `translate3d(0, ${y}px, 0)`;
        sheet.style.transition = transitions.sheet;
      }
      if (veil) {
        veil.style.opacity = String(computeVeilOpacity(y, midY, minY));
        veil.style.transition = transitions.veil;
      }
      if (bar) {
        const p = computeBarProgress(y, midY, minY);
        bar.style.opacity = String(1 - p);
        bar.style.transform = `translateY(${-8 * p}px) scale(${1 - 0.04 * p})`;
        bar.style.transition = transitions.bar;
        bar.style.pointerEvents = p >= 1 ? "none" : "";
      }
    },
    [sheetRef, topBarRef, veilRef],
  );

  const cancelScheduledFrame = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    pendingYRef.current = null;
  }, []);

  const scheduleMotionFrame = useCallback(
    (y: number) => {
      pendingYRef.current = y;
      if (rafIdRef.current !== null) return;
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        const nextY = pendingYRef.current;
        if (nextY === null) return;
        pendingYRef.current = null;
        paintMotionFrame(nextY, {
          sheet: "none",
          veil: "none",
          bar: "none",
        });
      });
    },
    [paintMotionFrame],
  );

  const applyContentLock = useCallback(() => {
    contentRef.current?.classList.toggle(
      "sheet-content--locked",
      snapTargetIndexRef.current !== 0,
    );
  }, [contentRef]);

  const setSnapTarget = useCallback(
    (y: number) => {
      snapTargetIndexRef.current = nearestSnapIndex(y, snapPositions());
      snapIndexRef.current = snapTargetIndexRef.current;
      applyContentLock();
    },
    [applyContentLock, snapPositions],
  );

  const isHighSnapTarget = useCallback(
    () => snapTargetIndexRef.current === 0,
    [],
  );

  const setSheetMotionUi = useCallback(
    (dragging: boolean, animating: boolean) => {
      const sheet = sheetRef.current;
      const veil = veilRef.current;
      if (!sheet) return;
      sheet.classList.toggle("sheet--dragging", dragging);
      sheet.classList.toggle("sheet--animating", animating);
      veil?.classList.toggle("sheet-veil--animating", animating);
    },
    [sheetRef, veilRef],
  );

  const clearSnapAnimation = useCallback(() => {
    setSheetMotionUi(false, false);
  }, [setSheetMotionUi]);

  const cancelPendingListScrollReset = useCallback(() => {
    if (listScrollResetRafRef.current !== null) {
      cancelAnimationFrame(listScrollResetRafRef.current);
      listScrollResetRafRef.current = null;
    }
  }, []);

  const resetListScrollIfIdle = useCallback(() => {
    if (modeRef.current !== "idle") return;
    contentRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }, [contentRef]);

  const snapTo = useCallback(
    (y: number, velocityPxPerMs = 0) => {
      springRef.current?.stop();
      springRef.current = null;
      snapDoneRef.current = null;
      cancelPendingListScrollReset();
      clearSnapAnimation();

      const from = translateRef.current;
      const { minY, maxY } = limitsRef.current;
      const toLow = Math.abs(y - maxY) <= HIGH_SNAP_TOLERANCE;
      setSnapTarget(y);

      const settle = () => {
        translateRef.current = y;
        paintMotionFrame(y, NO_TRANSITION);
        clearSnapAnimation();
        if (toLow) {
          cancelPendingListScrollReset();
          listScrollResetRafRef.current = requestAnimationFrame(() => {
            listScrollResetRafRef.current = null;
            resetListScrollIfIdle();
          });
        }
      };

      if (
        reducedMotionRef.current ||
        (Math.abs(from - y) < 0.5 && velocityPxPerMs === 0)
      ) {
        settle();
        return;
      }

      // Repart de la position réellement affichée, sans transition CSS.
      paintMotionFrame(from, NO_TRANSITION);
      setSheetMotionUi(false, true);

      const velocity = Math.max(
        -SNAP_VELOCITY_MAX,
        Math.min(SNAP_VELOCITY_MAX, velocityPxPerMs * 1000),
      );

      let finished = false;
      snapDoneRef.current = () => {
        if (finished) return;
        finished = true;
        snapDoneRef.current = null;
        springRef.current = null;
        settle();
      };

      springRef.current = animate(from, y, {
        ...SNAP_SPRING,
        velocity,
        onUpdate: (value) => {
          if (finished) return;
          const next = Math.max(
            minY - SNAP_OVERSHOOT_MAX,
            Math.min(maxY + SNAP_OVERSHOOT_MAX, value),
          );
          translateRef.current = next;
          paintMotionFrame(next, NO_TRANSITION);
        },
        onComplete: () => {
          snapDoneRef.current?.();
        },
      });
    },
    [
      cancelPendingListScrollReset,
      clearSnapAnimation,
      paintMotionFrame,
      resetListScrollIfIdle,
      setSheetMotionUi,
      setSnapTarget,
    ],
  );

  const measureLimits = useCallback(() => {
    const sheet = sheetRef.current;
    const root = sheet?.parentElement;
    if (!root || !sheet) return;
    const rootRect = root.getBoundingClientRect();
    if (rootRect.height < 80) return;

    const cssTop = readSheetCssTopPx(sheet, rootRect.height);
    const lowFrac = openTop ?? CSS_LOW_TOP;
    const lowTop = rootRect.height * lowFrac;
    const midTop = rootRect.height * 0.2;
    const highTop = readHighSnapTopInRoot(root, topBarRef.current);
    limitsRef.current = {
      minY: highTop - cssTop,
      midY: midTop - cssTop,
      maxY: lowTop - cssTop,
    };
    if (modeRef.current === "sheet") return;
    if (introRef.current || dismissingRef.current) return;
    // Ressort de calage en cours : ne pas le court-circuiter.
    if (springRef.current && snapDoneRef.current) return;
    const y = snapPositions()[snapIndexRef.current];
    translateRef.current = y;
    setSnapTarget(y);
    paintMotionFrame(y, { sheet: "none", veil: "none", bar: "none" });
  }, [
    openTop,
    paintMotionFrame,
    setSnapTarget,
    sheetRef,
    snapPositions,
    topBarRef,
  ]);

  const readClosedY = useCallback(() => {
    const sheet = sheetRef.current;
    const root = sheet?.parentElement;
    if (!root || !sheet) return 0;
    const height = root.getBoundingClientRect().height;
    const cssTop = readSheetCssTopPx(sheet, height);
    return height - cssTop;
  }, [sheetRef]);

  const runSpring = useCallback(
    (from: number, to: number, onDone: () => void) => {
      springRef.current?.stop();
      snapDoneRef.current = null;
      if (reducedMotionRef.current) {
        translateRef.current = to;
        paintMotionFrame(to, { sheet: "none", veil: "none", bar: "none" });
        onDone();
        return;
      }
      springRef.current = animate(from, to, {
        ...SPRING,
        onUpdate: (y) => {
          translateRef.current = y;
          paintMotionFrame(y, { sheet: "none", veil: "none", bar: "none" });
        },
        onComplete: () => {
          springRef.current = null;
          onDone();
        },
      });
    },
    [paintMotionFrame],
  );

  const startDismiss = useCallback(() => {
    if (dismissingRef.current) return;
    dismissingRef.current = true;
    introRef.current = false;
    cancelScheduledFrame();
    clearSnapAnimation();
    runSpring(translateRef.current, readClosedY(), () => {
      onDismissRef.current?.();
    });
  }, [cancelScheduledFrame, clearSnapAnimation, readClosedY, runSpring]);

  useEffect(() => {
    if (closing) startDismiss();
  }, [closing, startDismiss]);

  const freezeAnimatedPosition = useCallback(() => {
    const sheet = sheetRef.current;
    if (!sheet?.classList.contains("sheet--animating")) return;
    springRef.current?.stop();
    springRef.current = null;
    snapDoneRef.current = null;
    cancelPendingListScrollReset();
    const y = readTranslateYFromTransform(getComputedStyle(sheet).transform);
    if (y !== null) {
      translateRef.current = y;
      paintMotionFrame(y, NO_TRANSITION);
      setSnapTarget(y);
    }
    clearSnapAnimation();
  }, [
    cancelPendingListScrollReset,
    clearSnapAnimation,
    paintMotionFrame,
    setSnapTarget,
    sheetRef,
  ]);

  const beginSheetMode = useCallback(
    (e: PointerEvent) => {
      cancelScheduledFrame();
      if (snapDoneRef.current) {
        springRef.current?.stop();
        springRef.current = null;
        snapDoneRef.current = null;
        cancelPendingListScrollReset();
      }
      const sheet = sheetRef.current;
      const veil = veilRef.current;
      sheet?.classList.remove("sheet--animating");
      veil?.classList.remove("sheet-veil--animating");
      setSheetMotionUi(true, false);
      sheet?.style.setProperty("transition", "none");
      veil?.style.setProperty("transition", "none");
      topBarRef.current?.style.setProperty("transition", "none");
      try {
        sheet?.setPointerCapture(e.pointerId);
      } catch {
        /* capture may fail on some targets */
      }
    },
    [cancelScheduledFrame, setSheetMotionUi, sheetRef, topBarRef, veilRef],
  );

  const moveSheet = useCallback(
    (clientY: number) => {
      const g = gestureRef.current;
      const dy = clientY - g.startY;
      const raw = g.startTranslate + dy;
      const { minY, maxY } = limitsRef.current;
      const y = withRubberBand(raw, minY, maxY);
      translateRef.current = y;
      scheduleMotionFrame(y);

      const now = performance.now();
      const samples = g.samples.filter((s) => now - s.t < VELOCITY_WINDOW_MS * 2);
      samples.push({ y: clientY, t: now });
      g.samples = samples;
    },
    [scheduleMotionFrame],
  );

  const finishSheet = useCallback(() => {
    cancelScheduledFrame();

    const releaseY = translateRef.current;
    paintMotionFrame(releaseY, {
      sheet: "none",
      veil: "none",
      bar: "none",
    });
    const sheet = sheetRef.current;
    if (sheet) void sheet.offsetHeight;

    const positions = snapPositions();
    const now = performance.now();
    const recent = gestureRef.current.samples.filter(
      (s) => now - s.t <= VELOCITY_WINDOW_MS,
    );
    let velocity = 0;
    if (recent.length >= 2) {
      const first = recent[0];
      const last = recent[recent.length - 1];
      const dt = last.t - first.t;
      if (dt > 0) velocity = (last.y - first.y) / dt;
    }

    const projectedY = translateRef.current + velocity * VELOCITY_PROJECTION_MS;
    if (
      dismissEnabledRef.current &&
      projectedY > limitsRef.current.maxY + DISMISS_THRESHOLD_PX
    ) {
      startDismiss();
      return;
    }
    const target = positions[nearestSnapIndex(projectedY, positions)];

    snapTo(target, velocity);
  }, [
    cancelScheduledFrame,
    paintMotionFrame,
    sheetRef,
    snapPositions,
    snapTo,
    startDismiss,
  ]);

  useEffect(() => {
    reducedMotionRef.current = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => {
      reducedMotionRef.current = mq.matches;
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useLayoutEffect(() => {
    if (!animateIn) return undefined;
    measureLimits();
    const to = limitsRef.current.maxY;
    const from = readClosedY();
    introRef.current = true;
    translateRef.current = from;
    paintMotionFrame(from, { sheet: "none", veil: "none", bar: "none" });
    runSpring(from, to, () => {
      introRef.current = false;
      setSnapTarget(to);
    });
    return () => {
      springRef.current?.stop();
      springRef.current = null;
      introRef.current = false;
    };
    // montage uniquement
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    measureLimits();
    window.addEventListener("resize", measureLimits);
    const root = sheetRef.current?.parentElement;
    const observer =
      root && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => measureLimits())
        : null;
    if (root && observer) observer.observe(root);
    return () => {
      window.removeEventListener("resize", measureLimits);
      observer?.disconnect();
    };
  }, [measureLimits, sheetRef]);

  useEffect(() => {
    const sheet = sheetRef.current;
    const content = contentRef.current;
    if (!sheet || !content) return;

    const resetOngoingGesture = () => {
      const mode = modeRef.current;
      if (mode === "sheet") {
        cancelScheduledFrame();
        try {
          sheet.releasePointerCapture(gestureRef.current.pointerId);
        } catch {
          /* already released */
        }
        sheet.classList.remove("sheet--dragging");
      }
      modeRef.current = "idle";
    };

    const startGestureTracking = (e: PointerEvent) => {
      gestureRef.current = {
        pointerId: e.pointerId,
        startY: e.clientY,
        startTranslate: translateRef.current,
        startScrollTop: content.scrollTop,
        lastPointerY: e.clientY,
        fromGrabber: !content.contains(e.target as Node),
        samples: [],
      };
    };

    const onPointerDown = (e: PointerEvent) => {
      if (dismissingRef.current) return;
      if (introRef.current) {
        springRef.current?.stop();
        springRef.current = null;
        introRef.current = false;
        setSnapTarget(translateRef.current);
      }
      if (modeRef.current !== "idle") {
        resetOngoingGesture();
      }

      const animatingToHigh =
        sheet.classList.contains("sheet--animating") &&
        snapTargetIndexRef.current === 0;
      const startScrollWhileAnimatingToHigh =
        animatingToHigh && content.contains(e.target as Node);

      if (startScrollWhileAnimatingToHigh) {
        modeRef.current = "scroll";
        startGestureTracking(e);
        return;
      }

      freezeAnimatedPosition();
      modeRef.current = "pending";
      startGestureTracking(e);
    };

    const onPointerMove = (e: PointerEvent) => {
      const mode = modeRef.current;
      if (mode === "idle") return;
      if (e.pointerId !== gestureRef.current.pointerId) return;

      const clientY = e.clientY;
      const g = gestureRef.current;
      const highSnapTarget = isHighSnapTarget();

      if (mode === "pending") {
        const dy = clientY - g.startY;
        if (Math.abs(dy) <= GESTURE_SLOP) return;

        const sheetDrag =
          g.fromGrabber ||
          !highSnapTarget ||
          (listAtTopRef.current && dy > 0);

        if (!sheetDrag) {
          modeRef.current = "scroll";
          g.lastPointerY = clientY;
          return;
        }

        modeRef.current = "sheet";
        beginSheetMode(e);
        e.preventDefault();
        moveSheet(clientY);
        return;
      }

      if (mode === "scroll") {
        if (!highSnapTarget || !listAtTopRef.current) return;

        const dy = clientY - g.lastPointerY;
        g.lastPointerY = clientY;
        if (dy > 0) {
          modeRef.current = "sheet";
          g.startY = clientY;
          g.startTranslate = translateRef.current;
          g.samples = [{ y: clientY, t: performance.now() }];
          beginSheetMode(e);
          e.preventDefault();
          moveSheet(clientY);
        }
        return;
      }

      if (mode === "sheet") {
        e.preventDefault();
        g.lastPointerY = clientY;
        moveSheet(clientY);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerId !== gestureRef.current.pointerId) return;

      const wasSheet = modeRef.current === "sheet";
      if (wasSheet) {
        try {
          sheet.releasePointerCapture(e.pointerId);
        } catch {
          /* already released */
        }
        finishSheet();
      }

      modeRef.current = "idle";
    };

    const onPointerCancel = (e: PointerEvent) => {
      if (e.pointerId !== gestureRef.current.pointerId) return;

      const mode = modeRef.current;
      if (mode === "pending" || mode === "scroll") {
        modeRef.current = "idle";
        return;
      }

      if (mode === "sheet") {
        try {
          sheet.releasePointerCapture(e.pointerId);
        } catch {
          /* already released */
        }
        finishSheet();
        modeRef.current = "idle";
      }
    };

    const headerEl = sheet.querySelector<HTMLElement>(".sheet-header");

    const onListScroll = () => {
      const atTop = content.scrollTop <= 1;
      listAtTopRef.current = atTop;
      headerEl?.classList.toggle("sheet-header--elevated", !atTop);
    };

    sheet.addEventListener("pointerdown", onPointerDown, { passive: true });
    sheet.addEventListener("pointermove", onPointerMove, { passive: false });
    sheet.addEventListener("pointerup", onPointerUp, { passive: true });
    sheet.addEventListener("pointercancel", onPointerCancel, { passive: true });
    content.addEventListener("scroll", onListScroll, { passive: true });
    onListScroll();

    return () => {
      cancelScheduledFrame();
      cancelPendingListScrollReset();
      if (snapDoneRef.current) {
        springRef.current?.stop();
        springRef.current = null;
        snapDoneRef.current = null;
      }
      sheet.removeEventListener("pointerdown", onPointerDown);
      sheet.removeEventListener("pointermove", onPointerMove);
      sheet.removeEventListener("pointerup", onPointerUp);
      sheet.removeEventListener("pointercancel", onPointerCancel);
      content.removeEventListener("scroll", onListScroll);
      headerEl?.classList.remove("sheet-header--elevated");
    };
  }, [
    beginSheetMode,
    cancelPendingListScrollReset,
    cancelScheduledFrame,
    contentRef,
    finishSheet,
    freezeAnimatedPosition,
    isHighSnapTarget,
    moveSheet,
    sheetRef,
  ]);
}