import { useLayoutEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { Calendar, CheckCircle } from "lucide-react";
import "./MorphMenu.css";

const MIN_PANEL_WIDTH = 250;
const ROW_HEIGHT = 50;
const SEPARATOR_HEIGHT = 0.5;
const BORDER_WIDTH = 0.5;
const PANEL_HEIGHT = ROW_HEIGHT * 2 + SEPARATOR_HEIGHT + BORDER_WIDTH * 2;

const PANEL_BG = "rgba(44, 44, 46, 0.78)";
const PANEL_BORDER = "rgba(255, 255, 255, 0.12)";
const PANEL_SHADOW = "0 12px 40px rgba(0, 0, 0, 0.5)";

const OPEN_SPRING = { type: "spring" as const, stiffness: 500, damping: 38 };
const RETRACT_SPRING = { type: "spring" as const, stiffness: 600, damping: 48 };
const CONTENT_FADE_OUT_MS = 60;
const AFTER_CLOSE_MS = 320;

type MorphMenuProps = {
  open: boolean;
  onClose: () => void;
  getAnchor: () => HTMLElement | null;
  onNewAppointment: () => void;
  onNewTask: () => void;
};

type Frame = {
  top: number;
  right: number;
  width: number;
  height: number;
};

type Phase = "measuring" | "open" | "fading" | "retracting";

function buttonFrame(anchor: HTMLElement): Frame {
  const r = anchor.getBoundingClientRect();
  return {
    top: r.top,
    right: window.innerWidth - r.right,
    width: r.width,
    height: r.height,
  };
}

function pillOf(anchor: HTMLElement): HTMLElement {
  return (anchor.closest(".top-bar__pill") as HTMLElement | null) ?? anchor;
}

function anchorIcon(anchor: HTMLElement): SVGElement | null {
  return anchor.querySelector("svg");
}

function fadeIcon(anchor: HTMLElement, opacity: number, ms: number) {
  const icon = anchorIcon(anchor);
  if (!icon) return;
  icon.style.transition = `opacity ${ms}ms ease`;
  icon.style.opacity = String(opacity);
}

function resetIcon(anchor: HTMLElement) {
  const icon = anchorIcon(anchor);
  if (!icon) return;
  icon.style.removeProperty("transition");
  icon.style.removeProperty("opacity");
}

function pressAnchor(anchor: HTMLElement) {
  anchor.animate(
    [
      { transform: "scale(1)" },
      { transform: "scale(0.92)", offset: 0.35 },
      { transform: "scale(1)" },
    ],
    { duration: 260, easing: "cubic-bezier(0.25, 0.1, 0.25, 1)" },
  );
}

export function MorphMenu({
  open,
  onClose,
  getAnchor,
  onNewAppointment,
  onNewTask,
}: MorphMenuProps) {
  const [mounted, setMounted] = useState(false);
  const [phase, setPhase] = useState<Phase>("measuring");
  const [closedFrame, setClosedFrame] = useState<Frame | null>(null);
  const [openFrame, setOpenFrame] = useState<Frame | null>(null);
  const [pillBg, setPillBg] = useState(PANEL_BG);
  const contentRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLElement | null>(null);
  const phaseRef = useRef<Phase>("measuring");
  phaseRef.current = phase;

  useLayoutEffect(() => {
    if (open) {
      const anchor = getAnchor();
      if (!anchor) return;
      anchorRef.current = anchor;
      setClosedFrame(buttonFrame(anchor));
      setPillBg(getComputedStyle(pillOf(anchor)).backgroundColor);
      setPhase("measuring");
      setMounted(true);
      fadeIcon(anchor, 0, 80);
      pressAnchor(anchor);
      return;
    }

    if (!mounted) return;
    setPhase("fading");
    const id = window.setTimeout(() => {
      const anchor = anchorRef.current;
      if (anchor) {
        setClosedFrame(buttonFrame(anchor));
        fadeIcon(anchor, 1, 120);
      }
      setPhase("retracting");
    }, CONTENT_FADE_OUT_MS);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, getAnchor]);

  useLayoutEffect(() => {
    if (phase !== "measuring" || !mounted) return;
    const anchor = anchorRef.current;
    const content = contentRef.current;
    if (!anchor || !content) return;
    const pill = pillOf(anchor).getBoundingClientRect();
    const contentWidth = content.offsetWidth + BORDER_WIDTH * 2;
    setOpenFrame({
      top: pill.top,
      right: window.innerWidth - pill.right,
      width: Math.max(MIN_PANEL_WIDTH, contentWidth),
      height: PANEL_HEIGHT,
    });
    setPhase("open");
  }, [phase, mounted]);

  const handleAnimationComplete = () => {
    if (phaseRef.current !== "retracting") return;
    if (anchorRef.current) resetIcon(anchorRef.current);
    setMounted(false);
    setOpenFrame(null);
  };

  const pickAfterClose = (action: () => void) => {
    onClose();
    window.setTimeout(action, AFTER_CLOSE_MS);
  };

  if (!mounted || !closedFrame) return null;

  const expanded = (phase === "open" || phase === "fading") && openFrame;
  const retracting = phase === "retracting";

  const target = expanded
    ? {
        ...openFrame,
        backgroundColor: PANEL_BG,
        borderColor: PANEL_BORDER,
        boxShadow: PANEL_SHADOW,
      }
    : {
        ...closedFrame,
        backgroundColor: retracting ? pillBg : PANEL_BG,
        borderColor: retracting ? "rgba(255, 255, 255, 0)" : PANEL_BORDER,
        boxShadow: retracting ? "0 12px 40px rgba(0, 0, 0, 0)" : PANEL_SHADOW,
      };

  const contentVisible = phase === "open";

  return (
    <>
      {phase === "open" ? (
        <button
          type="button"
          className="morph-menu__overlay"
          aria-label="Fermer le menu"
          onClick={onClose}
        />
      ) : null}
      <motion.div
        className="morph-menu__panel"
        role="menu"
        initial={{
          ...closedFrame,
          backgroundColor: PANEL_BG,
          borderColor: PANEL_BORDER,
          boxShadow: PANEL_SHADOW,
        }}
        animate={target}
        transition={retracting ? RETRACT_SPRING : OPEN_SPRING}
        onAnimationComplete={handleAnimationComplete}
      >
        <motion.div
          ref={contentRef}
          className="morph-menu__content"
          initial={{ opacity: 0 }}
          animate={
            contentVisible
              ? { opacity: 1, transition: { duration: 0.15, delay: 0.1 } }
              : { opacity: 0, transition: { duration: CONTENT_FADE_OUT_MS / 1000 } }
          }
        >
          <button
            type="button"
            role="menuitem"
            className="morph-menu__row"
            onClick={() => pickAfterClose(onNewAppointment)}
          >
            <span className="morph-menu__row-label">Nouveau rendez-vous</span>
            <span className="morph-menu__row-icon" aria-hidden>
              <Calendar size={20} strokeWidth={2} />
            </span>
          </button>
          <div className="morph-menu__sep" />
          <button
            type="button"
            role="menuitem"
            className="morph-menu__row"
            onClick={() => pickAfterClose(onNewTask)}
          >
            <span className="morph-menu__row-label">Nouvelle tâche</span>
            <span className="morph-menu__row-icon" aria-hidden>
              <CheckCircle size={20} strokeWidth={2} />
            </span>
          </button>
        </motion.div>
      </motion.div>
    </>
  );
}