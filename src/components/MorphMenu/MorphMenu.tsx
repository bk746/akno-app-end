import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import "./MorphMenu.css";

const PANEL_WIDTH = 240;
const PANEL_PADDING_Y = 16;

const MORPH_SPRING = {
  type: "spring" as const,
  stiffness: 380,
  damping: 28,
  mass: 0.9,
};

const PRESS_SPRING = {
  type: "spring" as const,
  stiffness: 680,
  damping: 32,
  mass: 0.45,
};

const CLOSE_SCALE_SPRING = {
  type: "spring" as const,
  stiffness: 380,
  damping: 24,
  mass: 0.9,
};

const AFTER_CLOSE_MS = 380;

const TEXT_OPEN = { duration: 0.18, delay: 0.06, ease: [0.25, 0.1, 0.25, 1] as const };
const TEXT_CLOSE = { duration: 0.1, delay: 0, ease: [0.25, 0.1, 0.25, 1] as const };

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

function anchorRight(anchorRect: DOMRect) {
  return typeof window !== "undefined"
    ? window.innerWidth - anchorRect.right
    : 0;
}

function MorphMenuPanel({
  anchorRect,
  showContent,
  onClose,
  onPickAppointment,
  onPickTask,
}: MorphMenuPanelProps) {
  const measureRef = useRef<HTMLDivElement>(null);
  const [openHeight, setOpenHeight] = useState(
    anchorRect.height + PANEL_PADDING_Y,
  );
  const [morphPhase, setMorphPhase] = useState<"press" | "open">("press");

  const right = anchorRight(anchorRect);
  const closedWidth = anchorRect.width;
  const closedHeight = anchorRect.height;

  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    setOpenHeight(el.scrollHeight + PANEL_PADDING_Y);
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => setMorphPhase("open"), 72);
    return () => window.clearTimeout(id);
  }, []);

  const sharedTop = anchorRect.top;
  const borderRadius = 26;

  const closedFrame = {
    top: sharedTop,
    right,
    width: closedWidth,
    height: closedHeight,
    borderRadius,
  };

  const openFrame = {
    top: sharedTop,
    right,
    width: PANEL_WIDTH,
    height: openHeight,
    borderRadius,
  };

  const isPress = morphPhase === "press";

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
        style={{ transformOrigin: "top right" }}
        initial={{
          ...closedFrame,
          scale: 1,
        }}
        animate={{
          ...(isPress ? closedFrame : openFrame),
          scale: isPress ? 1.12 : 1,
          transition: isPress ? PRESS_SPRING : MORPH_SPRING,
        }}
        exit={{
          ...closedFrame,
          scale: 1,
          transition: {
            top: MORPH_SPRING,
            right: MORPH_SPRING,
            width: MORPH_SPRING,
            height: MORPH_SPRING,
            borderRadius: MORPH_SPRING,
            scale: CLOSE_SCALE_SPRING,
          },
        }}
      >
        <motion.div
          className="morph-menu__content"
          initial={{ opacity: 0, filter: "blur(8px)" }}
          animate={
            showContent
              ? { opacity: 1, filter: "blur(0px)" }
              : { opacity: 0, filter: "blur(8px)" }
          }
          exit={{ opacity: 0, filter: "blur(8px)" }}
          transition={showContent ? TEXT_OPEN : TEXT_CLOSE}
        >
          <div ref={measureRef}>
            <button
              type="button"
              role="menuitem"
              className="morph-menu__row"
              onClick={onPickAppointment}
            >
              Nouveau rendez-vous
            </button>
            <button
              type="button"
              role="menuitem"
              className="morph-menu__row"
              onClick={onPickTask}
            >
              Nouvelle tâche
            </button>
          </div>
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
      const id = window.setTimeout(() => setShowContent(true), 60);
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