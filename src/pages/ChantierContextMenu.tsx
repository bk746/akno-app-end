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

const LONG_MENU_EXIT_MS = 0.2;

function menuPlacement(rect: DOMRect) {
  const margin = 16;
  const gap = 8;
  const maxW = Math.min(400, window.innerWidth - margin * 2);
  const width = Math.min(maxW, rect.width);
  const left = Math.min(
    Math.max(margin, rect.left + (rect.width - width) / 2),
    window.innerWidth - margin - width,
  );
  let top = rect.bottom + gap;
  const menuEstimate = 44 * 3 + 2;
  if (top + menuEstimate > window.innerHeight - margin) {
    top = Math.max(margin, rect.top - gap - menuEstimate);
  }
  return {
    card: {
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
    },
    menu: { top, left, width },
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
          transition={
            reduceMotion
              ? { duration: 0.15 }
              : { duration: LONG_MENU_EXIT_MS, ease: [0.32, 0.72, 0, 1] }
          }
          onClick={onClose}
        >
          <div className="chantier-ctx__backdrop" aria-hidden />
          <motion.div
            className="chantier-ctx__card-float"
            style={{
              top: placement.card.top,
              left: placement.card.left,
              width: placement.card.width,
            }}
            initial={{ scale: 1 }}
            animate={{ scale: reduceMotion ? 1 : 1.03 }}
            exit={{ scale: 1 }}
            transition={reduceMotion ? { duration: 0.15 } : MOTION_SPRING_SOFT}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="chantier-ctx__card-shadow">{anchor.card}</div>
          </motion.div>
          <motion.menu
            className="chantier-ctx__menu"
            style={{
              top: placement.menu.top,
              left: placement.menu.left,
              width: placement.menu.width,
            }}
            initial={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 6, scale: 0.98 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 4, scale: 0.98 }
            }
            transition={
              reduceMotion
                ? { duration: 0.15 }
                : { ...MOTION_SPRING_SOFT, opacity: { duration: 0.18 } }
            }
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
          </motion.menu>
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