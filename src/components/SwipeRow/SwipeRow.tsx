import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Check, Phone } from "lucide-react";
import { hapticTap } from "../ClientFiche/haptics";
import "./SwipeRow.css";

const GESTURE_DECISION_PX = 8;
const HORIZONTAL_BIAS = 1.2;
const ACTION_WIDTH_PX = 80;
const PARTIAL_OPEN_PX = 40;
const FULL_OPEN_FRACTION = 0.6;
const ELASTIC_FACTOR = 0.3;
const SETTLE_MS = 350;
const COLLAPSE_MS = 300;
const SETTLE_EASING = "cubic-bezier(0.32, 0.72, 0, 1)";

type GestureMode = "none" | "undecided" | "horizontal" | "vertical";
type OpenMode = "closed" | "call" | "recall";

type SwipeRowProps = {
  phone: string;
  onRecalled?: () => void;
  children: ReactNode;
};

function normalizeTel(phone: string): string {
  const compact = phone.replace(/\s+/g, "").replace(/[^\d+]/g, "");
  return compact || phone.replace(/\s/g, "");
}

function elasticOffset(raw: number): number {
  const sign = Math.sign(raw) || 1;
  const abs = Math.abs(raw);
  if (abs <= ACTION_WIDTH_PX) return raw;
  return sign * (ACTION_WIDTH_PX + (abs - ACTION_WIDTH_PX) * ELASTIC_FACTOR);
}

type OpenRegistry = { id: string; close: () => void };

let openRowRef: OpenRegistry | null = null;

function claimOpenRow(entry: OpenRegistry) {
  if (openRowRef && openRowRef.id !== entry.id) {
    openRowRef.close();
  }
  openRowRef = entry;
}

function releaseOpenRow(id: string) {
  if (openRowRef?.id === id) openRowRef = null;
}

