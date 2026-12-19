import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { ChevronLeft } from "lucide-react";
import { PrimaryButton } from "../ui/PrimaryButton";
import { installIosDocumentScrollLock } from "../../onboarding/iosDocumentScrollLock";
import {
  SETUP_SHEET_EXIT_TRANSITION,
  SetupPressable,
  getStepDimVariants,
  getStepVariants,
  setupAppearProps,
  setupFlowTransition,
  setupSheetTransition,
  type SetupFlowStep,
} from "./SetupFlowShell";
import { applySetupFlowStatusBar, restoreTabStatusBar } from "./setupStatusBar";
import { revealField } from "./facturationScroll";

const GRAY = "#f2f2f7";
const KEYBOARD_MIN = 80;

type FacturationShellProps = {
  reduceMotion: boolean;
  steps: SetupFlowStep[];
  step: number;
  navDir: number;
  onBack: () => void;
  titleId: string;
  renderHero: (step: SetupFlowStep) => ReactNode;
  titleAppearExtra?: number;
  subtitleAppearExtra?: number;
  saveBanner?: { message: string; onRetry: () => void } | null;
  children: ReactNode;
  footer: ReactNode;
};

/**
 * Coquille de la configuration Facturation : racine fixed plein écran (fond gris clair),
 * barre du haut fixe, zone de contenu seule à défiler, pied de page dessous.
 * Le clavier ne déplace rien : le pied de page reste derrière lui et seule la zone
 * de contenu défile (minimum nécessaire) pour garder le champ actif visible.
 */
