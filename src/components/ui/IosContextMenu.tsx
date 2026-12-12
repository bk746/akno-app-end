import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  type Transition,
} from "motion/react";
import "../../pages/ChantierContextMenu.css";
import "./IosContextMenu.css";

/**
 * Menu contextuel iOS (appui long) partagé : Chantier, RDV, Devis, Factures, Relances.
 * Même animation que le menu historique des cartes Chantier (fond flouté, carte
 * mise en avant, menu flottant au-dessus ou en dessous selon la place).
 */

export type IosContextMenuItem = {
  key: string;
  label: string;
  icon: ReactNode;
  destructive?: boolean;
  onSelect: () => void;
};

export type IosContextMenuAnchor = {
  /** Identifiant stable de la carte (clé d'animation). */
  key: string;
  rect: DOMRect;
  card: ReactNode;
  /** Libellé accessibilité de la carte flottante (« Ouvrir … »). */
  cardLabel: string;
  menuLabel: string;
  items: IosContextMenuItem[];
  /** Appui sur la carte flottante : ferme puis ouvre la fiche. */
  onOpenCard?: () => void;
  /** Rayon de la carte au repos (0 = rangée de liste). */
  restRadius?: number;
  /** Rayon de la carte mise en avant. */
  liftedRadius?: number;
  /** Fond du conteneur de la carte flottante (blanc par défaut). */
  cardBackground?: string;
};

type IosContextMenuProps = {
  anchor: IosContextMenuAnchor | null;
  onClose: () => void;
  onExitComplete: () => void;
};

const CARD_SIDE_MARGIN = 16;
const MENU_WIDTH = 250;
const MENU_GAP = 8;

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

