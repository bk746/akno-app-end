import type { ReactNode } from "react";
import { ModalSheet } from "../ModalSheet/ModalSheet";
import { PrimaryButton } from "../ui/PrimaryButton";
import "./PlanLimitSheet.css";

/**
 * AD-108 · Carte iOS unique pour toutes les limites de forfait Lite (chantier actif, envois, réceptionniste).
 * Carte compacte en bas : icône ronde, titre, message, bouton principal (PrimaryButton de l'app) et « Plus tard ».
 */
export function PlanLimitSheet({
  open,
  onClose,
  headerTitle,
  icon,
  title,
  message,
  ctaLabel,
  onCta,
}: {
  open: boolean;
  onClose: () => void;
  /** Titre de l'en-tête de la feuille (court). */
  headerTitle: string;
  icon: ReactNode;
  title: string;
  message: string;
  ctaLabel: string;
  /** Action du bouton principal ; la carte se ferme ensuite. */
  onCta: () => void;
}) {
  return (
    <ModalSheet open={open} onClose={onClose} title={headerTitle}>
      <div className="plan-limit-sheet">
        <div className="plan-limit-sheet__icon" aria-hidden>
          {icon}
        </div>
        <h3 className="plan-limit-sheet__title">{title}</h3>
        <p className="plan-limit-sheet__message">{message}</p>
        <PrimaryButton
          onClick={() => {
            onCta();
            onClose();
          }}
        >
          {ctaLabel}
        </PrimaryButton>
        <PrimaryButton variant="plain" className="plan-limit-sheet__later" onClick={onClose}>
          Plus tard
        </PrimaryButton>
      </div>
    </ModalSheet>
  );
}
