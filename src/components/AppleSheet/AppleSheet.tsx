/* VERROUILLÉ — validé sur iPhone par Keryan le 29/11/2026. Ne pas modifier sans son accord explicite. */

import { useRef, type ReactNode, type RefObject } from "react";
import { useSheetGesture } from "./useSheetGesture";
import "./AppleSheet.css";

export type AppleSheetProps = {
  title: string;
  children: ReactNode;
  headerRef?: RefObject<HTMLElement | null>;
};

export function AppleSheet({ title, children, headerRef }: AppleSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const fallbackHeaderRef = useRef<HTMLElement>(null);

  useSheetGesture({
    sheetRef,
    veilRef,
    contentRef,
    topBarRef: headerRef ?? fallbackHeaderRef,
  });

  return (
    <>
      <div ref={veilRef} className="sheet-veil" />
      <div ref={sheetRef} className="sheet">
        <div className="sheet-grabber">
          <div className="sheet-handle" />
          <h2 className="recall-title">{title}</h2>
        </div>
        <div
          ref={contentRef}
          className="sheet-content sheet-content--locked"
        >
          {children}
        </div>
      </div>
    </>
  );
}