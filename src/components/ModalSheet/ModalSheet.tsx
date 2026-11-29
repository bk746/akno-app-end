/* VERROUILLÉ — validé sur iPhone par Keryan le 29/11/2026 (bouton X mis à jour ce jour). Ne pas modifier sans son accord explicite. */

import { useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useModalSheetGesture } from "./useModalSheetGesture";
import "./ModalSheet.css";

export type ModalSheetProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children?: ReactNode;
  headerBackground?: string;
  blurHeader?: boolean;
};

export function ModalSheet({
  open,
  onClose,
  title,
  children,
  headerBackground,
  blurHeader = false,
}: ModalSheetProps) {
  const headerZoneStyle = headerBackground
    ? { background: headerBackground }
    : undefined;
  const backdropRef = useRef<HTMLElement | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLButtonElement>(null);
  const portalRef = useRef<HTMLDivElement>(null);

  const { startClose } = useModalSheetGesture({
    open,
    onClose,
    backdropRef,
    sheetRef,
    overlayRef,
    portalRef,
  });

  const headerChrome = (
    <>
      <div className="modal-sheet-grabber" style={headerZoneStyle}>
        <div className="modal-sheet-handle" />
      </div>
      <header className="modal-sheet-header" style={headerZoneStyle}>
        <h2 className="modal-sheet-title">{title}</h2>
        <button
          type="button"
          className="modal-sheet-close"
          aria-label="Fermer"
          onClick={startClose}
        >
          <svg viewBox="0 0 16 16" fill="none" aria-hidden>
            <path
              d="M4 4L12 12M12 4L4 12"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </header>
    </>
  );

  if (!open) return null;

  return createPortal(
    <div ref={portalRef} className="modal-sheet-portal">
      <button
        ref={overlayRef}
        type="button"
        className="modal-sheet-overlay"
        aria-label="Fermer"
        onClick={startClose}
      />
      <div
        ref={sheetRef}
        className={
          blurHeader ? "modal-sheet modal-sheet--blur-header" : "modal-sheet"
        }
        role="dialog"
        aria-modal
      >
        {blurHeader ? (
          <div className="modal-sheet-header-float">{headerChrome}</div>
        ) : (
          headerChrome
        )}
        <div className="modal-sheet-content">{children}</div>
      </div>
    </div>,
    document.body,
  );
}