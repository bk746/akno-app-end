import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { Calendar, CheckCircle, Trash2 } from "lucide-react";
import "./MorphMenu.css";

const MIN_PANEL_WIDTH = 250;
const ROW_HEIGHT = 50;
const LIGHT_ROW_HEIGHT = 44;
const LIGHT_PANEL_WIDTH = 250;
const LIGHT_GAP_BELOW_ANCHOR = 4;
const DANGER_GAP = 8;
const SEPARATOR_HEIGHT = 0.5;
const BORDER_WIDTH = 0.5;
const PANEL_HEIGHT = ROW_HEIGHT * 2 + SEPARATOR_HEIGHT + BORDER_WIDTH * 2;

const PANEL_BG = "rgba(44, 44, 46, 0.78)";
const PANEL_BORDER = "rgba(255, 255, 255, 0.12)";
const PANEL_SHADOW = "0 12px 40px rgba(0, 0, 0, 0.5)";

const LIGHT_PANEL_BG = "rgba(255, 255, 255, 0.8)";
const LIGHT_PANEL_BORDER = "rgba(60, 60, 67, 0.12)";
const LIGHT_PANEL_SHADOW = "0 10px 40px rgba(0, 0, 0, 0.15)";

const OPEN_SPRING = { type: "spring" as const, stiffness: 500, damping: 38 };
const RETRACT_DURATION_S = 0.24;
const RETRACT_EASE = [0.32, 0.72, 0, 1] as const;
const RETRACT_MS = Math.round(RETRACT_DURATION_S * 1000);
const CONTENT_FADE_OUT_MS = 60;
const DISSOLVE_MS = 150;

export type MorphMenuLightItem = {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
};

type MorphMenuProps = {
  open: boolean;
  onClose: () => void;
  getAnchor: () => HTMLElement | null;
  variant?: "light";
  lightItems?: MorphMenuLightItem[];
  onDangerSelect?: () => void;
  dangerLabel?: string;
  onNewAppointment?: () => void;
  onNewTask?: () => void;
};

type Frame = {
  top: number;
  right: number;
  width: number;
  height: number;
};

type PanelTarget = Frame & {
  opacity: number | number[];
  scale: number;
  backgroundColor: string;
  borderColor: string;
  boxShadow: string;
};

type Phase = "measuring" | "open" | "fading" | "retracting" | "dissolving";

function buttonFrame(anchor: HTMLElement): Frame {
  const r = anchor.getBoundingClientRect();
  return {
    top: r.top,
    right: window.innerWidth - r.right,
    width: r.width,
    height: r.height,
  };
}

function lightPanelHeight(itemCount: number) {
  const mainH = itemCount * LIGHT_ROW_HEIGHT + Math.max(0, itemCount - 1) * SEPARATOR_HEIGHT;
  return mainH + DANGER_GAP + LIGHT_ROW_HEIGHT + BORDER_WIDTH * 2;
}

