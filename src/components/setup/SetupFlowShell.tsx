import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, type HTMLMotionProps, type Transition } from "motion/react";
import { ChevronLeft } from "lucide-react";
import { ListGroup, ListRow } from "../ui";
import { PrimaryButton } from "../ui/PrimaryButton";
import "../ui/tokens.css";
import {
  MOTION_CHECK_DRAW,
  motionAppearEntering,
  motionTransitionStandard,
} from "../../lib/motion";
import { applySetupFlowStatusBar, restoreTabStatusBar } from "./setupStatusBar";

export type SetupFlowStep = { id: string; title: string; subtitle: string };

export const SETUP_APPEAR_GAP = 0.04;
export const SETUP_APPEAR_DURATION = 0.14;
export const SETUP_SELECTED_FADE = {
  duration: 0.15,
  ease: [0.25, 0.1, 0.25, 1] as const,
};

export const SETUP_NAV_EASE = [0.32, 0.72, 0, 1] as const;

/** AD-103 · push / pop iOS : ressort sans rebond (UINavigationController ≈ 0,45 s), fondu court si
    « Réduire les animations ». */
export function setupFlowTransition(reduceMotion: boolean): Transition {
  return reduceMotion
    ? { duration: 0.2, ease: [0.25, 0.1, 0.25, 1] }
    : { type: "spring", visualDuration: 0.45, bounce: 0 };
}

/** Ouverture / fermeture de la configuration (feuille plein écran qui monte / descend). */
export function setupSheetTransition(reduceMotion: boolean): Transition {
  return reduceMotion
    ? { duration: 0.2, ease: [0.25, 0.1, 0.25, 1] }
    : { type: "spring", visualDuration: 0.5, bounce: 0 };
}

export const SETUP_SHEET_EXIT_TRANSITION: Transition = { duration: 0.32, ease: SETUP_NAV_EASE };

export function getStepVariants(reduceMotion: boolean) {
  if (reduceMotion) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      exit: { opacity: 0 },
    };
  }
  /* AD-103 · transform uniquement (l'ombre portée à gauche est fixe en CSS : avant, box-shadow était animé,
     ce qui repeignait l'écran à chaque image). L'écran du dessus porte l'ombre, celui du dessous recule de 30 %. */
  return {
    initial: (dir: number) => ({
      x: dir > 0 ? "100%" : "-30%",
      zIndex: dir > 0 ? 2 : 1,
    }),
    animate: (dir: number) => ({
      x: 0,
      zIndex: dir > 0 ? 2 : 1,
    }),
    exit: (dir: number) => ({
      x: dir > 0 ? "-30%" : "100%",
      zIndex: dir > 0 ? 1 : 2,
    }),
  };
}

export function getStepDimVariants(reduceMotion: boolean) {
  if (reduceMotion) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 0 },
      exit: { opacity: 0 },
    };
  }
  // AD-103 · voile posé AU-DESSUS du contenu de l'écran qui recule (avant : sous le contenu, invisible).
  return {
    initial: (dir: number) => ({ opacity: dir < 0 ? 0.12 : 0 }),
    animate: { opacity: 0 },
    exit: (dir: number) => ({ opacity: dir > 0 ? 0.12 : 0 }),
  };
}

export function setupAppearProps(index: number, reduceMotion: boolean, extraDelay = 0) {
  const { initial, animate } = motionAppearEntering(reduceMotion, true);
  return {
    initial,
    animate,
    transition: {
      ...(reduceMotion
        ? { duration: 0.2, ease: [0.25, 0.1, 0.25, 1] as const }
        : { duration: SETUP_APPEAR_DURATION, ease: [0.25, 0.1, 0.25, 1] as const }),
      delay: reduceMotion ? 0 : index * SETUP_APPEAR_GAP + extraDelay,
    },
  };
}

export function SetupPressable({
  reduceMotion,
  children,
  ...rest
}: { reduceMotion: boolean } & HTMLMotionProps<"button">) {
  return (
    <motion.button
      {...rest}
      whileTap={reduceMotion ? undefined : { opacity: 0.6 }}
      transition={motionTransitionStandard(reduceMotion)}
    >
      {children}
    </motion.button>
  );
}