function menuPlacement(rect: DOMRect, itemCount: number): Placement {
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
  const menuHeight = itemCount * 44 + 2;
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

export function IosContextMenu({
  anchor,
  onClose,
  onExitComplete,
}: IosContextMenuProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const [session, setSession] = useState<IosContextMenuAnchor | null>(null);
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

  const placement = session
    ? menuPlacement(session.rect, session.items.length)
    : null;
  const openT = reduceMotion ? { duration: 0.15 } : OPEN_TRANSITION;
  const closeT = reduceMotion ? { duration: 0.18 } : CLOSE_TRANSITION;
  const restRadius = session?.restRadius ?? 0;
  const liftedRadius = session?.liftedRadius ?? 14;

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
      const open = session.onOpenCard;
      dismiss(open);
    },
    [dismiss, session],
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
          key={session.key}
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
            aria-label={session.cardLabel}
          >
            <motion.div
              className="chantier-ctx__card-shadow"
              style={
                session.cardBackground
                  ? { background: session.cardBackground }
                  : undefined
              }
              initial="hide"
              animate="show"
              exit="exitHide"
              variants={{
                hide: {
                  borderRadius: restRadius,
                  boxShadow: CARD_SHADOW_FLAT,
                },
                show: {
                  borderRadius: liftedRadius,
                  boxShadow: CARD_SHADOW_LIFTED,
                  transition: openT,
                },
                exitHide: {
                  borderRadius: restRadius,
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
            aria-label={session.menuLabel}
          >
            {session.items.map((item) => (
              <li key={item.key}>
                <button
                  type="button"
                  className={
                    item.destructive
                      ? "chantier-ctx__action chantier-ctx__action--destructive"
                      : "chantier-ctx__action"
                  }
                  onClick={() => {
                    dismiss(item.onSelect);
                  }}
                >
                  <span>{item.label}</span>
                  {item.icon}
                </button>
              </li>
            ))}
          </motion.ul>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

type IosDeleteConfirmProps = {
  open: boolean;
  title: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
};

/** Feuille d'action iOS de confirmation (même rendu que la suppression d'un chantier). */
export function IosDeleteConfirm({
  open,
  title,
  confirmLabel = "Supprimer",
  onCancel,
  onConfirm,
}: IosDeleteConfirmProps) {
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
            {title}
          </p>
          <button
            type="button"
            className="chantier-ctx-delete__danger"
            onClick={onConfirm}
          >
            {confirmLabel}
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

/* ---------- Appui long délégué : toute carte portant data-ctx-id ---------- */

const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_PX = 10;

export type LongPressMenuConfig = Omit<
  IosContextMenuAnchor,
  "key" | "rect" | "card"
>;

/** Copie visuelle exacte de la carte touchée, affichée dans la carte flottante. */
function ClonedCard({ source }: { source: HTMLElement }) {
  const hostRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const clone = source.cloneNode(true) as HTMLElement;
    clone.removeAttribute("data-ctx-id");
    clone.removeAttribute("id");
    clone.setAttribute("aria-hidden", "true");
    clone.tabIndex = -1;
    clone.style.visibility = "visible";
    clone.style.margin = "0";
    clone.style.width = "100%";
    clone.style.height = "100%";
    clone.style.boxSizing = "border-box";
    clone.style.pointerEvents = "none";
    host.appendChild(clone);
    return () => {
      clone.remove();
    };
  }, [source]);
  return <div ref={hostRef} style={{ width: "100%", height: "100%" }} />;
}

function blockNativeMenu(e: SyntheticEvent) {
  e.preventDefault();
}

type LongPressMenuAreaProps = {
  children: ReactNode;
  /** Actions de la carte (null = pas de menu pour cet élément). */
  getMenu: (id: string) => LongPressMenuConfig | null;
};

/**
 * Enveloppe sans boîte (display: contents) : un appui long de 500 ms sur un élément
 * [data-ctx-id] ouvre le menu contextuel iOS. Un déplacement > 10 px ou un scroll
 * annule ; le clic de relâchement est bloqué pour ne pas ouvrir la fiche.
 */
export function LongPressMenuArea({ children, getMenu }: LongPressMenuAreaProps) {
  const [anchor, setAnchor] = useState<IosContextMenuAnchor | null>(null);
  const suppressClickRef = useRef(false);
  const hiddenElRef = useRef<HTMLElement | null>(null);
  const getMenuRef = useRef(getMenu);
  getMenuRef.current = getMenu;
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(
    () => () => {
      cleanupRef.current?.();
      if (hiddenElRef.current) hiddenElRef.current.style.visibility = "";
    },
    [],
  );

  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (hiddenElRef.current) return;
      const target = e.target as Element | null;
      const el = target?.closest<HTMLElement>("[data-ctx-id]");
      if (!el || !e.currentTarget.contains(el)) return;
      const id = el.dataset.ctxId;
      if (!id) return;

      cleanupRef.current?.();
      let timer: ReturnType<typeof setTimeout> | null = null;
      const startX = e.clientX;
      const startY = e.clientY;
      let moved = false;

      const clear = () => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        window.removeEventListener("scroll", onScroll, true);
        cleanupRef.current = null;
      };

      const onScroll = () => {
        moved = true;
        clear();
      };

      const onMove = (ev: globalThis.PointerEvent) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_PX) {
          moved = true;
          clear();
        }
      };

      const onUp = () => {
        clear();
      };

      timer = setTimeout(() => {
        timer = null;
        if (moved || !el.isConnected) return;
        const config = getMenuRef.current(id);
        if (!config || config.items.length === 0) return;
        try {
          navigator.vibrate?.(10);
        } catch {
          /* ignore */
        }
        suppressClickRef.current = true;
        const rect = el.getBoundingClientRect();
        hiddenElRef.current = el;
        el.style.visibility = "hidden";
        setAnchor({
          ...config,
          key: id,
          rect,
          card: <ClonedCard source={el} />,
        });
      }, LONG_PRESS_MS);
      cleanupRef.current = clear;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
      window.addEventListener("scroll", onScroll, true);
    },
    [],
  );

  const onClickCapture = useCallback((e: MouseEvent<HTMLDivElement>) => {
    if (!suppressClickRef.current) return;
    /* Les clics du menu (portail) remontent l'arbre React : on ne bloque que la carte. */
    if (!e.currentTarget.contains(e.target as Node)) return;
    suppressClickRef.current = false;
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const closeMenu = useCallback(() => {
    setAnchor(null);
  }, []);

  const handleExitComplete = useCallback(() => {
    if (hiddenElRef.current) hiddenElRef.current.style.visibility = "";
    hiddenElRef.current = null;
    suppressClickRef.current = false;
  }, []);

  return (
    <div
      className="ios-ctx-area"
      onPointerDown={onPointerDown}
      onClickCapture={onClickCapture}
      onContextMenu={blockNativeMenu}
    >
      {children}
      <IosContextMenu
        anchor={anchor}
        onClose={closeMenu}
        onExitComplete={handleExitComplete}
      />
    </div>
  );
}
