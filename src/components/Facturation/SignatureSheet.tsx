import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { formatDevisAmountTtc } from "../../store/devis";

export type SignatureSheetProps = {
  open: boolean;
  clientName: string;
  devisNumber: string;
  amountTtc: number;
  onClose: () => void;
  onValidate: (result: { nom: string; pngDataUrl: string }) => void;
};

const NAV_TOP = "env(safe-area-inset-top, 0px)";

function useSignaturePad(canvasRef: React.RefObject<HTMLCanvasElement | null>) {
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [hasInk, setHasInk] = useState(false);

  const resize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(rect.height * ratio);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(ratio, ratio);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 2.25;
    ctx.strokeStyle = "#000";
  }, [canvasRef]);

  useEffect(() => {
    if (!canvasRef.current) return;
    resize();
    const ro = new ResizeObserver(() => resize());
    ro.observe(canvasRef.current);
    return () => ro.disconnect();
  }, [canvasRef, resize]);

  const localPoint = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const drawTo = useCallback(
    (x: number, y: number) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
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
    },
    [canvasRef],
  );

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    drawing.current = true;
    const p = localPoint(e);
    last.current = p;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.1, 0, Math.PI * 2);
      ctx.fillStyle = "#000";
      ctx.fill();
    }
    setHasInk(true);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const p = localPoint(e);
    drawTo(p.x, p.y);
  };

  const endStroke = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* déjà relâché */
    }
  };

  const clear = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.scale(ratio, ratio);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 2.25;
    ctx.strokeStyle = "#000";
    setHasInk(false);
  }, [canvasRef]);

  const exportPng = useCallback(() => {
    const canvas = canvasRef.current;
    return canvas ? canvas.toDataURL("image/png") : "";
  }, [canvasRef]);

  return {
    hasInk,
    clear,
    exportPng,
    handlers: { onPointerDown, onPointerMove, onPointerUp: endStroke, onPointerCancel: endStroke },
  };
}

export function SignatureSheet({
  open,
  clientName,
  devisNumber,
  amountTtc,
  onClose,
  onValidate,
}: SignatureSheetProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pad = useSignaturePad(canvasRef);

  const [approved, setApproved] = useState(false);
  const [signatoryName, setSignatoryName] = useState(clientName);

  useEffect(() => {
    if (!open) return;
    setApproved(false);
    setSignatoryName(clientName);
    requestAnimationFrame(() => pad.clear());
  }, [open, clientName]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const canValidate = useMemo(
    () =>
      approved && pad.hasInk && signatoryName.trim().length > 0,
    [approved, pad.hasInk, signatoryName],
  );

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal
      aria-labelledby="signature-sheet-title"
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
          disabled={!canValidate}
          onClick={() => {
            if (!canValidate) return;
            onValidate({
              nom: signatoryName.trim(),
              pngDataUrl: pad.exportPng(),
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
            Devis {devisNumber} · {formatDevisAmountTtc(amountTtc)} TTC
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

        <SignaturePadCanvas canvasRef={canvasRef} pad={pad} />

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
    </div>
  );
}

function SignaturePadCanvas({
  canvasRef,
  pad,
}: {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  pad: ReturnType<typeof useSignaturePad>;
}) {
  return (
    <div>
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
          onClick={pad.clear}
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
          borderRadius: 10,
          border: "1px solid rgba(60, 60, 67, 0.18)",
          background: "#fff",
          overflow: "hidden",
        }}
      >
        <canvas
          ref={canvasRef}
          aria-label="Zone de signature"
          style={{
            display: "block",
            width: "100%",
            height: 200,
            touchAction: "none",
            cursor: "crosshair",
          }}
          {...pad.handlers}
        />
      </div>
    </div>
  );
}

export default SignatureSheet;