export function SetupCollapse({
  show,
  reduceMotion,
  children,
}: {
  show: boolean;
  reduceMotion: boolean;
  children: ReactNode;
}) {
  return (
    <AnimatePresence initial={false}>
      {show ? (
        <motion.div
          key="show"
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
          animate={reduceMotion ? { opacity: 1 } : { opacity: 1, height: "auto" }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
          transition={
            reduceMotion
              ? { duration: 0.2, ease: [0.25, 0.1, 0.25, 1] }
              : { type: "spring", stiffness: 400, damping: 40 }
          }
          style={{ overflow: "hidden", width: "100%" }}
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export function SetupDoneCheck({ reduceMotion }: { reduceMotion: boolean }) {
  return (
    <svg className="reception-setup__check" viewBox="0 0 52 52" aria-hidden>
      <circle cx="26" cy="26" r="24" />
      <motion.path
        className="reception-setup__check-path"
        d="M14 27l8 8 16-18"
        initial={reduceMotion ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={reduceMotion ? { duration: 0.2, ease: [0.25, 0.1, 0.25, 1] } : MOTION_CHECK_DRAW}
      />
    </svg>
  );
}

export function setupHapticLight() {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    navigator.vibrate(10);
  }
}

export function scrollToFirstSetupFieldError() {
  const screen = document.querySelector<HTMLElement>(".reception-setup__screen");
  if (!screen) return;
  const marked =
    screen.querySelector<HTMLElement>('[aria-invalid="true"]') ??
    screen.querySelector<HTMLElement>(".ui-textfield__error") ??
    screen.querySelector<HTMLElement>(".reception-setup__field-error");
  if (!marked) return;
  const focusTarget =
    marked.matches("input, textarea, select")
      ? marked
      : (marked.closest(".reception-setup__field")?.querySelector<HTMLElement>(
          "input, textarea, select",
        ) ?? marked);
  focusTarget.scrollIntoView({ block: "center", behavior: "smooth" });
}

export function useSetupBackgroundSave(errorMessage: string) {
  const inflightRef = useRef<Promise<boolean> | null>(null);
  const lastSaveOkRef = useRef(true);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const runSave = useCallback(
    async (saveFn: () => Promise<boolean>) => {
      setBannerError(null);
      const task = (async () => {
        const ok = await saveFn();
        lastSaveOkRef.current = ok;
        if (!ok) setBannerError(errorMessage);
        return ok;
      })();
      inflightRef.current = task;
      const ok = await task;
      if (inflightRef.current === task) inflightRef.current = null;
      return ok;
    },
    [errorMessage],
  );

  const startSave = useCallback(
    (saveFn: () => Promise<boolean>) => {
      void runSave(saveFn);
    },
    [runSave],
  );

  const waitForSave = useCallback(async (): Promise<boolean> => {
    if (inflightRef.current) return inflightRef.current;
    return lastSaveOkRef.current;
  }, []);

  return {
    bannerError,
    setBannerError,
    startSave,
    runSave,
    waitForSave,
  };
}

export type SetupSaveBannerProps = {
  message: string;
  onRetry: () => void;
};

type SetupFlowShellProps = {
  reduceMotion: boolean;
  steps: SetupFlowStep[];
  step: number;
  navDir: number;
  onBack: () => void;
  titleId: string;
  renderHero: (step: SetupFlowStep) => ReactNode;
  renderTitle?: (step: SetupFlowStep) => ReactNode;
  renderSubtitle?: (step: SetupFlowStep) => ReactNode;
  titleAppearExtra?: number;
  subtitleAppearExtra?: number;
  saveBanner?: SetupSaveBannerProps | null;
  headerTrailing?: ReactNode;
  children: ReactNode;
  footer: ReactNode;
};

export function SetupFlowShell({
  reduceMotion,
  steps,
  step,
  navDir,
  onBack,
  titleId,
  renderHero,
  renderTitle,
  renderSubtitle,
  titleAppearExtra = 0,
  subtitleAppearExtra = 0,
  saveBanner,
  headerTrailing,
  children,
  footer,
}: SetupFlowShellProps) {
  const current = steps[step] ?? steps[0]!;
  const stepVariants = useMemo(() => getStepVariants(reduceMotion), [reduceMotion]);
  const dimVariants = useMemo(() => getStepDimVariants(reduceMotion), [reduceMotion]);
  const stepTransition = useMemo(() => setupFlowTransition(reduceMotion), [reduceMotion]);
  const flowTransition = useMemo(() => setupSheetTransition(reduceMotion), [reduceMotion]);

  const screenRef = useRef<HTMLElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const hasLeftFirstStep = useRef(false);
  const playIntroAppear = step === 0 && !hasLeftFirstStep.current;

  useEffect(() => {
    if (step !== 0) hasLeftFirstStep.current = true;
  }, [step]);

  useEffect(() => {
    applySetupFlowStatusBar();
    return () => restoreTabStatusBar();
  }, []);

  useEffect(() => {
    screenRef.current?.scrollTo(0, 0);
  }, [current.id]);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKeyboardInset(inset);
    };
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    update();
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches("input, textarea, select")) return;
      target.scrollIntoView({
        block: "center",
        behavior: reduceMotion ? "auto" : "smooth",
      });
    };
    viewport.addEventListener("focusin", onFocusIn);
    return () => viewport.removeEventListener("focusin", onFocusIn);
  }, [reduceMotion, current.id]);

  const appear = (index: number, extra = 0) =>
    playIntroAppear ? setupAppearProps(index, reduceMotion, extra) : {};

  return createPortal(
    <motion.div
      className={`reception-setup${reduceMotion ? " reception-setup--reduce" : ""}${keyboardInset > 0 ? " reception-setup--keyboard-open" : ""}`}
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
      style={{ "--setup-keyboard-inset": `${keyboardInset}px` } as CSSProperties}
    >
      <header className="reception-setup__top">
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
            {/* AD-103 · progression en transform (scaleX) sur une courbe douce, plus en largeur. */}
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
        {headerTrailing ? (
          <div className="reception-setup__top-trailing">{headerTrailing}</div>
        ) : (
          <div className="reception-setup__top-trailing reception-setup__top-trailing--spacer" aria-hidden />
        )}
      </header>
      {saveBanner ? (
        <div className="reception-setup__save-banner" role="alert">
          <span className="reception-setup__save-banner-text">{saveBanner.message}</span>
          <PrimaryButton variant="plain" className="reception-setup__save-banner-retry" onClick={saveBanner.onRetry}>
            Réessayer
          </PrimaryButton>
        </div>
      ) : null}
      <div className="reception-setup__viewport" ref={viewportRef}>
        <AnimatePresence mode="sync" custom={navDir} initial={false}>
          <motion.section
            key={current.id}
            ref={screenRef}
            custom={navDir}
            variants={stepVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={stepTransition}
            className="reception-setup__screen"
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
                    {renderTitle ? renderTitle(current) : current.title}
                  </motion.h2>
                  <motion.p className="reception-setup__subtitle" {...appear(2, subtitleAppearExtra)}>
                    {renderSubtitle ? renderSubtitle(current) : current.subtitle}
                  </motion.p>
                  <motion.div className="reception-setup__screen-body" {...appear(3)}>
                    {children}
                  </motion.div>
                </>
              ) : (
                <>
                  <div className="reception-setup__screen-hero">{renderHero(current)}</div>
                  <h2 id={titleId} className="reception-setup__title">
                    {renderTitle ? renderTitle(current) : current.title}
                  </h2>
                  <p className="reception-setup__subtitle">
                    {renderSubtitle ? renderSubtitle(current) : current.subtitle}
                  </p>
                  <div className="reception-setup__screen-body">{children}</div>
                </>
              )}
            </div>
          </motion.section>
        </AnimatePresence>
      </div>
      <footer className="reception-setup__footer">{footer}</footer>
    </motion.div>,
    document.body,
  );
}

