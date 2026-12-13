/* AD-97 · Feuille d'action iOS (UIAlertController .actionSheet) : titre, actions, bouton Annuler séparé.
   Sert à « Enregistrer les modifications ? » quand on quitte un écran dont la saisie n'est pas valide. */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import "./IosActionSheet.css";

export type IosSheetAction = {
  label: string;
  destructive?: boolean;
  bold?: boolean;
  onSelect: () => void;
};

export function IosActionSheet({
  open,
  title,
  message,
  actions,
  cancelLabel = "Annuler",
  onCancel,
}: {
  open: boolean;
  title?: string;
  message?: string;
  actions: IosSheetAction[];
  cancelLabel?: string;
  onCancel: () => void;
}) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!open) {
      setShown(false);
      return;
    }
    const id = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(id);
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className={"ios-action-sheet" + (shown ? " ios-action-sheet--shown" : "")}
      role="presentation"
    >
      <button
        type="button"
        className="ios-action-sheet__backdrop"
        aria-label={cancelLabel}
        onClick={onCancel}
      />
      <div className="ios-action-sheet__stack" role="alertdialog" aria-label={title}>
        <div className="ios-action-sheet__group">
          {title || message ? (
            <div className="ios-action-sheet__header">
              {title ? <p className="ios-action-sheet__title">{title}</p> : null}
              {message ? <p className="ios-action-sheet__message">{message}</p> : null}
            </div>
          ) : null}
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              className={
                "ios-action-sheet__btn" +
                (a.destructive ? " ios-action-sheet__btn--destructive" : "") +
                (a.bold ? " ios-action-sheet__btn--bold" : "")
              }
              onClick={a.onSelect}
            >
              {a.label}
            </button>
          ))}
        </div>
        <div className="ios-action-sheet__group">
          <button
            type="button"
            className="ios-action-sheet__btn ios-action-sheet__btn--cancel"
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
