import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
} from "motion/react";
import { ChevronRight, X } from "lucide-react";
import "./AccountPage.css";

const PAGE_SPRING = { type: "spring" as const, stiffness: 380, damping: 38 };
const DISMISS_THRESHOLD_PX = 96;
const DISMISS_VELOCITY = 0.65;

const DEMO_PROFILE = {
  name: "Keryan Bouzerda",
  company: "AKNO Artisan",
  initials: "KB",
} as const;

const MENU_PRIMARY = [
  "Abonnement",
  "Entreprise",
  "Équipe",
  "Notifications",
] as const;

const MENU_SECONDARY = ["Sécurité et Face ID", "Aide et contact"] as const;

export type AccountPageProps = {
  open: boolean;
  onClose: () => void;
};

function SettingsRow({ label }: { label: string }) {
  return (
    <button type="button" className="account-page__row">
      <span className="account-page__row-label">{label}</span>
      <ChevronRight
        className="account-page__chevron"
        size={14}
        strokeWidth={2.4}
        aria-hidden
      />
    </button>
  );
}

export function AccountPage({ open, onClose }: AccountPageProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const [mounted, setMounted] = useState(open);
  const panelRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const y = useMotionValue(0);
  const dismissingRef = useRef(false);
  const dragRef = useRef({
    active: false,
    pointerId: -1,
    startY: 0,
    startOffset: 0,
    lastY: 0,
    lastT: 0,
    velocity: 0,
  });

  useEffect(() => {
    if (open) {
      setMounted(true);
      dismissingRef.current = false;
    }
  }, [open]);

  const panelTravel = useCallback(() => {
    const panel = panelRef.current;
    if (!panel) return window.innerHeight;
    return panel.offsetHeight + 10;
  }, []);

  const finishClose = useCallback(() => {
    dismissingRef.current = false;
    setMounted(false);
    onClose();
  }, [onClose]);

  const animateClose = useCallback(() => {
    if (dismissingRef.current) return;
    dismissingRef.current = true;
    const travel = panelTravel();
    if (reduceMotion) {
      y.set(travel);
      finishClose();
      return;
    }
    void animate(y, travel, {
      ...PAGE_SPRING,
      onComplete: finishClose,
    });
  }, [finishClose, panelTravel, reduceMotion, y]);

  useEffect(() => {
    if (open || !mounted) return;
    animateClose();
  }, [open, mounted, animateClose]);

  useLayoutEffect(() => {
    if (!mounted || !open) return;
    const travel = panelTravel();
    if (reduceMotion) {
      y.set(0);
      return;
    }
    y.set(travel);
    const controls = animate(y, 0, PAGE_SPRING);
    return () => controls.stop();
  }, [mounted, open, panelTravel, reduceMotion, y]);

  const onHeaderPointerDown = (e: React.PointerEvent) => {
    if (dismissingRef.current) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const scrollTop = scrollRef.current?.scrollTop ?? 0;
    if (scrollTop > 0) return;
    const panel = panelRef.current;
    if (!panel) return;
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startY: e.clientY,
      startOffset: y.get(),
      lastY: e.clientY,
      lastT: e.timeStamp,
      velocity: 0,
    };
    panel.setPointerCapture(e.pointerId);
  };

  const onHeaderPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    const dy = e.clientY - drag.startY;
    if (dy < 0) {
      y.set(0);
      return;
    }
    const dt = Math.max(1, e.timeStamp - drag.lastT);
    drag.velocity = (e.clientY - drag.lastY) / dt;
    drag.lastY = e.clientY;
    drag.lastT = e.timeStamp;
    y.set(dy);
  };

  const endDrag = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    drag.active = false;
    try {
      panelRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const offset = y.get();
    if (
      offset > DISMISS_THRESHOLD_PX ||
      drag.velocity > DISMISS_VELOCITY
    ) {
      animateClose();
      return;
    }
    if (reduceMotion) {
      y.set(0);
      return;
    }
    void animate(y, 0, PAGE_SPRING);
  };

  const onScrollPointerDown = (e: React.PointerEvent) => {
    if ((scrollRef.current?.scrollTop ?? 0) > 0) return;
    onHeaderPointerDown(e);
  };

  if (!mounted) return null;

  const host =
    document.querySelector<HTMLElement>(".root") ?? document.body;

  return createPortal(
    <div className="account-page-host" role="dialog" aria-modal="true" aria-labelledby="account-page-title">
      <div className="account-page-peek" aria-hidden />
      <motion.div
        ref={panelRef}
        className="account-page-panel"
        style={{ y }}
      >
        <header
          className="account-page__header"
          onPointerDown={onHeaderPointerDown}
        >
          <h1 id="account-page-title" className="account-page__title">
            Compte
          </h1>
          <button
            type="button"
            className="account-page__close"
            aria-label="Fermer"
            onPointerUp={(e) => {
              e.stopPropagation();
              animateClose();
            }}
          >
            <X size={20} strokeWidth={2.25} aria-hidden />
          </button>
        </header>

        <div
          ref={scrollRef}
          className="account-page__scroll"
          onPointerDown={onScrollPointerDown}
          onPointerMove={onHeaderPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <div className="account-page__content">
            <button
              type="button"
              className="account-page__card account-page__profile"
            >
              <span className="account-page__avatar" aria-hidden>
                {DEMO_PROFILE.initials}
              </span>
              <span className="account-page__profile-text">
                <span className="account-page__profile-name">
                  {DEMO_PROFILE.name}
                </span>
                <span className="account-page__profile-company">
                  {DEMO_PROFILE.company}
                </span>
              </span>
              <ChevronRight
                className="account-page__chevron"
                size={14}
                strokeWidth={2.4}
                aria-hidden
              />
            </button>

            <div className="account-page__group">
              <section className="account-page__card" aria-label="Organisation">
                {MENU_PRIMARY.map((label) => (
                  <SettingsRow key={label} label={label} />
                ))}
              </section>
              <p className="account-page__footnote">
                Gérez votre abonnement, votre entreprise et les notifications de
                l&apos;équipe.
              </p>
            </div>

            <div className="account-page__group">
              <section className="account-page__card" aria-label="Assistance">
                {MENU_SECONDARY.map((label) => (
                  <SettingsRow key={label} label={label} />
                ))}
              </section>
              <p className="account-page__footnote">
                Sécurisez votre compte ou contactez le support AKNO.
              </p>
            </div>

            <section className="account-page__card account-page__card--solo">
              <button type="button" className="account-page__logout">
                Se déconnecter
              </button>
            </section>
          </div>
        </div>
      </motion.div>
    </div>,
    host,
  );
}