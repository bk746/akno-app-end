import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Calendar, CheckCircle } from "lucide-react";
import "./MorphMenu.css";

const PANEL_WIDTH = 220;
const SPRING = {
  type: "spring" as const,
  stiffness: 420,
  damping: 30,
  mass: 0.8,
};

const AFTER_CLOSE_MS = 320;

type MorphMenuProps = {
  open: boolean;
  onClose: () => void;
  getAnchor: () => HTMLElement | null;
  onNewAppointment: () => void;
  onNewTask: () => void;
};

type MorphMenuPanelProps = {
  anchorRect: DOMRect;
  showContent: boolean;
  onClose: () => void;
  onPickAppointment: () => void;
  onPickTask: () => void;
};

function MorphMenuPanel({
  anchorRect,
  showContent,
  onClose,
  onPickAppointment,
  onPickTask,
}: MorphMenuPanelProps) {
  const measureRef = useRef<HTMLDivElement>(null);
  const [openHeight, setOpenHeight] = useState(anchorRect.height);

  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    setOpenHeight(el.scrollHeight);
  }, []);

  const closed = {
    top: anchorRect.top,
    left: anchorRect.left,
    width: anchorRect.width,
    height: anchorRect.height,
    borderRadius: 18,
  };

  const opened = {
    top: anchorRect.top,
    left: anchorRect.right - PANEL_WIDTH,
    width: PANEL_WIDTH,
    height: openHeight,
    borderRadius: 22,
  };

  return (
  <>
      <button
        type="button"
        className="morph-menu__overlay"
        aria-label="Fermer le menu"
        onClick={onClose}
      />
      <motion.div
        layout
        className="morph-menu__panel"
        role="menu"
        initial={closed}
        animate={opened}
        exit={closed}
        transition={SPRING}
      >
        <motion.div
          ref={measureRef}
          className="morph-menu__content"
          initial={{ opacity: 0 }}
          animate={{ opacity: showContent ? 1 : 0 }}
          exit={{ opacity: 0, transition: { duration: 0.06 } }}
        >
          <button
            type="button"
            role="menuitem"
            className="morph-menu__row"
            onClick={onPickAppointment}
          >
            <span>Nouveau rendez-vous</span>
            <span className="morph-menu__row-icon" aria-hidden>
              <Calendar size={18} strokeWidth={2} />
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="morph-menu__row"
            onClick={onPickTask}
          >
            <span>Nouvelle tâche</span>
            <span className="morph-menu__row-icon" aria-hidden>
              <CheckCircle size={18} strokeWidth={2} />
            </span>
          </button>
        </motion.div>
      </motion.div>
  </>
  );
}

export function MorphMenu({
  open,
  onClose,
  getAnchor,
  onNewAppointment,
  onNewTask,
}: MorphMenuProps) {
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  const [showContent, setShowContent] = useState(false);
  const anchorRectRef = useRef<DOMRect | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const el = getAnchor();
    if (!el) return;
    const rect = el.getBoundingClientRect();
    anchorRectRef.current = rect;
    setAnchorRect(rect);
  }, [open, getAnchor]);

  useEffect(() => {
    if (open) {
      setShowContent(false);
      const id = window.setTimeout(() => setShowContent(true), 80);
      return () => window.clearTimeout(id);
    }
    setShowContent(false);
  }, [open]);

  const pickAfterClose = (action: () => void) => {
    setShowContent(false);
    onClose();
    window.setTimeout(action, AFTER_CLOSE_MS);
  };

  return (
    <AnimatePresence>
      {open && anchorRect ? (
        <MorphMenuPanel
          key="morph-menu"
          anchorRect={anchorRectRef.current ?? anchorRect}
          showContent={showContent}
          onClose={() => {
            setShowContent(false);
            onClose();
          }}
          onPickAppointment={() => pickAfterClose(onNewAppointment)}
          onPickTask={() => pickAfterClose(onNewTask)}
        />
      ) : null}
    </AnimatePresence>
  );
}