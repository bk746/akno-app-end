import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import type { LoadedLogo } from "./logoImage";
import "./LogoCropper.css";

export type LogoCropFormat = "square" | "wide";

type LogoCropperProps = {
  logo: LoadedLogo;
  /** Format initial ; sinon déduit de l'image (Large si largeur > 1,6 × hauteur). */
  initialFormat?: LogoCropFormat | null;
  reduceMotion: boolean;
  onCancel: () => void;
  onValidate: (dataUrl: string, format: LogoCropFormat) => void;
};

const ASPECT: Record<LogoCropFormat, number> = { square: 1, wide: 3 };
const MAX_ZOOM = 5;
const MAX_OUTPUT_SIDE = 1200;
const FRAME_MARGIN = 24;
const CLOSE_MS = 240;
const SETTLE_MS = 260;

type Transform = { s: number; tx: number; ty: number };
type Rect = { x: number; y: number; w: number; h: number };
type Pt = { x: number; y: number };

export function defaultLogoFormat(width: number, height: number): LogoCropFormat {
  return width > 1.6 * height ? "wide" : "square";
}

function rubber(over: number, dim: number): number {
  const c = 0.55;
  return (1 - 1 / ((over * c) / dim + 1)) * dim;
}

function rubberDistance(value: number, min: number, max: number, dim: number): number {
  if (value > max) return max + rubber(value - max, dim);
  if (value < min) return min - rubber(min - value, dim);
  return value;
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

export function LogoCropper({
  logo,
  initialFormat,
  reduceMotion,
  onCancel,
  onValidate,
}: LogoCropperProps) {
  const [format, setFormat] = useState<LogoCropFormat>(
    () => initialFormat ?? defaultLogoFormat(logo.width, logo.height),
  );
  const [visible, setVisible] = useState(false);
  const [closing, setClosing] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageSize = useRef({ w: 0, h: 0 });
  const frame = useRef<Rect>({ x: 0, y: 0, w: 0, h: 0 });
  const formatRef = useRef(format);
  formatRef.current = format;

  /** Transformation logique (sans rebond) : coordonnées de la zone, échelle en px de zone / px d'image. */
  const t = useRef<Transform>({ s: 1, tx: 0, ty: 0 });
  const minScale = useRef(1);
  const settleRaf = useRef(0);
  const pointers = useRef(new Map<number, Pt>());
  const gesture = useRef<{ start: Transform; a: Pt; dist: number; count: number } | null>(null);
  const lastTap = useRef<{ time: number; x: number; y: number } | null>(null);
  const moved = useRef(false);
  const downTime = useRef(0);


  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const { w, h } = stageSize.current;
    if (!canvas || w === 0 || h === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const f = frame.current;
    const { s, tx, ty } = t.current;
    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(s, s);
    ctx.drawImage(logo.source, 0, 0);
    ctx.restore();
    // Extérieur du cadre : masque noir semi-opaque.
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.rect(f.x, f.y, f.w, f.h);
    ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
    ctx.fill("evenodd");
    ctx.restore();
    // Cadre clair.
    ctx.save();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
    ctx.lineWidth = 1;
    ctx.strokeRect(f.x + 0.5, f.y + 0.5, f.w - 1, f.h - 1);
    ctx.restore();
  }, [logo]);

  const computeFrame = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    stageSize.current = { w, h };
    const aspect = ASPECT[formatRef.current];
    let fw = w - FRAME_MARGIN * 2;
    let fh = fw / aspect;
    const maxH = h - FRAME_MARGIN * 2;
    if (fh > maxH) {
      fh = maxH;
      fw = fh * aspect;
    }
    frame.current = { x: (w - fw) / 2, y: (h - fh) / 2, w: fw, h: fh };
    minScale.current = Math.max(fw / logo.width, fh / logo.height);
  }, [logo]);

  const clamp = (v: Transform): Transform => {
    const f = frame.current;
    const s = Math.min(Math.max(v.s, minScale.current), minScale.current * MAX_ZOOM);
    const maxTx = f.x;
    const minTx = f.x + f.w - logo.width * s;
    const maxTy = f.y;
    const minTy = f.y + f.h - logo.height * s;
    return {
      s,
      tx: Math.min(Math.max(v.tx, minTx), Math.max(minTx, maxTx)),
      ty: Math.min(Math.max(v.ty, minTy), Math.max(minTy, maxTy)),
    };
  };

  const centerAt = (s: number): Transform => {
    const f = frame.current;
    return {
      s,
      tx: f.x + (f.w - logo.width * s) / 2,
      ty: f.y + (f.h - logo.height * s) / 2,
    };
  };

  const stopSettle = () => {
    if (settleRaf.current) cancelAnimationFrame(settleRaf.current);
    settleRaf.current = 0;
  };

  /** Retour doux vers la position contrainte (rebond). */
  const settle = useCallback(
    (target?: Transform) => {
      stopSettle();
      const from = { ...t.current };
      const to = target ?? clamp(from);
      if (reduceMotion) {
        t.current = to;
        draw();
        return;
      }
      const start = performance.now();
      const step = (now: number) => {
        const p = Math.min(1, (now - start) / SETTLE_MS);
        const k = easeOut(p);
        t.current = {
          s: from.s + (to.s - from.s) * k,
          tx: from.tx + (to.tx - from.tx) * k,
          ty: from.ty + (to.ty - from.ty) * k,
        };
        draw();
        if (p < 1) settleRaf.current = requestAnimationFrame(step);
        else settleRaf.current = 0;
      };
      settleRaf.current = requestAnimationFrame(step);
    },
    [draw, reduceMotion],
  );

  useLayoutEffect(() => {
    computeFrame();
    t.current = centerAt(minScale.current);
    draw();
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const prevFrame = { ...frame.current };
      const prevCenter = {
        x: (prevFrame.x + prevFrame.w / 2 - t.current.tx) / t.current.s,
        y: (prevFrame.y + prevFrame.h / 2 - t.current.ty) / t.current.s,
      };
      const zoom = t.current.s / minScale.current;
      computeFrame();
      const f = frame.current;
      const s = minScale.current * Math.max(1, zoom);
      t.current = clamp({
        s,
        tx: f.x + f.w / 2 - prevCenter.x * s,
        ty: f.y + f.h / 2 - prevCenter.y * s,
      });
      draw();
    });
    ro.observe(stage);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [computeFrame, draw]);

  useEffect(() => {
    const id = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(id);
  }, []);

  /** Bloque le défilement et le zoom natifs de la page pendant le recadrage. */
  useEffect(() => {
    const block = (event: TouchEvent) => {
      if (event.touches.length >= 1) event.preventDefault();
    };
    document.addEventListener("touchmove", block, { passive: false });
    return () => document.removeEventListener("touchmove", block);
  }, []);

  /** Changement de format : nouveau cadre, nouveau zoom minimal, on garde le centre de l'image. */
  const changeFormat = (next: LogoCropFormat) => {
    if (next === format) return;
    const prev = frame.current;
    const center = {
      x: (prev.x + prev.w / 2 - t.current.tx) / t.current.s,
      y: (prev.y + prev.h / 2 - t.current.ty) / t.current.s,
    };
    const zoom = t.current.s / minScale.current;
    formatRef.current = next;
    setFormat(next);
    computeFrame();
    const f = frame.current;
    const s = minScale.current * Math.max(1, zoom);
    settle(
      clamp({
        s,
        tx: f.x + f.w / 2 - center.x * s,
        ty: f.y + f.h / 2 - center.y * s,
      }),
    );
  };

  const stagePoint = (event: { clientX: number; clientY: number }): Pt => {
    const rect = stageRef.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const beginGesture = () => {
    const pts = Array.from(pointers.current.values());
    if (pts.length >= 2) {
      const [p1, p2] = pts as [Pt, Pt];
      gesture.current = {
        start: { ...t.current },
        a: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
        dist: Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1,
        count: 2,
      };
    } else if (pts.length === 1) {
      gesture.current = { start: { ...t.current }, a: pts[0]!, dist: 1, count: 1 };
    } else {
      gesture.current = null;
    }
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    stopSettle();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    pointers.current.set(event.pointerId, stagePoint(event));
    if (pointers.current.size === 1) {
      moved.current = false;
      downTime.current = performance.now();
    }
    beginGesture();
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    const p = stagePoint(event);
    pointers.current.set(event.pointerId, p);
    const g = gesture.current;
    if (!g) return;
    const pts = Array.from(pointers.current.values());
    const f = frame.current;
    const maxS = minScale.current * MAX_ZOOM;

    let next: Transform;
    if (pts.length >= 2 && g.count === 2) {
      const [p1, p2] = pts as [Pt, Pt];
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
      let s = g.start.s * (dist / g.dist);
      s = rubberDistance(s, minScale.current, maxS, maxS);
      s = Math.max(s, minScale.current * 0.5);
      // Le point de l'image sous le milieu des doigts suit le milieu des doigts.
      const ix = (g.a.x - g.start.tx) / g.start.s;
      const iy = (g.a.y - g.start.ty) / g.start.s;
      next = { s, tx: mid.x - ix * s, ty: mid.y - iy * s };
    } else if (pts.length >= 1 && g.count === 1) {
      const p1 = pts[0]!;
      next = {
        s: g.start.s,
        tx: g.start.tx + (p1.x - g.a.x),
        ty: g.start.ty + (p1.y - g.a.y),
      };
    } else {
      beginGesture();
      return;
    }
    if (Math.hypot(next.tx - g.start.tx, next.ty - g.start.ty) > 6 || Math.abs(next.s / g.start.s - 1) > 0.02) {
      moved.current = true;
    }

    // Rebond sur les bords et le zoom.
    const s = rubberDistance(next.s, minScale.current, maxS, maxS);
    if (s !== next.s) {
      // Ancre : centre du cadre pour le zoom.
      const cx = f.x + f.w / 2;
      const cy = f.y + f.h / 2;
      next = {
        s,
        tx: cx - ((cx - next.tx) / next.s) * s,
        ty: cy - ((cy - next.ty) / next.s) * s,
      };
    }
    const maxTx = f.x;
    const minTx = f.x + f.w - logo.width * s;
    const maxTy = f.y;
    const minTy = f.y + f.h - logo.height * s;
    next.tx = rubberDistance(next.tx, Math.min(minTx, maxTx), Math.max(minTx, maxTx), f.w);
    next.ty = rubberDistance(next.ty, Math.min(minTy, maxTy), Math.max(minTy, maxTy), f.h);
    t.current = next;
    draw();
  };

  const endPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    const up = stagePoint(event);
    pointers.current.delete(event.pointerId);
    if (pointers.current.size > 0) {
      beginGesture();
      return;
    }
    gesture.current = null;

    // Double-tap : taille initiale.
    const now = performance.now();
    if (event.type === "pointerup" && !moved.current && now - downTime.current < 300) {
      const last = lastTap.current;
      if (last && now - last.time < 320 && Math.hypot(up.x - last.x, up.y - last.y) < 30) {
        lastTap.current = null;
        settle(centerAt(minScale.current));
        return;
      }
      lastTap.current = { time: now, x: up.x, y: up.y };
    }
    settle();
  };

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    // Empêche tout défilement / zoom natif du document pendant le geste.
    const block = (event: TouchEvent) => event.preventDefault();
    stage.addEventListener("touchmove", block, { passive: false });
    stage.addEventListener("gesturestart", block as EventListener);
    return () => {
      stage.removeEventListener("touchmove", block);
      stage.removeEventListener("gesturestart", block as EventListener);
    };
  }, []);

  useEffect(() => () => stopSettle(), []);

  const close = (after: () => void) => {
    if (closing) return;
    setClosing(true);
    setVisible(false);
    window.setTimeout(after, reduceMotion ? 120 : CLOSE_MS);
  };

  const validate = () => {
    stopSettle();
    const cur = clamp(t.current);
    const f = frame.current;
    const sx = (f.x - cur.tx) / cur.s;
    const sy = (f.y - cur.ty) / cur.s;
    const sw = f.w / cur.s;
    const sh = f.h / cur.s;
    const k = Math.min(1, MAX_OUTPUT_SIDE / Math.max(sw, sh));
    const outW = Math.max(1, Math.round(sw * k));
    const outH = Math.max(1, Math.round(sh * k));
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    try {
      ctx.drawImage(logo.source, sx, sy, sw, sh, 0, 0, outW, outH);
      const dataUrl = canvas.toDataURL("image/png");
      close(() => onValidate(dataUrl, formatRef.current));
    } catch {
      /* image non lisible (CORS) : on ne change rien */
    }
  };

  return createPortal(
    <div
      className={`logo-crop${visible ? " logo-crop--visible" : ""}${reduceMotion ? " logo-crop--reduce" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="Recadrer le logo"
    >
      <div className="logo-crop__top">
        <button type="button" className="logo-crop__btn" onClick={() => close(onCancel)}>
          Annuler
        </button>
        <button type="button" className="logo-crop__btn logo-crop__btn--strong" onClick={validate}>
          Valider
        </button>
      </div>
      <div
        ref={stageRef}
        className="logo-crop__stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
      >
        <canvas ref={canvasRef} className="logo-crop__canvas" aria-hidden />
      </div>
      <div className="logo-crop__bottom">
        <div className="logo-crop__segment" role="radiogroup" aria-label="Format du logo">
          <span
            className="logo-crop__segment-thumb"
            style={{ transform: format === "wide" ? "translateX(100%)" : "translateX(0)" }}
            aria-hidden
          />
          <button
            type="button"
            role="radio"
            aria-checked={format === "square"}
            className="logo-crop__segment-btn"
            onClick={() => changeFormat("square")}
          >
            Carré
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={format === "wide"}
            className="logo-crop__segment-btn"
            onClick={() => changeFormat("wide")}
          >
            Large
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
