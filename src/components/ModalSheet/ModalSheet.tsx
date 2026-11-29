/* VERROUILLÉ — validé sur iPhone par Keryan le 29/11/2026 (bouton X mis à jour ce jour). Ne pas modifier sans son accord explicite. */

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useModalSheetGesture } from "./useModalSheetGesture";
import "./ModalSheet.css";

function readSafeAreaInsetTop(): number {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;top:0;left:0;padding-top:env(safe-area-inset-top);visibility:hidden;pointer-events:none;";
  document.body.appendChild(probe);
  const top = parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  return top;
}

function lockBodyScroll(): () => void {
  const scrollY = window.scrollY;
  const body = document.body;
  const previous = {
    position: body.style.position,
    top: body.style.top,
    left: body.style.left,
    right: body.style.right,
    width: body.style.width,
  };

  body.style.position = "fixed";
  body.style.top = `-${scrollY}px`;
  body.style.left = "0";
  body.style.right = "0";
  body.style.width = "100%";

  return () => {
    body.style.position = previous.position;
    body.style.top = previous.top;
    body.style.left = previous.left;
    body.style.right = previous.right;
    body.style.width = previous.width;
    window.scrollTo(0, scrollY);
  };
}

export type ModalSheetProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children?: ReactNode;
  headerBackground?: string;
};

export function ModalSheet({
  open,
  onClose,
  title,
  children,
  headerBackground,
}: ModalSheetProps) {
  const headerZoneStyle = headerBackground
    ? { background: headerBackground }
    : undefined;
  const backdropRef = useRef<HTMLElement | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLButtonElement>(null);
  const portalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    return lockBodyScroll();
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const sheet = sheetRef.current;
    if (!sheet) return;

    const sheetTopGap = readSafeAreaInsetTop() + 10;

    const applyVisualViewport = () => {
      const vv = window.visualViewport;
      if (!vv) {
        sheet.style.bottom = "";
        sheet.style.top = "";
        sheet.style.height = "";
        sheet.style.maxHeight = "";
        return;
      }

      const top = vv.offsetTop + sheetTopGap;
      const height = Math.max(0, vv.height - sheetTopGap);
      sheet.style.bottom = "auto";
      sheet.style.top = `${top}px`;
      sheet.style.height = `${height}px`;
      sheet.style.maxHeight = `${height}px`;
    };

    applyVisualViewport();

    const vv = window.visualViewport;
    vv?.addEventListener("resize", applyVisualViewport);
    vv?.addEventListener("scroll", applyVisualViewport);
    window.addEventListener("resize", applyVisualViewport);

    return () => {
      vv?.removeEventListener("resize", applyVisualViewport);
      vv?.removeEventListener("scroll", applyVisualViewport);
      window.removeEventListener("resize", applyVisualViewport);
      sheet.style.bottom = "";
      sheet.style.top = "";
      sheet.style.height = "";
      sheet.style.maxHeight = "";
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const content = contentRef.current;
    if (!content) return;

    const onFocusIn = (e: FocusEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches("input, textarea")) return;
      requestAnimationFrame(() => {
        target.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
    };

    content.addEventListener("focusin", onFocusIn);
    return () => content.removeEventListener("focusin", onFocusIn);
  }, [open]);

  const { startClose } = useModalSheetGesture({
    open,
    onClose,
    backdropRef,
    sheetRef,
    overlayRef,
    portalRef,
  });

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
      <div ref={sheetRef} className="modal-sheet" role="dialog" aria-modal>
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
        <div ref={contentRef} className="modal-sheet-content">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}