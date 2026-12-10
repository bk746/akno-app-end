import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

export type LogoAction = {
  label: string;
  destructive?: boolean;
  onSelect: () => void;
};

type LogoActionSheetProps = {
  actions: LogoAction[];
  reduceMotion: boolean;
  onClose: () => void;
};

/** Feuille d'actions iOS locale (configuration Facturation) : Recadrer / Changer / Supprimer. */
export function LogoActionSheet({ actions, reduceMotion, onClose }: LogoActionSheetProps) {
  const [visible, setVisible] = useState(false);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const close = (after?: () => void) => {
    if (closing) return;
    setClosing(true);
    setVisible(false);
    after?.();
    window.setTimeout(onClose, reduceMotion ? 120 : 220);
  };

  return createPortal(
    <div
      className={`logo-actions${visible ? " logo-actions--visible" : ""}${reduceMotion ? " logo-actions--reduce" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="Logo"
    >
      <button
        type="button"
        className="logo-actions__backdrop"
        aria-label="Fermer"
        onClick={() => close(onClose)}
      />
      <div className="logo-actions__stack">
        <div className="logo-actions__group">
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              className={`logo-actions__btn${action.destructive ? " logo-actions__btn--destructive" : ""}`}
              onClick={() => close(action.onSelect)}
            >
              {action.label}
            </button>
          ))}
        </div>
        <div className="logo-actions__group">
          <button
            type="button"
            className="logo-actions__btn logo-actions__btn--cancel"
            onClick={() => close(onClose)}
          >
            Annuler
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
