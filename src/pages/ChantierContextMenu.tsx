import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Pencil, Star, Trash2 } from "lucide-react";
import { MOTION_SPRING_SOFT } from "../lib/motion";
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
  onEdit: (chantier: Chantier) => void;
  onToggleFavorite: (chantier: Chantier) => void;
  onDelete: (chantier: Chantier) => void;
};

const CARD_SIDE_MARGIN = 16;
const MENU_WIDTH = 250;
const MENU_GAP = 8;
const MENU_ITEM_COUNT = 3;

const MENU_SPRING = {
  type: "spring" as const,
  stiffness: 520,
  damping: 34,
  mass: 0.85,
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
  onEdit,
  onToggleFavorite,
  onDelete,
}: ChantierContextMenuProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const placement = anchor ? menuPlacement(anchor.rect) : null;
  const favori = Boolean(anchor?.chantier.favori);

  useEffect(() => {
    if (!anchor) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [anchor]);

  const menuMotion = reduceMotion
    ? {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        exit: { opacity: 0 },
        transition: { duration: 0.15 },
      }
    : {
        initial: { opacity: 0, scale: 0.6 },
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0, scale: 0.6 },
        transition: MENU_SPRING,
      };

  const cardMotion = reduceMotion
    ? {
        initial: { scale: 1, y: 0 },
        animate: { scale: 1, y: 0 },
        exit: { scale: 1, y: 0 },
        transition: { duration: 0.15 },
      }
    : {
        initial: { scale: 1, y: 0 },
        animate: { scale: 1.03, y: -4 },
        exit: { scale: 1, y: 0 },
        transition: MOTION_SPRING_SOFT,
      };

  return createPortal(
    <AnimatePresence>
      {anchor && placement ? (
        <motion.div
          key={anchor.chantier.id}
          className="chantier-ctx"
          role="presentation"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0.12 : 0.22 }}
          onClick={onClose}
        >
          <div className="chantier-ctx__backdrop" aria-hidden />
          <motion.div
            className="chantier-ctx__card-float"
            style={{
              top: placement.card.top,
              left: placement.card.left,
              width: placement.card.width,
              height: placement.card.height,
            }}
            {...cardMotion}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="chantier-ctx__card-shadow">{anchor.card}</div>
          </motion.div>
          <motion.ul
            className="chantier-ctx__menu"
            style={{
              top: placement.menu.top,
              left: placement.menu.left,
              width: placement.menu.width,
              transformOrigin: placement.menu.menuTransformOrigin,
            }}
            {...menuMotion}
            onClick={(e) => e.stopPropagation()}
            aria-label="Actions chantier"
          >
            <li>
              <button
                type="button"
                className="chantier-ctx__action"
                onClick={() => {
                  onEdit(anchor.chantier);
                  onClose();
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
                  onToggleFavorite(anchor.chantier);
                  onClose();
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
                  onDelete(anchor.chantier);
                  onClose();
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