function lightOpenFrame(anchor: HTMLElement, itemCount: number): Frame {
  const r = anchor.getBoundingClientRect();
  return {
    top: r.bottom + LIGHT_GAP_BELOW_ANCHOR,
    right: window.innerWidth - r.right,
    width: LIGHT_PANEL_WIDTH,
    height: lightPanelHeight(itemCount),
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

function showPlusIconInstant(anchor: HTMLElement) {
  const icon = anchorIcon(anchor);
  if (!icon) return;
  icon.style.transition = "none";
  icon.style.opacity = "1";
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

function panelTheme(variant: MorphMenuProps["variant"]) {
  if (variant === "light") {
    return {
      bg: LIGHT_PANEL_BG,
      border: LIGHT_PANEL_BORDER,
      shadow: LIGHT_PANEL_SHADOW,
    };
  }
  return { bg: PANEL_BG, border: PANEL_BORDER, shadow: PANEL_SHADOW };
}

export function MorphMenu({
  open,
  onClose,
  getAnchor,
  variant,
  lightItems,
  onDangerSelect,
  dangerLabel = "Supprimer",
  onNewAppointment,
  onNewTask,
}: MorphMenuProps) {
  const isLight = variant === "light";
  const theme = panelTheme(variant);
  const items = lightItems ?? [];

  const [mounted, setMounted] = useState(false);
  const [phase, setPhase] = useState<Phase>("measuring");
  const [closedFrame, setClosedFrame] = useState<Frame | null>(null);
  const [openFrame, setOpenFrame] = useState<Frame | null>(null);
  const [pillBg, setPillBg] = useState(PANEL_BG);
  const contentRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLElement | null>(null);
  const phaseRef = useRef<Phase>("measuring");
  const unmountDoneRef = useRef(false);
  phaseRef.current = phase;

  const finishUnmount = () => {
    const p = phaseRef.current;
    if ((p !== "retracting" && p !== "dissolving") || unmountDoneRef.current) return;
    unmountDoneRef.current = true;
    if (anchorRef.current) resetIcon(anchorRef.current);
    setMounted(false);
    setOpenFrame(null);
    setPhase("measuring");
  };

  useLayoutEffect(() => {
    if (open) {
      const anchor = getAnchor();
      if (!anchor) return;
      anchorRef.current = anchor;
      setClosedFrame(buttonFrame(anchor));
      setPillBg(getComputedStyle(isLight ? anchor : pillOf(anchor)).backgroundColor);
      setPhase("measuring");
      setMounted(true);
      if (!isLight) {
        fadeIcon(anchor, 0, 80);
        pressAnchor(anchor);
      } else {
        pressAnchor(anchor);
      }
      return;
    }

    if (!mounted) return;
    if (phaseRef.current === "dissolving") return;
    const anchor = anchorRef.current;
    if (anchor) {
      setClosedFrame(buttonFrame(anchor));
      if (!isLight) showPlusIconInstant(anchor);
      else resetIcon(anchor);
    }
    setPhase("fading");
    const id = window.setTimeout(() => {
      const el = anchorRef.current;
      if (el) setClosedFrame(buttonFrame(el));
      unmountDoneRef.current = false;
      setPhase("retracting");
    }, CONTENT_FADE_OUT_MS);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, getAnchor, isLight]);

  useLayoutEffect(() => {
    if (phase === "retracting") {
      const id = window.setTimeout(finishUnmount, RETRACT_MS);
      return () => window.clearTimeout(id);
    }
    if (phase === "dissolving") {
      const id = window.setTimeout(finishUnmount, DISSOLVE_MS);
      return () => window.clearTimeout(id);
    }
  }, [phase]);

  useLayoutEffect(() => {
    if (phase !== "measuring" || !mounted) return;
    const anchor = anchorRef.current;
    if (!anchor) return;

    if (isLight) {
      setOpenFrame(lightOpenFrame(anchor, items.length));
      setPhase("open");
      return;
    }

    const content = contentRef.current;
    if (!content) return;
    const pill = pillOf(anchor).getBoundingClientRect();
    const contentWidth = content.offsetWidth + BORDER_WIDTH * 2;
    setOpenFrame({
      top: pill.top,
      right: window.innerWidth - pill.right,
      width: Math.max(MIN_PANEL_WIDTH, contentWidth),
      height: PANEL_HEIGHT,
    });
    setPhase("open");
  }, [phase, mounted, isLight, items.length]);

  const pickOption = (action: () => void) => {
    unmountDoneRef.current = false;
    setPhase("dissolving");
    action();
    onClose();
  };

  if (!mounted || !closedFrame) return null;

  const dissolving = phase === "dissolving";
  const expanded = (phase === "open" || phase === "fading") && openFrame;
  const retracting = phase === "retracting";

  let target: PanelTarget;
  if (dissolving && openFrame) {
    target = {
      ...openFrame,
      opacity: 0,
      scale: isLight ? 0.96 : 0.96,
      backgroundColor: theme.bg,
      borderColor: theme.border,
      boxShadow: theme.shadow,
    };
  } else if (expanded) {
    target = {
      ...openFrame,
      opacity: 1,
      scale: 1,
      backgroundColor: theme.bg,
      borderColor: theme.border,
      boxShadow: theme.shadow,
    };
  } else {
    target = {
      ...closedFrame,
      opacity: retracting ? [1, 1, 0] : isLight ? 0 : 1,
      scale: retracting ? 1 : isLight ? 0.6 : 1,
      backgroundColor: retracting ? pillBg : theme.bg,
      borderColor: retracting ? "rgba(255, 255, 255, 0)" : theme.border,
      boxShadow: retracting ? "0 12px 40px rgba(0, 0, 0, 0)" : theme.shadow,
    };
  }

  const contentVisible = phase === "open" || phase === "dissolving";

  const panelClass = isLight
    ? "morph-menu__panel morph-menu__panel--light"
    : "morph-menu__panel";

  const overlayClass = isLight
    ? "morph-menu__overlay morph-menu__overlay--light"
    : "morph-menu__overlay";

  const initialLight = isLight
    ? {
        ...closedFrame,
        opacity: 0,
        scale: 0.6,
        backgroundColor: theme.bg,
        borderColor: theme.border,
        boxShadow: theme.shadow,
      }
    : {
        ...closedFrame,
        opacity: 1,
        scale: 1,
        backgroundColor: PANEL_BG,
        borderColor: PANEL_BORDER,
        boxShadow: PANEL_SHADOW,
      };

  const menu = (
    <>
      {phase === "open" ? (
        <button
          type="button"
          className={overlayClass}
          aria-label="Fermer le menu"
          onClick={onClose}
        />
      ) : null}
      <motion.div
        className={panelClass}
        role="menu"
        style={{ transformOrigin: "top right" }}
        initial={initialLight}
        animate={target}
        transition={
          dissolving
            ? { duration: DISSOLVE_MS / 1000, ease: "easeOut" }
            : retracting
              ? {
                  duration: RETRACT_DURATION_S,
                  ease: RETRACT_EASE,
                  opacity: { times: [0, 0.6, 1] },
                }
              : OPEN_SPRING
        }
        onAnimationComplete={() => {
          if (retracting || dissolving) finishUnmount();
        }}
      >
        <motion.div
          ref={contentRef}
          className={
            isLight ? "morph-menu__content morph-menu__content--light" : "morph-menu__content"
          }
          initial={{ opacity: 0 }}
          animate={
            contentVisible
              ? { opacity: 1, transition: { duration: 0.15, delay: phase === "open" ? 0.1 : 0 } }
              : { opacity: 0, transition: { duration: CONTENT_FADE_OUT_MS / 1000 } }
          }
        >
          {isLight ? (
            <>
              {items.map((item, index) => (
                <div key={item.label}>
                  {index > 0 ? <div className="morph-menu__sep morph-menu__sep--light" /> : null}
                  <button
                    type="button"
                    role="menuitem"
                    className="morph-menu__row morph-menu__row--light"
                    onClick={() => pickOption(item.onSelect)}
                  >
                    <span className="morph-menu__row-label">{item.label}</span>
                    <span className="morph-menu__row-icon morph-menu__row-icon--light" aria-hidden>
                      {item.icon}
                    </span>
                  </button>
                </div>
              ))}
              <div className="morph-menu__danger-gap" aria-hidden />
              <button
                type="button"
                role="menuitem"
                className="morph-menu__row morph-menu__row--light morph-menu__row--danger"
                onClick={() => pickOption(() => onDangerSelect?.())}
              >
                <span className="morph-menu__row-label">{dangerLabel}</span>
                <span className="morph-menu__row-icon morph-menu__row-icon--light" aria-hidden>
                  <Trash2 size={20} strokeWidth={2} />
                </span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                className="morph-menu__row"
                onClick={() => pickOption(() => onNewAppointment?.())}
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
                onClick={() => pickOption(() => onNewTask?.())}
              >
                <span className="morph-menu__row-label">Nouvelle tâche</span>
                <span className="morph-menu__row-icon" aria-hidden>
                  <CheckCircle size={20} strokeWidth={2} />
                </span>
              </button>
            </>
          )}
        </motion.div>
      </motion.div>
    </>
  );

  return isLight ? createPortal(menu, document.body) : menu;
}