export function FacturationShell({
  reduceMotion,
  steps,
  step,
  navDir,
  onBack,
  titleId,
  renderHero,
  titleAppearExtra = 0,
  subtitleAppearExtra = 0,
  saveBanner,
  children,
  footer,
}: FacturationShellProps) {
  const current = steps[step] ?? steps[0]!;
  const stepVariants = useMemo(() => getStepVariants(reduceMotion), [reduceMotion]);
  const dimVariants = useMemo(() => getStepDimVariants(reduceMotion), [reduceMotion]);
  const stepTransition = useMemo(() => setupFlowTransition(reduceMotion), [reduceMotion]);
  const flowTransition = useMemo(() => setupSheetTransition(reduceMotion), [reduceMotion]);

  const rootRef = useRef<HTMLDivElement>(null);
  const baseHeightRef = useRef(typeof window === "undefined" ? 0 : window.innerHeight);
  const [fullHeight, setFullHeight] = useState(baseHeightRef.current);
  const [keyboard, setKeyboard] = useState(0);
  const hasLeftFirstStep = useRef(false);
  const playIntroAppear = step === 0 && !hasLeftFirstStep.current;
  const keyboardOpen = keyboard > 0;

  useEffect(() => {
    if (step !== 0) hasLeftFirstStep.current = true;
  }, [step]);

  useEffect(() => {
    applySetupFlowStatusBar();
    return () => restoreTabStatusBar();
  }, []);

  /** Le document ne défile jamais (iOS le fait au focus) et le fond derrière le clavier reste gris clair. */
  useEffect(() => {
    const release = installIosDocumentScrollLock();
    const html = document.documentElement;
    const body = document.body;
    const snap = {
      htmlBg: html.style.backgroundColor,
      bodyBg: body.style.backgroundColor,
      htmlOverscroll: html.style.overscrollBehavior,
      bodyOverscroll: body.style.overscrollBehavior,
    };
    html.style.backgroundColor = GRAY;
    body.style.backgroundColor = GRAY;
    html.style.overscrollBehavior = "none";
    body.style.overscrollBehavior = "none";
    return () => {
      release();
      html.style.backgroundColor = snap.htmlBg;
      body.style.backgroundColor = snap.bodyBg;
      html.style.overscrollBehavior = snap.htmlOverscroll;
      body.style.overscrollBehavior = snap.bodyOverscroll;
    };
  }, []);

  /** Hauteur stable de l'écran (jamais réduite par le clavier) et hauteur du clavier. */
  useEffect(() => {
    const vv = window.visualViewport;
    const sync = () => {
      baseHeightRef.current = Math.max(baseHeightRef.current, window.innerHeight);
      const base = baseHeightRef.current;
      setFullHeight(base);
      const inset = vv ? Math.round(base - vv.height - vv.offsetTop) : 0;
      setKeyboard(inset > KEYBOARD_MIN ? inset : 0);
    };
    sync();
    vv?.addEventListener("resize", sync);
    vv?.addEventListener("scroll", sync);
    window.addEventListener("resize", sync);
    return () => {
      vv?.removeEventListener("resize", sync);
      vv?.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
    };
  }, []);

  /** Au focus : défilement de la zone de contenu uniquement, au minimum, sans animation. */
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const timers: number[] = [];
    const isField = (el: EventTarget | null): el is HTMLElement =>
      el instanceof HTMLElement &&
      el.matches(
        'input:not([type="file"]):not([type="color"]):not([type="checkbox"]), textarea, select',
      );
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!isField(target)) return;
      const run = () => {
        if (document.activeElement === target) revealField(target);
      };
      run();
      requestAnimationFrame(run);
      [60, 160, 320, 500].forEach((ms) => timers.push(window.setTimeout(run, ms)));
    };
    root.addEventListener("focusin", onFocusIn);
    return () => {
      root.removeEventListener("focusin", onFocusIn);
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  /** Le clavier a fini de s'ouvrir : recaler le champ actif. */
  useEffect(() => {
    if (!keyboardOpen) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && rootRef.current?.contains(active)) revealField(active);
  }, [keyboard, keyboardOpen]);

  const appear = (index: number, extra = 0) =>
    playIntroAppear ? setupAppearProps(index, reduceMotion, extra) : {};

  return createPortal(
    <motion.div
      ref={rootRef}
      className={`reception-setup facturation-setup__root${reduceMotion ? " reception-setup--reduce" : ""}`}
      data-keyboard={keyboardOpen ? "open" : "closed"}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      initial={reduceMotion ? { opacity: 0 } : { y: "100%" }}
      animate={reduceMotion ? { opacity: 1 } : { y: 0 }}
      exit={
        reduceMotion
          ? { opacity: 0, transition: { duration: 0.2 } }
          : { y: "100%", transition: SETUP_SHEET_EXIT_TRANSITION }
      }
      transition={flowTransition}
      style={
        {
          "--fact-h": `${fullHeight}px`,
          "--fact-kb": `${keyboard}px`,
        } as CSSProperties
      }
    >
      <header className="reception-setup__top facturation-setup__top">
        {current.id !== "done" ? (
          <SetupPressable
            type="button"
            reduceMotion={reduceMotion}
            className="reception-setup__back"
            onClick={onBack}
            aria-label="Retour"
          >
            <ChevronLeft size={28} strokeWidth={2.2} aria-hidden />
          </SetupPressable>
        ) : (
          <div className="reception-setup__back" aria-hidden />
        )}
        <div className="reception-setup__progress">
          <div
            className="reception-setup__progress-track"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={steps.length}
            aria-valuenow={step + 1}
            aria-label={`Étape ${step + 1} sur ${steps.length}`}
          >
            <motion.div
              className="reception-setup__progress-fill"
              style={{ transformOrigin: "left center" }}
              initial={false}
              animate={{ scaleX: (step + 1) / steps.length }}
              transition={
                reduceMotion
                  ? { duration: 0.2, ease: [0.25, 0.1, 0.25, 1] }
                  : { type: "spring", visualDuration: 0.5, bounce: 0 }
              }
            />
          </div>
        </div>
        <div className="reception-setup__top-trailing reception-setup__top-trailing--spacer" aria-hidden />
      </header>
      {saveBanner ? (
        <div className="reception-setup__save-banner" role="alert">
          <span className="reception-setup__save-banner-text">{saveBanner.message}</span>
          <PrimaryButton
            variant="plain"
            className="reception-setup__save-banner-retry"
            onClick={saveBanner.onRetry}
          >
            Réessayer
          </PrimaryButton>
        </div>
      ) : null}
      <div className="reception-setup__viewport facturation-setup__viewport">
        <AnimatePresence mode="sync" custom={navDir} initial={false}>
          <motion.section
            key={current.id}
            custom={navDir}
            variants={stepVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={stepTransition}
            className="reception-setup__screen facturation-setup__screen"
            onScroll={(event) => {
              event.currentTarget.style.setProperty(
                "--screen-scroll",
                `${event.currentTarget.scrollTop}px`,
              );
            }}
          >
            <motion.div
              className="reception-setup__screen-dim"
              custom={navDir}
              variants={dimVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              transition={stepTransition}
              aria-hidden
            />
            <div className="reception-setup__screen-stack">
              {playIntroAppear ? (
                <>
                  <motion.div className="reception-setup__screen-hero" {...appear(0)}>
                    {renderHero(current)}
                  </motion.div>
                  <motion.h2
                    id={titleId}
                    className="reception-setup__title"
                    {...appear(1, titleAppearExtra)}
                  >
                    {current.title}
                  </motion.h2>
                  <motion.p
                    className="reception-setup__subtitle"
                    {...appear(2, subtitleAppearExtra)}
                  >
                    {current.subtitle}
                  </motion.p>
                  <motion.div className="reception-setup__screen-body" {...appear(3)}>
                    {children}
                  </motion.div>
                </>
              ) : (
                <>
                  <div className="reception-setup__screen-hero">{renderHero(current)}</div>
                  <h2 id={titleId} className="reception-setup__title">
                    {current.title}
                  </h2>
                  <p className="reception-setup__subtitle">{current.subtitle}</p>
                  <div className="reception-setup__screen-body">{children}</div>
                </>
              )}
            </div>
          </motion.section>
        </AnimatePresence>
      </div>
      <footer className="reception-setup__footer facturation-setup__footer">{footer}</footer>
    </motion.div>,
    document.body,
  );
}
