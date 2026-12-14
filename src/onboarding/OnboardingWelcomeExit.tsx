import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import ReceptionBot from "../components/BotHeader/ReceptionBot";
import { OB_REDUCED_FADE, OB_SPRING_ENTER } from "./onboardingMotion";

type OnboardingWelcomeExitProps = {
  prenom: string;
  /** AD-103 · inscription enregistrée et app montée dessous : le fondu de sortie peut commencer. */
  ready?: boolean;
  onExitComplete: () => void;
};

const WELCOME_HOLD_MS = 1200;
const WELCOME_FADE_MS = 300;

export function OnboardingWelcomeExit({
  prenom,
  ready = true,
  onExitComplete,
}: OnboardingWelcomeExitProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const [holdDone, setHoldDone] = useState(false);
  /* AD-103 · fondu enchaîné vers l'app (déjà rendue dessous) : jamais d'écran noir entre les deux.
     Réduire les animations : fondu court au lieu d'une coupure. */
  const fadeOut = holdDone && ready;
  const fadeMs = reduceMotion ? 200 : WELCOME_FADE_MS;

  useEffect(() => {
    const hold = window.setTimeout(() => setHoldDone(true), WELCOME_HOLD_MS);
    return () => window.clearTimeout(hold);
  }, []);

  useEffect(() => {
    if (!fadeOut) return;
    const end = window.setTimeout(() => onExitComplete(), fadeMs);
    return () => window.clearTimeout(end);
  }, [fadeMs, fadeOut, onExitComplete]);

  return (
    <motion.div
      className="ob-welcome-shell"
      initial={false}
      animate={{ opacity: fadeOut ? 0 : 1 }}
      transition={{ duration: fadeMs / 1000, ease: [0.25, 0.1, 0.25, 1] }}
    >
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
          {prenom ? `Bienvenue, ${prenom}` : "Bienvenue"}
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
          Ton espace Akno est prêt.
        </motion.p>
      </div>
    </motion.div>
  );
}