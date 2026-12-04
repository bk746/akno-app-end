import {
  useCallback,
  useEffect,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  type Transition,
} from "motion/react";
import { Pencil, Star, Trash2 } from "lucide-react";
import type { Chantier } from "../store/chantiers";
import "./ChantierContextMenu.css";

export type ChantierContextMenuAnchor = {
  chantier: Chantier;
  rect: DOMRect;
  card: ReactNode;
};

type ChantierContextMenuProps = {
  anchor: ChantierContextMenuAnchor | null;
  onClose: () => void;
  onOpenChantier: (chantier: Chantier) => void;
  onEdit: (chantier: Chantier) => void;
  onToggleFavorite: (chantier: Chantier) => void;
  onDelete: (chantier: Chantier) => void;
};

const CARD_SIDE_MARGIN = 16;
const MENU_WIDTH = 250;
const MENU_GAP = 8;
const MENU_ITEM_COUNT = 3;

/** ~220 ms, spring critiquement amorti (sans rebond). */
const OPEN_TRANSITION: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 44,
  mass: 1,
};

const CLOSE_TRANSITION: Transition = {
  duration: 0.18,
  ease: [0.32, 0.72, 0, 1],
};

function menuPlacement(rect: DOMRect) {
  const cardLeft = CARD_SIDE_MARGIN;
  const cardWidth = window.innerWidth - CARD_SIDE_MARGIN * 2;
  const cardTop = rect.top;
  const cardHeight = rect.height;
  const menuLeft = cardLeft;
  const menuHeight = MENU_ITEM_COUNT * 44 + 2;
  let menuBelow = true;
  let menuTop = cardTop + cardHeight + MENU_GAP;
  if (menuTop + menuHeight > window.innerHeight - CARD_SIDE_MARGIN) {
    menuBelow = false;
    menuTop = cardTop - MENU_GAP - menuHeight;
  }
  const menuTransformOrigin = menuBelow ? "0% 0%" : "0% 100%";

  return {
    card: {
      top: cardTop,
      left: cardLeft,
      width: cardWidth,
      height: cardHeight,
    },
    menu: { top: menuTop, left: menuLeft, width: MENU_WIDTH, menuTransformOrigin },
  };
}