export function SwipeRow({ phone, onRecalled, children }: SwipeRowProps) {
  const rowId = useId();
  const rowRef = useRef<HTMLLIElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const widthRef = useRef(0);
  const offsetRef = useRef(0);
  const gestureRef = useRef({
    mode: "none" as GestureMode,
    pointerId: -1,
    startX: 0,
    startY: 0,
    hapticFullLeft: false,
    hapticFullRight: false,
  });

  const [offsetX, setOffsetX] = useState(0);
  const [openMode, setOpenMode] = useState<OpenMode>("closed");
  const [settling, setSettling] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [fullStretch, setFullStretch] = useState<"none" | "call" | "recall">(
    "none",
  );
  const [collapsing, setCollapsing] = useState(false);
  const [rowHeight, setRowHeight] = useState<number | null>(null);

  const measureWidth = useCallback(() => {
    const el = rowRef.current;
    if (!el) return;
    widthRef.current = el.getBoundingClientRect().width;
  }, []);

  useLayoutEffect(() => {
    measureWidth();
    window.addEventListener("resize", measureWidth);
    return () => window.removeEventListener("resize", measureWidth);
  }, [measureWidth]);

  const paintOffset = useCallback((x: number, animate: boolean) => {
    const elastic = elasticOffset(x);
    offsetRef.current = elastic;
    setOffsetX(elastic);
    setDragging(!animate);
    setSettling(animate);
    const surface = surfaceRef.current;
    if (surface) {
      surface.style.transform = `translate3d(${elastic}px, 0, 0)`;
      surface.style.transition = animate
        ? `transform ${SETTLE_MS}ms ${SETTLE_EASING}`
        : "none";
    }

    const width = widthRef.current;
    const g = gestureRef.current;
    if (width > 0 && g.mode === "horizontal") {
      if (elastic <= -width * FULL_OPEN_FRACTION && !g.hapticFullLeft) {
        g.hapticFullLeft = true;
        setFullStretch("recall");
        void hapticTap("select");
      }
      if (elastic >= width * FULL_OPEN_FRACTION && !g.hapticFullRight) {
        g.hapticFullRight = true;
        setFullStretch("call");
        void hapticTap("select");
      }
    }
  }, []);

  const closeAnimated = useCallback(() => {
    paintOffset(0, true);
    setOpenMode("closed");
    setFullStretch("none");
    releaseOpenRow(rowId);
    gestureRef.current.hapticFullLeft = false;
    gestureRef.current.hapticFullRight = false;
  }, [paintOffset, rowId]);

  useEffect(() => {
    return () => {
      if (openRowRef?.id === rowId) openRowRef = null;
    };
  }, [rowId]);

  useEffect(() => {
    if (openMode === "closed") return;

    const onScroll = () => closeAnimated();
    const onDocPointerDown = (e: PointerEvent) => {
      const row = rowRef.current;
      if (!row) return;
      if (row.contains(e.target as Node)) return;
      closeAnimated();
    };

    window.addEventListener("scroll", onScroll, true);
    document.addEventListener("pointerdown", onDocPointerDown, true);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("pointerdown", onDocPointerDown, true);
    };
  }, [closeAnimated, openMode]);

  const snapTo = (x: number, mode: OpenMode) => {
    paintOffset(x, true);
    setOpenMode(mode);
    if (mode !== "closed") {
      claimOpenRow({ id: rowId, close: closeAnimated });
    } else {
      releaseOpenRow(rowId);
    }
  };

  const runCall = (fromFull: boolean) => {
    if (fromFull) paintOffset(0, true);
    else closeAnimated();
    const tel = normalizeTel(phone);
    if (tel) {
      window.setTimeout(
        () => {
          window.location.href = `tel:${tel}`;
        },
        fromFull ? SETTLE_MS : SETTLE_MS,
      );
    }
    setOpenMode("closed");
    releaseOpenRow(rowId);
  };

  const runRecall = () => {
    const row = rowRef.current;
    if (!row) {
      onRecalled?.();
      return;
    }
    const h = row.getBoundingClientRect().height;
    setRowHeight(h);
    setCollapsing(true);
    setFullStretch("recall");
    paintOffset(-widthRef.current, true);

    window.setTimeout(() => {
      setRowHeight(0);
      window.setTimeout(() => {
        onRecalled?.();
        releaseOpenRow(rowId);
      }, COLLAPSE_MS);
    }, SETTLE_MS);
  };

  const onSurfacePointerDown = (e: React.PointerEvent) => {
    if (collapsing) return;
    if ((e.target as HTMLElement).closest(".recall-info")) return;
    if (openMode !== "closed") {
      if ((e.target as HTMLElement).closest(".swipe-row__action")) return;
      closeAnimated();
      return;
    }

    measureWidth();
    gestureRef.current = {
      mode: "undecided",
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      hapticFullLeft: false,
      hapticFullRight: false,
    };
    setFullStretch("none");
    surfaceRef.current?.setPointerCapture(e.pointerId);
  };

  const onSurfacePointerMove = (e: React.PointerEvent) => {
    const g = gestureRef.current;
    if (g.mode === "none" || e.pointerId !== g.pointerId) return;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;

    if (g.mode === "undecided") {
      if (
        Math.abs(dx) < GESTURE_DECISION_PX &&
        Math.abs(dy) < GESTURE_DECISION_PX
      ) {
        return;
      }
      if (Math.abs(dx) > Math.abs(dy) * HORIZONTAL_BIAS) {
        g.mode = "horizontal";
        claimOpenRow({ id: rowId, close: closeAnimated });
      } else {
        g.mode = "vertical";
        try {
          surfaceRef.current?.releasePointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        gestureRef.current.mode = "none";
        return;
      }
    }

    if (g.mode !== "horizontal") return;
    e.preventDefault();
    paintOffset(dx, false);
  };

  const onSurfacePointerUp = (e: React.PointerEvent) => {
    const g = gestureRef.current;
    if (e.pointerId !== g.pointerId) return;

    try {
      surfaceRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }

    if (g.mode !== "horizontal") {
      gestureRef.current.mode = "none";
      return;
    }

    const width = widthRef.current;
    const x = offsetRef.current;
    const full = width * FULL_OPEN_FRACTION;

    if (x <= -full) {
      runRecall();
    } else if (x >= full) {
      runCall(true);
    } else if (x <= -PARTIAL_OPEN_PX) {
      snapTo(-ACTION_WIDTH_PX, "recall");
    } else if (x >= PARTIAL_OPEN_PX) {
      snapTo(ACTION_WIDTH_PX, "call");
    } else {
      snapTo(0, "closed");
    }

    gestureRef.current.mode = "none";
    setDragging(false);
    setFullStretch("none");
    gestureRef.current.hapticFullLeft = false;
    gestureRef.current.hapticFullRight = false;
  };

  const onActionCall = (e: React.PointerEvent) => {
    e.stopPropagation();
    runCall(false);
  };

  const onActionRecall = (e: React.PointerEvent) => {
    e.stopPropagation();
    runRecall();
  };

  return (
    <li
      ref={rowRef}
      className={`swipe-row${collapsing ? " swipe-row--collapsing" : ""}`}
      style={rowHeight !== null ? { height: rowHeight } : undefined}
    >
      <div className="swipe-row__viewport">
        <button
          type="button"
          className={`swipe-row__action swipe-row__action--call${
            fullStretch === "call" ? " swipe-row__action--full" : ""
          }`}
          aria-label="Appeler"
          onPointerUp={onActionCall}
        >
          <span className="swipe-row__action-icon">
            <Phone size={20} strokeWidth={2.2} />
          </span>
          Appeler
        </button>

        <button
          type="button"
          className={`swipe-row__action swipe-row__action--recall${
            fullStretch === "recall" ? " swipe-row__action--full" : ""
          }`}
          aria-label="Marquer comme rappelé"
          onPointerUp={onActionRecall}
        >
          <span className="swipe-row__action-icon">
            <Check size={20} strokeWidth={2.5} />
          </span>
          Rappelé
        </button>

        <div
          ref={surfaceRef}
          className={`swipe-row__surface${
            dragging ? " swipe-row__surface--horizontal" : ""
          }${settling ? " swipe-row__surface--settle" : ""}`}
          style={{ transform: `translate3d(${offsetX}px, 0, 0)` }}
          onPointerDown={onSurfacePointerDown}
          onPointerMove={onSurfacePointerMove}
          onPointerUp={onSurfacePointerUp}
          onPointerCancel={onSurfacePointerUp}
        >
          {children}
        </div>
      </div>
    </li>
  );
}

export default SwipeRow;