import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { motion, useReducedMotion } from "motion/react";
import { formatDevisAmountTtc } from "../../store/devis";
import {
  MOTION_APPEAR_OFFSET_Y,
  MOTION_FADE,
  MOTION_SPRING_SOFT,
  MOTION_SPRING_STANDARD,
} from "../../lib/motion";

function resetWindowScrollTop() {
  if (window.scrollY !== 0) {
    window.scrollTo(0, 0);
  }
}

export type SignatureSheetProps = {
  open: boolean;
  clientName: string;
  devisNumber: string;
  amountTtc: number;
  /** AD-110 · Monnaie du devis (absente = euro). */
  currency?: string;
  onClose: () => void;
  onValidate: (result: { nom: string; pngDataUrl: string }) => void;
};

const NAV_TOP = "env(safe-area-inset-top, 0px)";
const CANVAS_HEIGHT_PX = 200;
const STROKE_WIDTH = 2.5;

function applyCanvasContext(ctx: CanvasRenderingContext2D, dpr: number) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.scale(dpr, dpr);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = STROKE_WIDTH;
  ctx.strokeStyle = "#000";
  ctx.fillStyle = "#000";
}

function useSignaturePad(
  canvasRef: React.RefObject<HTMLCanvasElement | null>,
  enabled: boolean,
) {
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [hasInk, setHasInk] = useState(false);

  const syncCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext("2d");
    if (ctx) applyCanvasContext(ctx, dpr);
  }, [canvasRef]);

  const clear = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    applyCanvasContext(ctx, dpr);
    drawing.current = false;
    last.current = null;
    setHasInk(false);
  }, [canvasRef]);

  const exportPng = useCallback(() => {
    const canvas = canvasRef.current;
    return canvas ? canvas.toDataURL("image/png") : "";
  }, [canvasRef]);

  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    syncCanvasSize();
    const ro = new ResizeObserver(() => syncCanvasSize());
    ro.observe(canvas);

    const pointFromEvent = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return {
        x: e.clientX - r.left,
        y: e.clientY - r.top,
      };
    };

    const strokeTo = (x: number, y: number) => {
      const ctx = canvas.getContext("2d");
      const prev = last.current;
      if (!ctx || !prev) return;
      const midX = (prev.x + x) / 2;
      const midY = (prev.y + y) / 2;
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
      ctx.lineTo(x, y);
      ctx.stroke();
      last.current = { x, y };
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      drawing.current = true;
      const p = pointFromEvent(e);
      last.current = p;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, STROKE_WIDTH / 2, 0, Math.PI * 2);
        ctx.fill();
      }
      setHasInk(true);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!drawing.current) return;
      e.preventDefault();
      e.stopPropagation();
      const p = pointFromEvent(e);
      strokeTo(p.x, p.y);
    };

    const endStroke = (e: PointerEvent) => {
      if (!drawing.current) return;
      e.preventDefault();
      e.stopPropagation();
      drawing.current = false;
      last.current = null;
      try {
        if (canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch {
        /* ignore */
      }
    };

    const opts: AddEventListenerOptions = { passive: false };
    canvas.addEventListener("pointerdown", onPointerDown, opts);
    canvas.addEventListener("pointermove", onPointerMove, opts);
    canvas.addEventListener("pointerup", endStroke, opts);
    canvas.addEventListener("pointercancel", endStroke, opts);
    canvas.addEventListener("pointerleave", endStroke, opts);

    return () => {
      ro.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", endStroke);
      canvas.removeEventListener("pointercancel", endStroke);
      canvas.removeEventListener("pointerleave", endStroke);
    };
  }, [canvasRef, enabled, syncCanvasSize]);

  return { hasInk, clear, exportPng, syncCanvasSize };
}

