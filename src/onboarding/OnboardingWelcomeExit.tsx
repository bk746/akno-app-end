import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import ReceptionBot from "../components/BotHeader/ReceptionBot";
import {
  OB_EXIT_TRANSITION,
  OB_REDUCED_FADE,
  OB_SPRING_ENTER,
} from "./onboardingMotion";

type OnboardingWelcomeExitProps = {
  prenom: string;
  onBeginOverlayOut: () => void;
  onExitComplete: () => void;
};

export function OnboardingWelcomeExit({
  prenom,
  onBeginOverlayOut,
  onExitComplete,
}: OnboardingWelcomeExitProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const [phase, setPhase] = useState<"welcome" | "overlay-out">("welcome");

  useEffect(() => {
    const t1 = window.setTimeout(() => {
      setPhase("overlay-out");
      onBeginOverlayOut();
    }, 1200);
    return () => window.clearTimeout(t1);
  }, []);

  useEffect(() => {
    if (phase !== "overlay-out") return;
    const delay = reduceMotion ? 150 : 450;
    const t = window.setTimeout(() => onExitComplete(), delay);
    return () => window.clearTimeout(t);
  }, [phase, onExitComplete, reduceMotion]);

  return (
    <div className="ob-welcome-shell">
      <div className="ob-welcome">
        <motion.div
          className="ob-welcome__bot-wrap"
          initial={
            reduceMotion ? { opacity: 0 } : { y: -80, scale: 0.6 }
          }
          animate={
            reduceMotion
              ? { opacity: 1, transition: OB_REDUCED_FADE }
              : {
                  y: 0,
                  scale: 1,
                  transition: { ...OB_SPRING_ENTER, delay: 0.05 },
                }
          }
        >
          <motion.div
            className="ob-welcome__halo"
            initial={{ opacity: 0, scale: 0.85 }}
            animate={
              reduceMotion
                ? { opacity: 0.35 }
                : {
                    opacity: [0, 0.5, 0.25],
                    scale: [0.85, 1.15, 1],
                    transition: { duration: 0.9, ease: "easeOut", delay: 0.2 },
                  }
            }
            aria-hidden
          />
          <ReceptionBot size={120} />
        </motion.div>
        <motion.h1
          className="ob-welcome__title"
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
          animate={
            reduceMotion
              ? { opacity: 1, transition: OB_REDUCED_FADE }
              : { opacity: 1, y: 0, transition: { ...OB_SPRING_ENTER, delay: 0.12 } }
          }
        >
          Bienvenue, {prenom}
        </motion.h1>
        <motion.p
          className="ob-welcome__subtitle"
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
          animate={
            reduceMotion
              ? { opacity: 1, transition: OB_REDUCED_FADE }
              : { opacity: 1, y: 0, transition: { ...OB_SPRING_ENTER, delay: 0.17 } }
          }
        >
          Votre espace Akno est prêt.
        </motion.p>
      </div>
    </div>
  );
}