type SetupCheckRowsProps<T extends string | number | boolean> = {
  title?: string;
  ariaLabel: string;
  options: readonly T[];
  value: T | null;
  onChange: (value: T) => void;
  formatLabel?: (value: T) => string;
};

export function SetupCheckRows<T extends string | number | boolean>({
  title,
  ariaLabel,
  options,
  value,
  onChange,
  formatLabel,
}: SetupCheckRowsProps<T>) {
  return (
    <div role="radiogroup" aria-label={ariaLabel}>
      <ListGroup title={title}>
        {options.map((option) => (
          <ListRow
            key={String(option)}
            label={formatLabel ? formatLabel(option) : String(option)}
            accessory="check"
            selected={value === option}
            onPress={() => onChange(option)}
          />
        ))}
      </ListGroup>
    </div>
  );
}

type SetupMultiCheckRowsProps<T extends string | number> = {
  title?: string;
  ariaLabel: string;
  options: readonly T[];
  selected: readonly T[];
  onToggle: (value: T) => void;
  formatLabel?: (value: T) => string;
};

export function SetupMultiCheckRows<T extends string | number>({
  title,
  ariaLabel,
  options,
  selected,
  onToggle,
  formatLabel,
}: SetupMultiCheckRowsProps<T>) {
  return (
    <div role="group" aria-label={ariaLabel}>
      <ListGroup title={title}>
        {options.map((option) => (
          <ListRow
            key={String(option)}
            label={formatLabel ? formatLabel(option) : String(option)}
            accessory="check"
            selected={selected.includes(option)}
            onPress={() => onToggle(option)}
          />
        ))}
      </ListGroup>
    </div>
  );
}