export function SignatureSheet({
  open,
  clientName,
  devisNumber,
  amountTtc,
  currency,
  onClose,
  onValidate,
}: SignatureSheetProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { hasInk, clear, exportPng, syncCanvasSize } = useSignaturePad(
    canvasRef,
    open,
  );

  const [approved, setApproved] = useState(false);
  const [signatoryName, setSignatoryName] = useState(clientName);

  useEffect(() => {
    if (!open) return;
    setApproved(false);
    setSignatoryName(clientName);
    requestAnimationFrame(() => {
      syncCanvasSize();
      clear();
    });
  }, [open, clientName, clear, syncCanvasSize]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const canValidate = useMemo(
    () => approved && hasInk,
    [approved, hasInk],
  );
  const reduceMotion = useReducedMotion() ?? false;

  if (!open) return null;

  return (
    <motion.div
      role="dialog"
      aria-modal
      aria-labelledby="signature-sheet-title"
      initial={
        reduceMotion ? { opacity: 0 } : { opacity: 0, y: MOTION_APPEAR_OFFSET_Y }
      }
      animate={{ opacity: 1, y: 0 }}
      transition={reduceMotion ? MOTION_FADE : MOTION_SPRING_SOFT}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 2000,
        display: "flex",
        flexDirection: "column",
        background: "#fff",
        color: "#000",
        fontFamily: "inherit",
      }}
    >
      <header
        style={{
          flex: "none",
          display: "grid",
          gridTemplateColumns: "1fr auto 1fr",
          alignItems: "center",
          gap: 8,
          minHeight: 44,
          padding: `calc(${NAV_TOP} + 4px) 12px 6px`,
          borderBottom: "0.5px solid rgba(60, 60, 67, 0.16)",
          boxSizing: "border-box",
          position: "relative",
          zIndex: 1,
        }}
      >
        <button
          type="button"
          onClick={onClose}
          style={{
            justifySelf: "start",
            margin: 0,
            padding: "8px 4px",
            border: "none",
            background: "transparent",
            font: "inherit",
            fontSize: 17,
            color: "#007aff",
            cursor: "pointer",
          }}
        >
          Annuler
        </button>
        <h1
          id="signature-sheet-title"
          style={{
            margin: 0,
            fontSize: 17,
            fontWeight: 600,
            textAlign: "center",
          }}
        >
          Signature
        </h1>
        <button
          type="button"
          data-tour="mission-signature-valider"
          disabled={!canValidate}
          onClick={() => {
            if (!canValidate) return;
            onValidate({
              nom: signatoryName.trim(),
              pngDataUrl: exportPng(),
            });
          }}
          style={{
            justifySelf: "end",
            margin: 0,
            padding: "8px 4px",
            border: "none",
            background: "transparent",
            font: "inherit",
            fontSize: 17,
            fontWeight: 600,
            color: canValidate ? "#007aff" : "#c7c7cc",
            cursor: canValidate ? "pointer" : "default",
          }}
        >
          Valider
        </button>
      </header>

      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          WebkitOverflowScrolling: "touch",
          padding: "16px 16px calc(env(safe-area-inset-bottom, 0px) + 20px)",
          boxSizing: "border-box",
          position: "relative",
        }}
      >
        <div
          style={{
            marginBottom: 16,
            padding: "12px 14px",
            borderRadius: 10,
            background: "#f2f2f7",
            fontSize: 15,
            lineHeight: 1.45,
          }}
        >
          <p style={{ margin: 0, fontWeight: 600 }}>{clientName}</p>
          <p style={{ margin: "6px 0 0", color: "rgba(60, 60, 67, 0.75)" }}>
            Devis {devisNumber} · {formatDevisAmountTtc(amountTtc, currency)} TTC
          </p>
        </div>

        <label
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: 10,
            marginBottom: 16,
            fontSize: 17,
            lineHeight: 1.35,
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={approved}
            onChange={(e) => setApproved(e.target.checked)}
            style={{
              width: 22,
              height: 22,
              marginTop: 2,
              accentColor: "#007aff",
            }}
          />
          <span>Lu et approuvé, bon pour accord</span>
        </label>

        <SignaturePadCanvas canvasRef={canvasRef} onClear={clear} />

        <label
          style={{
            display: "block",
            marginTop: 20,
            fontSize: 13,
            fontWeight: 500,
            color: "rgba(60, 60, 67, 0.75)",
            textTransform: "uppercase",
            letterSpacing: 0.02,
          }}
        >
          Nom du signataire
        </label>
        <input
          type="text"
          value={signatoryName}
          onChange={(e) => setSignatoryName(e.target.value)}
          autoComplete="name"
          onFocus={(e) => {
            e.currentTarget.focus({ preventScroll: true });
            resetWindowScrollTop();
          }}
          style={{
            display: "block",
            width: "100%",
            boxSizing: "border-box",
            marginTop: 8,
            padding: "12px 14px",
            border: "none",
            borderRadius: 10,
            background: "#f2f2f7",
            font: "inherit",
            fontSize: 17,
            color: "#000",
          }}
        />
      </div>
    </motion.div>
  );
}

function SignaturePadCanvas({
  canvasRef,
  onClear,
}: {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  onClear: () => void;
}) {
  return (
    <div style={{ position: "relative", zIndex: 10, isolation: "isolate" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 8,
        }}
      >
        <span
          style={{
            fontSize: 13,
            fontWeight: 500,
            color: "rgba(60, 60, 67, 0.75)",
            textTransform: "uppercase",
            letterSpacing: 0.02,
          }}
        >
          Signature
        </span>
        <button
          type="button"
          onClick={onClear}
          style={{
            margin: 0,
            padding: "6px 10px",
            border: "none",
            background: "transparent",
            font: "inherit",
            fontSize: 15,
            color: "#007aff",
            cursor: "pointer",
          }}
        >
          Effacer
        </button>
      </div>
      <div
        style={{
          position: "relative",
          zIndex: 11,
          borderRadius: 10,
          border: "1px solid rgba(60, 60, 67, 0.18)",
          background: "#fff",
          overflow: "hidden",
          touchAction: "none",
        }}
      >
        <canvas
          ref={canvasRef}
          aria-label="Zone de signature"
          style={{
            position: "relative",
            zIndex: 12,
            display: "block",
            width: "100%",
            height: CANVAS_HEIGHT_PX,
            touchAction: "none",
            cursor: "crosshair",
            WebkitUserSelect: "none",
            userSelect: "none",
          }}
        />
      </div>
    </div>
  );
}

export default SignatureSheet;