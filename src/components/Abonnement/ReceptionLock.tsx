import { Lock } from "lucide-react";
import { ModalSheet } from "../ModalSheet/ModalSheet";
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
    <ModalSheet open={open} onClose={onClose} title="Réceptionniste IA">
      <div className="reception-lock-sheet">
        <div className="reception-lock-sheet__icon" aria-hidden>
          <Lock size={28} strokeWidth={2.2} />
        </div>
        <h3 className="reception-lock-sheet__title">
          Incluse dès le forfait Standard
        </h3>
        <p className="reception-lock-sheet__message">
          La réceptionniste IA répond à tes appels 24h/24 et prend les messages
          à ta place. Passe en Standard (89 €/mois) ou en Pro pour l&apos;activer.
        </p>
        <button
          type="button"
          className="reception-lock-sheet__primary"
          onClick={() => {
            openAbonnement();
            onClose();
          }}
        >
          Passer à Standard ou Pro
        </button>
        <button
          type="button"
          className="reception-lock-sheet__secondary"
          onClick={onClose}
        >
          Plus tard
        </button>
      </div>
    </ModalSheet>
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
