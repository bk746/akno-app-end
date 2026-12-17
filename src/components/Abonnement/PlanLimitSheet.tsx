import type { ReactNode } from "react";
import { ModalSheet } from "../ModalSheet/ModalSheet";
import { PrimaryButton } from "../ui/PrimaryButton";
import { isNative } from "../../lib/native";
import { iapAvailable } from "../../lib/iap";
import "./PlanLimitSheet.css";

/** App Store 3.1.1 · app native iOS : aucun bouton ni texte qui pousse à changer de forfait.
    Texte neutre selon la carte (réceptionniste ou limite du forfait Lite). Le web ne change pas. */
export const NATIVE_RECEPTION_TEXT = "Réceptionniste IA incluse dans les forfaits Standard et Pro.";
export const NATIVE_LIMIT_TEXT = "Limite de la formule Lite atteinte.";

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
  nativeMessage,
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
  /** Texte affiché à la place du message dans l'app native (par défaut : limite Lite). */
  nativeMessage?: string;
}) {
  const native = isNative();
  // App Store · avec l'achat Apple intégré, le bouton ouvre les forfaits de l'app (prix App Store) ; sans lui, aucun bouton.
  const iap = native && iapAvailable();
  return (
    <ModalSheet open={open} onClose={onClose} title={headerTitle}>
      <div className="plan-limit-sheet">
        <div className="plan-limit-sheet__icon" aria-hidden>
          {icon}
        </div>
        <h3 className="plan-limit-sheet__title">{title}</h3>
        <p className="plan-limit-sheet__message">{native ? nativeMessage ?? NATIVE_LIMIT_TEXT : message}</p>
        {native && !iap ? null : (
        <PrimaryButton
          onClick={() => {
            onCta();
            onClose();
          }}
        >
          {iap ? "Voir les forfaits" : ctaLabel}
        </PrimaryButton>
        )}
        <PrimaryButton variant="plain" className="plan-limit-sheet__later" onClick={onClose}>
          {native && !iap ? "Fermer" : "Plus tard"}
        </PrimaryButton>
      </div>
    </ModalSheet>
  );
}