export function ChantierContextMenu({
  anchor,
  onClose,
  onOpenChantier,
  onEdit,
  onToggleFavorite,
  onDelete,
}: ChantierContextMenuProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const [session, setSession] = useState<ChantierContextMenuAnchor | null>(null);
  const [present, setPresent] = useState(false);

  useEffect(() => {
    if (anchor) {
      setSession(anchor);
      setPresent(true);
      return;
    }
    setPresent(false);
  }, [anchor]);

  const placement = session ? menuPlacement(session.rect) : null;
  const favori = Boolean(session?.chantier.favori);
  const openT = reduceMotion ? { duration: 0.15 } : OPEN_TRANSITION;
  const closeT = reduceMotion ? { duration: 0.12 } : CLOSE_TRANSITION;

  useEffect(() => {
    if (!session) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [session]);

  const dismiss = useCallback(() => {
    onClose();
  }, [onClose]);

  const handleExitComplete = useCallback(() => {
    setSession(null);
  }, []);

  const stopMenuBubble = useCallback((e: PointerEvent | MouseEvent) => {
    e.stopPropagation();
  }, []);

  const handleBackdropDismiss = useCallback(
    (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      dismiss();
    },
    [dismiss],
  );

  const handleCardOpen = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      if (!session) return;
      const chantier = session.chantier;
      dismiss();
      onOpenChantier(chantier);
    },
    [dismiss, onOpenChantier, session],
  );

  return createPortal(
    <AnimatePresence onExitComplete={handleExitComplete}>
      {present && session && placement ? (
        <motion.div
          key={session.chantier.id}
          className="chantier-ctx"
          role="presentation"
          initial="initial"
          animate="animate"
          exit="exit"
          variants={{
            initial: {},
            animate: { transition: { staggerChildren: 0, delayChildren: 0 } },
            exit: { transition: { staggerChildren: 0, delayChildren: 0 } },
          }}
        >
          <motion.button
            type="button"
            className="chantier-ctx__backdrop"
            aria-label="Fermer le menu"
            variants={{
              initial: { opacity: 0 },
              animate: {
                opacity: 1,
                transition: openT,
              },
              exit: {
                opacity: 0,
                transition: closeT,
              },
            }}
            onPointerDown={handleBackdropDismiss}
            onClick={handleBackdropDismiss}
          />
          <motion.div
            className="chantier-ctx__card-float"
            style={{
              top: placement.card.top,
              left: placement.card.left,
              width: placement.card.width,
              height: placement.card.height,
            }}
            variants={{
              initial: { scale: 1, y: 0 },
              animate: {
                scale: reduceMotion ? 1 : 1.03,
                y: reduceMotion ? 0 : -4,
                transition: openT,
              },
              exit: {
                scale: 1,
                y: 0,
                transition: closeT,
              },
            }}
            onPointerDown={handleCardOpen}
            onClick={handleCardOpen}
            role="button"
            tabIndex={0}
            aria-label={`Ouvrir ${session.chantier.title}`}
          >
            <div className="chantier-ctx__card-shadow">{session.card}</div>
          </motion.div>
          <motion.ul
            className="chantier-ctx__menu"
            style={{
              top: placement.menu.top,
              left: placement.menu.left,
              width: placement.menu.width,
              transformOrigin: placement.menu.menuTransformOrigin,
            }}
            variants={{
              initial: { opacity: 0, scale: 0.6 },
              animate: {
                opacity: 1,
                scale: 1,
                transition: openT,
              },
              exit: {
                opacity: 0,
                scale: 0.6,
                transition: closeT,
              },
            }}
            onPointerDown={stopMenuBubble}
            onClick={stopMenuBubble}
            onContextMenu={(e) => e.preventDefault()}
            aria-label="Actions chantier"
          >
            <li>
              <button
                type="button"
                className="chantier-ctx__action"
                onClick={() => {
                  onEdit(session.chantier);
                  dismiss();
                }}
              >
                <span>Modifier</span>
                <Pencil size={20} strokeWidth={2} aria-hidden />
              </button>
            </li>
            <li>
              <button
                type="button"
                className="chantier-ctx__action"
                onClick={() => {
                  onToggleFavorite(session.chantier);
                  dismiss();
                }}
              >
                <span>
                  {favori ? "Retirer des favoris" : "Ajouter aux favoris"}
                </span>
                <Star
                  size={20}
                  strokeWidth={2}
                  fill={favori ? "currentColor" : "none"}
                  aria-hidden
                />
              </button>
            </li>
            <li>
              <button
                type="button"
                className="chantier-ctx__action chantier-ctx__action--destructive"
                onClick={() => {
                  onDelete(session.chantier);
                  dismiss();
                }}
              >
                <span>Supprimer</span>
                <Trash2 size={20} strokeWidth={2} aria-hidden />
              </button>
            </li>
          </motion.ul>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

type DeleteConfirmProps = {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export function ChantierDeleteConfirm({
  open,
  onCancel,
  onConfirm,
}: DeleteConfirmProps) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!open) {
      setShown(false);
      return;
    }
    const id = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(id);
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      role="presentation"
      className={`chantier-ctx-delete${shown ? " chantier-ctx-delete--shown" : ""}`}
      onClick={onCancel}
    >
      <div
        role="alertdialog"
        aria-labelledby="chantier-ctx-delete-title"
        className="chantier-ctx-delete__sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="chantier-ctx-delete__group">
          <p
            id="chantier-ctx-delete-title"
            className="chantier-ctx-delete__title"
          >
            Supprimer ce chantier ?
          </p>
          <button
            type="button"
            className="chantier-ctx-delete__danger"
            onClick={onConfirm}
          >
            Supprimer
          </button>
        </div>
        <button
          type="button"
          className="chantier-ctx-delete__cancel"
          onClick={onCancel}
        >
          Annuler
        </button>
      </div>
    </div>,
    document.body,
  );
}