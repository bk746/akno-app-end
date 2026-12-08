import { type ReactNode, useMemo } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, type HTMLMotionProps } from "motion/react";
import { ChevronLeft } from "lucide-react";
import {
  MOTION_CHECK_DRAW,
  MOTION_FADE,
  motionAppearEntering,
  motionTransitionSoft,
  motionTransitionStandard,
} from "../../lib/motion";

export type SetupFlowStep = { id: string; title: string; subtitle: string };

export const SETUP_APPEAR_GAP = 0.04;
export const SETUP_APPEAR_DURATION = 0.14;
export const SETUP_SELECTED_FADE = {
  duration: 0.15,
  ease: [0.25, 0.1, 0.25, 1] as const,
};

export function getStepVariants(reduceMotion: boolean) {
  return {
    initial: (dir: number) =>
      reduceMotion
        ? { opacity: 0 }
        : dir > 0
          ? { x: "100%", opacity: 1 }
          : { x: "-30%", opacity: 0.92 },
    animate: reduceMotion ? { opacity: 1 } : { x: 0, opacity: 1 },
    exit: (dir: number) =>
      reduceMotion
        ? { opacity: 0 }
        : dir > 0
          ? { x: "-30%", opacity: 0.92 }
          : { x: "100%", opacity: 1 },
  };
}

export function setupAppearProps(index: number, reduceMotion: boolean, extraDelay = 0) {
  const { initial, animate } = motionAppearEntering(reduceMotion, true);
  return {
    initial,
    animate,
    transition: {
      ...(reduceMotion
        ? MOTION_FADE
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
      whileTap={reduceMotion ? undefined : { scale: 0.97 }}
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
              ? MOTION_FADE
              : { type: "spring", stiffness: 400, damping: 40 }
          }
          style={{ overflow: "hidden", width: "min(100%, 360px)" }}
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
        transition={reduceMotion ? MOTION_FADE : MOTION_CHECK_DRAW}
      />
    </svg>
  );
}

export function setupHapticLight() {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    navigator.vibrate(10);
  }
}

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
  children,
  footer,
}: SetupFlowShellProps) {
  const current = steps[step] ?? steps[0]!;
  const stepVariants = useMemo(() => getStepVariants(reduceMotion), [reduceMotion]);
  const stepTransition = useMemo(
    () => motionTransitionStandard(reduceMotion),
    [reduceMotion],
  );

  return createPortal(
    <div
      className={`reception-setup${reduceMotion ? " reception-setup--reduce" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <header className="reception-setup__top">
        <SetupPressable
          type="button"
          reduceMotion={reduceMotion}
          className="reception-setup__back"
          onClick={onBack}
          aria-label="Retour"
        >
          <ChevronLeft size={28} strokeWidth={2.2} aria-hidden />
        </SetupPressable>
        <div className="reception-setup__progress">
          <p className="reception-setup__progress-label">
            Étape {step + 1} sur {steps.length}
          </p>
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
              animate={{ width: `${((step + 1) / steps.length) * 100}%` }}
              transition={motionTransitionSoft(reduceMotion)}
            />
          </div>
        </div>
      </header>
      <div className="reception-setup__viewport">
        <AnimatePresence mode="sync" custom={navDir} initial={false}>
          <motion.section
            key={current.id}
            custom={navDir}
            variants={stepVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={stepTransition}
            className="reception-setup__screen"
          >
            <motion.div
              className="reception-setup__screen-hero"
              {...setupAppearProps(0, reduceMotion)}
            >
              {renderHero(current)}
            </motion.div>
            <motion.h2
              id={titleId}
              className="reception-setup__title"
              {...setupAppearProps(1, reduceMotion, titleAppearExtra)}
            >
              {renderTitle ? renderTitle(current) : current.title}
            </motion.h2>
            <motion.p
              className="reception-setup__subtitle"
              {...setupAppearProps(2, reduceMotion, subtitleAppearExtra)}
            >
              {renderSubtitle ? renderSubtitle(current) : current.subtitle}
            </motion.p>
            <motion.div
              className="reception-setup__screen-body"
              {...setupAppearProps(3, reduceMotion)}
            >
              {children}
            </motion.div>
          </motion.section>
        </AnimatePresence>
      </div>
      <footer className="reception-setup__footer">{footer}</footer>
    </div>,
    document.body,
  );
}