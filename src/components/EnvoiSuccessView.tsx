import { type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { MOTION_CHECK_DRAW, MOTION_FADE, MOTION_SPRING_STANDARD } from "../lib/motion";
import "./EnvoiSheet.css";

/* AD-100 bis · Validation verte partagée (Devis créé / envoyé, RDV pris, Chantier créé / modifié / terminé).
   Module volontairement léger (motion + styles uniquement) : les écrans Chantier l'importent sans tirer
   EnvoiSheet (store/factures, accountApi, onboarding…), pour ne créer aucune dépendance circulaire. */
type SendChannel = "email" | "sms";

/** Validation iOS dans la feuille : pastille verte, coche dessinée, « Devis envoyé ». */
export function EnvoiSuccessView({
  kind,
  channel,
  destination,
  title,
  subtitle,
}: {
  kind: "devis" | "facture";
  channel?: SendChannel;
  destination?: string;
  /** AD-95 · libellés personnalisés (ex. « Devis créé » + numéro) ; sans eux, rendu d'envoi inchangé. */
  title?: string;
  subtitle?: ReactNode;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  return (
    <motion.div
      className="envoi-sheet__success"
      role="status"
      aria-live="assertive"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={MOTION_FADE}
    >
      <motion.div
        className="envoi-sheet__success-badge"
        initial={reduceMotion ? { opacity: 0 } : { scale: 0.4, opacity: 0 }}
        animate={reduceMotion ? { opacity: 1 } : { scale: 1, opacity: 1 }}
        transition={reduceMotion ? MOTION_FADE : { ...MOTION_SPRING_STANDARD, damping: 22 }}
      >
        <svg width={40} height={40} viewBox="0 0 44 44" fill="none" aria-hidden>
          <motion.path
            d="M12 22.5 L19.5 30 L32 14"
            stroke="#fff"
            strokeWidth={3.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={
              reduceMotion
                ? { duration: 0.15 }
                : { ...MOTION_CHECK_DRAW, delay: 0.12 }
            }
          />
        </svg>
      </motion.div>
      <motion.p
        className="envoi-sheet__success-title"
        initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...MOTION_FADE, delay: reduceMotion ? 0 : 0.15 }}
      >
        {title ?? (kind === "devis" ? "Devis envoyé" : "Facture envoyée")}
      </motion.p>
      <motion.p
        className="envoi-sheet__success-subtitle"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ ...MOTION_FADE, delay: reduceMotion ? 0 : 0.22 }}
      >
        {subtitle ??
          `${channel === "email" ? "Par e-mail à " : "Par SMS au "}${destination ?? ""}`}
      </motion.p>
    </motion.div>
  );
}
