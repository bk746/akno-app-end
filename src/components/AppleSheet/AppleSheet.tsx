/* VERROUILLÉ — validé sur iPhone par Keryan le 29/11/2026 (en-tête « À rappeler » mis à jour ce jour). Ne pas modifier sans son accord explicite. */

import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import {
  useSheetGesture,
  type SheetSnapIndex,
} from "./useSheetGesture";
import "./AppleSheet.css";

export type AppleSheetHandle = {
  snapToIndex: (index: SheetSnapIndex) => void;
};

export type AppleSheetProps = {
  title: string;
  children: ReactNode;
  headerRef?: RefObject<HTMLElement | null>;
  openTop?: number;
  animateIn?: boolean;
  closing?: boolean;
  onDismiss?: () => void;
};

export const AppleSheet = forwardRef<AppleSheetHandle, AppleSheetProps>(
  function AppleSheet(
    { title, children, headerRef, openTop, animateIn, closing, onDismiss },
    ref,
  ) {
    const sheetRef = useRef<HTMLDivElement>(null);
    const veilRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const sheetHeaderRef = useRef<HTMLElement>(null);
    const fallbackHeaderRef = useRef<HTMLElement>(null);

    useLayoutEffect(() => {
      const sheet = sheetRef.current;
      const header = sheetHeaderRef.current;
      if (!sheet || !header) return;

      const syncHeaderHeight = () => {
        sheet.style.setProperty(
          "--sheet-header-height",
          `${header.offsetHeight}px`,
        );
      };

      syncHeaderHeight();
      const observer = new ResizeObserver(syncHeaderHeight);
      observer.observe(header);
      return () => observer.disconnect();
    }, [title]);

    const { snapToIndex } = useSheetGesture({
      sheetRef,
      veilRef,
      contentRef,
      topBarRef: headerRef ?? fallbackHeaderRef,
      openTop,
      animateIn,
      closing,
      onDismiss,
    });

    useImperativeHandle(ref, () => ({ snapToIndex }), [snapToIndex]);

    return (
      <>
        <div ref={veilRef} className="sheet-veil" />
        <div ref={sheetRef} className="sheet">
          <header ref={sheetHeaderRef} className="sheet-header">
            <div className="sheet-grabber">
              <div className="sheet-handle" />
            </div>
            <h2 className="recall-title">{title}</h2>
          </header>
          <div
            ref={contentRef}
            className="sheet-content sheet-content--locked"
          >
            {children}
          </div>
        </div>
      </>
    );
  },
);