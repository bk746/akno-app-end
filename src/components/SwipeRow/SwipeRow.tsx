import {
  useCallback,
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
const DISMISS_FRACTION = 0.4;
const SETTLE_MS = 300;
const COLLAPSE_MS = 250;
const SETTLE_EASING = "cubic-bezier(0.32, 0.72, 0, 1)";

type GestureMode = "none" | "undecided" | "horizontal" | "vertical";

type SwipeRowProps = {
  phone: string;
  onRecalled?: () => void;
  children: ReactNode;
};

function normalizeTel(phone: string): string {
  const compact = phone.replace(/\s+/g, "").replace(/[^\d+]/g, "");
  return compact || phone.replace(/\s/g, "");
}

export function SwipeRow({ phone, onRecalled, children }: SwipeRowProps) {
  const rowRef = useRef<HTMLLIElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const widthRef = useRef(0);
  const offsetRef = useRef(0);
  const gestureRef = useRef({
    mode: "none" as GestureMode,
    pointerId: -1,
    startX: 0,
    startY: 0,
    crossedLeft: false,
    crossedRight: false,
  });

  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [settling, setSettling] = useState(false);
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

  const applyOffset = useCallback((x: number, animate: boolean) => {
    const width = widthRef.current;
    const clamped = Math.max(-width, Math.min(width, x));
    offsetRef.current = clamped;
    setOffsetX(clamped);
    setDragging(!animate);
    setSettling(animate);
    const surface = surfaceRef.current;
    if (surface) {
      surface.style.transform = `translate3d(${clamped}px, 0, 0)`;
      if (animate) {
        surface.style.transition = `transform ${SETTLE_MS}ms ${SETTLE_EASING}`;
      } else {
        surface.style.transition = "none";
      }
    }

    const g = gestureRef.current;
    if (g.mode === "horizontal" && width > 0) {
      if (clamped <= -width * DISMISS_FRACTION && !g.crossedLeft) {
        g.crossedLeft = true;
        void hapticTap("select");
      }
      if (clamped >= width * DISMISS_FRACTION && !g.crossedRight) {
        g.crossedRight = true;
        void hapticTap("select");
      }
    }
  }, []);

  const resetGesture = () => {
    gestureRef.current = {
      mode: "none",
      pointerId: -1,
      startX: 0,
      startY: 0,
      crossedLeft: false,
      crossedRight: false,
    };
    setDragging(false);
  };

  const runCollapseAndRemove = () => {
    const row = rowRef.current;
    if (!row) {
      onRecalled?.();
      return;
    }
    const h = row.getBoundingClientRect().height;
    setRowHeight(h);
    setCollapsing(true);
    applyOffset(-widthRef.current, true);

    window.setTimeout(() => {
      setRowHeight(0);
      window.setTimeout(() => {
        onRecalled?.();
      }, COLLAPSE_MS);
    }, SETTLE_MS);
  };

  const onSurfacePointerDown = (e: React.PointerEvent) => {
    if (collapsing) return;
    const target = e.target as HTMLElement;
    if (target.closest(".recall-info")) return;

    measureWidth();
    gestureRef.current = {
      mode: "undecided",
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      crossedLeft: false,
      crossedRight: false,
    };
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
        setDragging(true);
      } else {
        g.mode = "vertical";
        try {
          surfaceRef.current?.releasePointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        resetGesture();
        return;
      }
    }

    if (g.mode !== "horizontal") return;
    e.preventDefault();
    applyOffset(dx, false);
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
      resetGesture();
      return;
    }

    const width = widthRef.current;
    const x = offsetRef.current;

    if (x <= -width * DISMISS_FRACTION) {
      runCollapseAndRemove();
      resetGesture();
      return;
    }

    if (x >= width * DISMISS_FRACTION) {
      applyOffset(0, true);
      resetGesture();
      const tel = normalizeTel(phone);
      if (tel) {
        window.setTimeout(() => {
          window.location.href = `tel:${tel}`;
        }, SETTLE_MS);
      }
      return;
    }

    applyOffset(0, true);
    resetGesture();
  };

  const onSurfacePointerCancel = (e: React.PointerEvent) => {
    onSurfacePointerUp(e);
  };

  return (
    <li
      ref={rowRef}
      className={`swipe-row${collapsing ? " swipe-row--collapsing" : ""}`}
      style={rowHeight !== null ? { height: rowHeight } : undefined}
    >
      <div className="swipe-row__under swipe-row__under--left" aria-hidden>
        <span className="swipe-row__under-icon">
          <Phone size={20} strokeWidth={2.2} />
        </span>
        Appeler
      </div>
      <div className="swipe-row__under swipe-row__under--right" aria-hidden>
        Rappelé
        <span className="swipe-row__under-icon">
          <Check size={20} strokeWidth={2.5} />
        </span>
      </div>

      <div
        ref={surfaceRef}
        className={`swipe-row__surface${
          dragging ? " swipe-row__surface--dragging" : ""
        }${settling ? " swipe-row__surface--settle" : ""}`}
        style={{ transform: `translate3d(${offsetX}px, 0, 0)` }}
        onPointerDown={onSurfacePointerDown}
        onPointerMove={onSurfacePointerMove}
        onPointerUp={onSurfacePointerUp}
        onPointerCancel={onSurfacePointerCancel}
      >
        {children}
      </div>
    </li>
  );
}

export default SwipeRow;