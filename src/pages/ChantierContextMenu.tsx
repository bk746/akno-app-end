import {
  useCallback,
  useEffect,
  useRef,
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
  onExitComplete: () => void;
  onOpenChantier: (chantier: Chantier) => void;
  onEdit: (chantier: Chantier) => void;
  onToggleFavorite: (chantier: Chantier) => void;
  onDelete: (chantier: Chantier) => void;
};

const CARD_SIDE_MARGIN = 16;
const MENU_WIDTH = 250;
const MENU_GAP = 8;
const MENU_ITEM_COUNT = 3;

const OPEN_TRANSITION: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 44,
  mass: 1,
};

/** ~250 ms, sans rebond. */
const CLOSE_TRANSITION: Transition = {
  type: "spring",
  stiffness: 400,
  damping: 38,
  mass: 1,
};

const CARD_SHADOW_LIFTED = "0 8px 30px rgba(0, 0, 0, 0.18)";
const CARD_SHADOW_FLAT = "0 0 0 rgba(0, 0, 0, 0)";

type Placement = {
  rest: { top: number; left: number; width: number; height: number };
  float: { top: number; left: number; width: number; height: number };
  menu: {
    top: number;
    left: number;
    width: number;
    menuTransformOrigin: string;
  };
};

function menuPlacement(rect: DOMRect): Placement {
  const rest = {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
  };
  const float = {
    top: rect.top,
    left: CARD_SIDE_MARGIN,
    width: window.innerWidth - CARD_SIDE_MARGIN * 2,
    height: rect.height,
  };
  const menuLeft = float.left;
  const menuHeight = MENU_ITEM_COUNT * 44 + 2;
  let menuBelow = true;
  let menuTop = float.top + float.height + MENU_GAP;
  if (menuTop + menuHeight > window.innerHeight - CARD_SIDE_MARGIN) {
    menuBelow = false;
    menuTop = float.top - MENU_GAP - menuHeight;
  }
  const menuTransformOrigin = menuBelow ? "0% 0%" : "0% 100%";

  return {
    rest,
    float,
    menu: {
      top: menuTop,
      left: menuLeft,
      width: MENU_WIDTH,
      menuTransformOrigin,
    },
  };
}

export function ChantierContextMenu({
  anchor,
  onClose,
  onExitComplete,
  onOpenChantier,
  onEdit,
  onToggleFavorite,
  onDelete,
}: ChantierContextMenuProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const [session, setSession] = useState<ChantierContextMenuAnchor | null>(null);
  const [present, setPresent] = useState(false);
  const cardOpenedRef = useRef(false);
  const pendingActionRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (anchor) {
      setSession(anchor);
      setPresent(true);
      cardOpenedRef.current = false;
      pendingActionRef.current = null;
      return;
    }
    setPresent(false);
  }, [anchor]);

  const placement = session ? menuPlacement(session.rect) : null;
  const favori = Boolean(session?.chantier.favori);
  const openT = reduceMotion ? { duration: 0.15 } : OPEN_TRANSITION;
  const closeT = reduceMotion ? { duration: 0.18 } : CLOSE_TRANSITION;

  useEffect(() => {
    if (!session) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [session]);

  const dismiss = useCallback((after?: () => void) => {
    pendingActionRef.current = after ?? null;
    onClose();
  }, [onClose]);

  const handleExitComplete = useCallback(() => {
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    setSession(null);
    onExitComplete();
    action?.();
  }, [onExitComplete]);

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
    (e: PointerEvent<HTMLDivElement> | MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      if (!session || cardOpenedRef.current) return;
      cardOpenedRef.current = true;
      const chantier = session.chantier;
      dismiss(() => {
        onOpenChantier(chantier);
      });
    },
    [dismiss, onOpenChantier, session],
  );

  const fadeLayerVariants = {
    hide: { opacity: 0 },
    show: {
      opacity: 1,
      transition: openT,
    },
    exitHide: {
      opacity: 0,
      transition: closeT,
    },
  };

  return createPortal(
    <AnimatePresence onExitComplete={handleExitComplete}>
      {present && session && placement ? (
        <motion.div
          key={session.chantier.id}
          className="chantier-ctx"
          role="presentation"
          initial="show"
          animate="show"
          exit="exitHide"
          variants={{
            show: {
              transition: { staggerChildren: 0, delayChildren: 0 },
            },
            exitHide: {
              transition: {
                when: "afterChildren",
                staggerChildren: 0,
                delayChildren: 0,
              },
            },
          }}
        >
          <motion.button
            type="button"
            className="chantier-ctx__backdrop"
            aria-label="Fermer le menu"
            initial="hide"
            animate="show"
            exit="exitHide"
            variants={fadeLayerVariants}
            onPointerDown={handleBackdropDismiss}
            onClick={handleBackdropDismiss}
          />
          <motion.div
            className="chantier-ctx__card-float"
            initial="hide"
            animate="show"
            exit="exitHide"
            variants={{
              hide: {
                top: placement.rest.top,
                left: placement.rest.left,
                width: placement.rest.width,
                height: placement.rest.height,
                scale: 1,
              },
              show: {
                top: placement.float.top,
                left: placement.float.left,
                width: placement.float.width,
                height: placement.float.height,
                scale: reduceMotion ? 1 : 1.03,
                transition: openT,
              },
              exitHide: {
                top: placement.rest.top,
                left: placement.rest.left,
                width: placement.rest.width,
                height: placement.rest.height,
                scale: 1,
                transition: closeT,
              },
            }}
            onPointerDown={handleCardOpen}
            onClick={handleCardOpen}
            role="button"
            tabIndex={0}
            aria-label={`Ouvrir ${session.chantier.title}`}
          >
            <motion.div
              className="chantier-ctx__card-shadow"
              initial="hide"
              animate="show"
              exit="exitHide"
              variants={{
                hide: {
                  borderRadius: 0,
                  boxShadow: CARD_SHADOW_FLAT,
                },
                show: {
                  borderRadius: 14,
                  boxShadow: CARD_SHADOW_LIFTED,
                  transition: openT,
                },
                exitHide: {
                  borderRadius: 0,
                  boxShadow: CARD_SHADOW_FLAT,
                  transition: closeT,
                },
              }}
            >
              {session.card}
            </motion.div>
          </motion.div>
          <motion.ul
            className="chantier-ctx__menu"
            style={{
              top: placement.menu.top,
              left: placement.menu.left,
              width: placement.menu.width,
              transformOrigin: placement.menu.menuTransformOrigin,
            }}
            initial="hide"
            animate="show"
            exit="exitHide"
            variants={{
              hide: { opacity: 0, scale: 0.6 },
              show: {
                opacity: 1,
                scale: 1,
                transition: openT,
              },
              exitHide: {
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
                  dismiss(() => onEdit(session.chantier));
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
                  dismiss(() => onToggleFavorite(session.chantier));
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
                  dismiss(() => onDelete(session.chantier));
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