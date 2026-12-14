/* AD-97 · Feuille d'action iOS (UIAlertController .actionSheet) : titre, actions, bouton Annuler séparé.
   Sert à « Enregistrer les modifications ? » quand on quitte un écran dont la saisie n'est pas valide.
   AD-103 · animation d'entrée ET de sortie (la feuille reste montée le temps de redescendre, le voile
   s'efface en fondu), variante « picker » (choix d'une valeur, coche sur l'option active) utilisée par
   MenuRow à la place du <select> natif. */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check } from "lucide-react";
import "./IosActionSheet.css";

export type IosSheetAction = {
  label: string;
  destructive?: boolean;
  bold?: boolean;
  /** Variante picker : option actuellement choisie (coche bleue). */
  checked?: boolean;
  onSelect: () => void;
};

/** Durée de la sortie (doit couvrir la transition CSS .ios-action-sheet--leaving). */
const EXIT_MS = 300;

export function IosActionSheet({
  open,
  title,
  message,
  actions,
  cancelLabel = "Annuler",
  onCancel,
  variant = "actions",
}: {
  open: boolean;
  title?: string;
  message?: string;
  actions: IosSheetAction[];
  cancelLabel?: string;
  onCancel: () => void;
  variant?: "actions" | "picker";
}) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  /* Dernier contenu affiché : conservé pendant la sortie même si le parent vide ses actions. */
  const lastRef = useRef({ title, message, actions, cancelLabel });
  if (open) lastRef.current = { title, message, actions, cancelLabel };

  useEffect(() => {
    if (open) {
      setMounted(true);
      let id2 = 0;
      const id = requestAnimationFrame(() => {
        id2 = requestAnimationFrame(() => setShown(true));
      });
      return () => {
        cancelAnimationFrame(id);
        cancelAnimationFrame(id2);
      };
    }
    setShown(false);
    const t = window.setTimeout(() => setMounted(false), EXIT_MS);
    return () => window.clearTimeout(t);
  }, [open]);

  if (!mounted || typeof document === "undefined") return null;
  const view = lastRef.current;
  const leaving = !open;

  return createPortal(
    <div
      className={
        "ios-action-sheet" +
        (variant === "picker" ? " ios-action-sheet--picker" : "") +
        (shown && !leaving ? " ios-action-sheet--shown" : "") +
        (leaving ? " ios-action-sheet--leaving" : "")
      }
      role="presentation"
    >
      <button
        type="button"
        className="ios-action-sheet__backdrop"
        aria-label={view.cancelLabel}
        onClick={leaving ? undefined : onCancel}
      />
      <div className="ios-action-sheet__stack" role="alertdialog" aria-label={view.title}>
        <div className="ios-action-sheet__group">
          {view.title || view.message ? (
            <div className="ios-action-sheet__header">
              {view.title ? <p className="ios-action-sheet__title">{view.title}</p> : null}
              {view.message ? <p className="ios-action-sheet__message">{view.message}</p> : null}
            </div>
          ) : null}
          <div className="ios-action-sheet__list">
            {view.actions.map((a) => (
              <button
                key={a.label}
                type="button"
                className={
                  "ios-action-sheet__btn" +
                  (a.destructive ? " ios-action-sheet__btn--destructive" : "") +
                  (a.bold ? " ios-action-sheet__btn--bold" : "") +
                  (a.checked ? " ios-action-sheet__btn--checked" : "")
                }
                aria-pressed={variant === "picker" ? Boolean(a.checked) : undefined}
                onClick={leaving ? undefined : a.onSelect}
              >
                <span className="ios-action-sheet__btn-label">{a.label}</span>
                {variant === "picker" ? (
                  <span className="ios-action-sheet__check" aria-hidden>
                    {a.checked ? <Check size={20} strokeWidth={2.6} /> : null}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </div>
        <div className="ios-action-sheet__group">
          <button
            type="button"
            className="ios-action-sheet__btn ios-action-sheet__btn--cancel"
            onClick={leaving ? undefined : onCancel}
          >
            {view.cancelLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
