import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  createContext,
  useContext,
  useMemo,
  type MutableRefObject,
  type ReactNode,
} from "react";
import {
  obPanelEdgeShadowVariants,
  obPanelOverlayVariants,
  obPanelShellVariants,
} from "./onboardingMotion";

export type ObPanelSnapshotsRef = MutableRefObject<Map<string, ReactNode>>;

export const ObPanelSnapshotsContext =
  createContext<ObPanelSnapshotsRef | null>(null);

export type OnboardingContentTransitionProps = {
  screenKey: string;
  direction: number;
  children: ReactNode;
};

function panelChildren(
  snapshots: ObPanelSnapshotsRef | null,
  screenKey: string,
  children: ReactNode,
): ReactNode {
  const snap = snapshots?.current.get(screenKey);
  return snap ?? children;
}

export function OnboardingContentTransition({
  screenKey,
  direction,
  children,
}: OnboardingContentTransitionProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const d = direction >= 0 ? 1 : -1;
  const snapshots = useContext(ObPanelSnapshotsContext);
  const shellVariants = useMemo(
    () => obPanelShellVariants(reduceMotion),
    [reduceMotion],
  );
  const overlayVariants = useMemo(
    () => obPanelOverlayVariants(reduceMotion),
    [reduceMotion],
  );
  const edgeShadowVariants = useMemo(
    () => obPanelEdgeShadowVariants(reduceMotion),
    [reduceMotion],
  );
  return (
    <AnimatePresence
      initial={false}
      custom={d}
      onExitComplete={() => {
        if (!snapshots) return;
        for (const key of snapshots.current.keys()) {
          if (key !== screenKey) {
            snapshots.current.delete(key);
          }
        }
      }}
    >
      <motion.div
        key={screenKey}
        custom={d}
        className="onboarding__content ob-anim-panel"
        variants={shellVariants}
        initial="initial"
        animate="animate"
        exit="exit"
        style={{ willChange: reduceMotion ? "opacity" : "transform" }}
      >
        <motion.div
          className="ob-panel__overlay"
          custom={d}
          variants={overlayVariants}
          initial="initial"
          animate="animate"
          exit="exit"
          aria-hidden
          style={{ willChange: reduceMotion ? undefined : "opacity" }}
        />
        <motion.div
          className="ob-panel__edge-shadow"
          custom={d}
          variants={edgeShadowVariants}
          initial="initial"
          animate="animate"
          exit="exit"
          aria-hidden
          style={{ willChange: reduceMotion ? undefined : "opacity" }}
        />
        <div className="ob-panel__body">
          {panelChildren(snapshots, screenKey, children)}
        </div>
      </motion.div>
    </AnimatePresence>
  );
}