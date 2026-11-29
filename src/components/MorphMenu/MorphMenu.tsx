import { useLayoutEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Calendar, CheckCircle } from "lucide-react";
import "./MorphMenu.css";

const PANEL_WIDTH = 250;
const ROW_HEIGHT = 50;
const SEPARATOR_HEIGHT = 0.5;
const BORDER_WIDTH = 0.5;
const PANEL_HEIGHT = ROW_HEIGHT * 2 + SEPARATOR_HEIGHT + BORDER_WIDTH * 2;

const SPRING = { type: "spring" as const, stiffness: 500, damping: 38 };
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

type Geometry = {
  closed: Frame;
  opened: Frame;
};

function measureGeometry(anchor: HTMLElement): Geometry {
  const vw = window.innerWidth;
  const btn = anchor.getBoundingClientRect();
  const pill = (anchor.closest(".top-bar__pill") ?? anchor).getBoundingClientRect();
  const maxWidth = Math.max(btn.width, pill.right - vw / 2);
  return {
    closed: {
      top: btn.top,
      right: vw - btn.right,
      width: btn.width,
      height: btn.height,
    },
    opened: {
      top: pill.top,
      right: vw - pill.right,
      width: Math.min(PANEL_WIDTH, maxWidth),
      height: PANEL_HEIGHT,
    },
  };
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
  const [geometry, setGeometry] = useState<Geometry | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const anchor = getAnchor();
    if (!anchor) return;
    setGeometry(measureGeometry(anchor));
    pressAnchor(anchor);
  }, [open, getAnchor]);

  const pickAfterClose = (action: () => void) => {
    onClose();
    window.setTimeout(action, AFTER_CLOSE_MS);
  };

  return (
    <AnimatePresence>
      {open && geometry ? (
        <>
          <button
            key="morph-menu-overlay"
            type="button"
            className="morph-menu__overlay"
            aria-label="Fermer le menu"
            onClick={onClose}
          />
          <motion.div
            key="morph-menu-panel"
            className="morph-menu__panel"
            role="menu"
            initial={geometry.closed}
            animate={geometry.opened}
            exit={geometry.closed}
            transition={SPRING}
          >
            <motion.div
              className="morph-menu__content"
              style={{ width: geometry.opened.width - BORDER_WIDTH * 2 }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: 0.15, delay: 0.1 } }}
              exit={{ opacity: 0, transition: { duration: 0.08 } }}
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
      ) : null}
    </AnimatePresence>
  );
}