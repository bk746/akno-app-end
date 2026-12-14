/**
 * AD-105 · Boutons d'action des fiches, style fiche Contacts d'iOS :
 * rangée de tuiles blanches de largeur égale, icône + libellé bleus dans la tuile.
 * Utilisé par la fiche chantier (FicheSheet) et la fiche client (ClientFicheScreen).
 */
import type { ReactNode } from "react";
import { hapticTap } from "../ClientFiche/haptics";
import "./FicheActionTiles.css";

export type FicheActionTile = {
  label: string;
  icon: ReactNode;
  disabled?: boolean;
  onClick?: () => void;
  /** Si fourni (et non désactivé), la tuile est un lien (tel:, sms:, mailto:, plans…). */
  href?: string;
  external?: boolean;
};

export function FicheActionTiles({
  actions,
  label = "Actions rapides",
  className,
}: {
  actions: FicheActionTile[];
  label?: string;
  className?: string;
}) {
  return (
    <div
      className={"fiche-actions" + (className ? " " + className : "")}
      role="group"
      aria-label={label}
    >
      {actions.map((a) => {
        const content = (
          <>
            <span className="fiche-actions__icon" aria-hidden>
              {a.icon}
            </span>
            <span className="fiche-actions__label">{a.label}</span>
          </>
        );
        if (a.href && !a.disabled) {
          return (
            <a
              key={a.label}
              className="fiche-actions__tile"
              href={a.href}
              target={a.external ? "_blank" : undefined}
              rel={a.external ? "noopener" : undefined}
              role="button"
              aria-label={a.label}
              onClick={() => {
                void hapticTap("light");
                a.onClick?.();
              }}
            >
              {content}
            </a>
          );
        }
        return (
          <button
            key={a.label}
            type="button"
            className="fiche-actions__tile"
            disabled={a.disabled}
            aria-label={a.label}
            onClick={() => {
              void hapticTap("light");
              a.onClick?.();
            }}
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}
