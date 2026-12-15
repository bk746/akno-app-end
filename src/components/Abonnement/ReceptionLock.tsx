import { Lock } from "lucide-react";
import { PlanLimitSheet } from "./PlanLimitSheet";
import { openAbonnement } from "../../lib/accountApi";
import "./ReceptionLock.css";

/** Carte iOS de déblocage de la réceptionniste IA (forfait Lite). Partagée : onglet Réception + Réglages. */
export function ReceptionLockSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <PlanLimitSheet
      open={open}
      onClose={onClose}
      headerTitle="Réceptionniste IA"
      icon={<Lock size={28} strokeWidth={2.2} />}
      title="Incluse dès le forfait Standard"
      message="La réceptionniste IA répond à tes appels 24h/24 et prend les messages à ta place. Passe en Standard (89 €/mois) ou en Pro pour l'activer."
      ctaLabel="Passer à Standard ou Pro"
      onCta={openAbonnement}
    />
  );
}

/** Voile grisé + cadenas sur toute la page Réception (forfait Lite). Un tap ouvre la carte de déblocage. */
export function ReceptionLockedOverlay({ onOpen }: { onOpen: () => void }) {
  return (
    <div
      className="reception-lock-overlay"
      role="button"
      tabIndex={0}
      aria-label="Réceptionniste IA verrouillée : voir les forfaits"
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      <div className="reception-lock-overlay__icon" aria-hidden>
        <Lock size={30} strokeWidth={2.2} />
      </div>
      <p className="reception-lock-overlay__title">Réceptionniste IA</p>
      <p className="reception-lock-overlay__subtitle">
        Disponible dès le forfait Standard
      </p>
      <span className="reception-lock-overlay__cta">Débloquer</span>
    </div>
  );
}
