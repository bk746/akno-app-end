import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";

const OPEN_EASING = "cubic-bezier(0.32, 0.72, 0, 1)";

type TopBarPlusMenuProps = {
  anchorRef: RefObject<HTMLButtonElement | null>;
  onExit: () => void;
};

export function TopBarPlusMenu({ anchorRef, onExit }: TopBarPlusMenuProps) {
  const [visible, setVisible] = useState(false);
  const [position, setPosition] = useState({ top: 0, right: 0 });
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = anchorRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPosition({
      top: rect.bottom + 8,
      right: window.innerWidth - rect.right,
    });
    const id = requestAnimationFrame(() => {
      requestAnimationFrame(() => setVisible(true));
    });
    return () => cancelAnimationFrame(id);
  }, [anchorRef]);

  const close = () => {
    setVisible(false);
  };

  const onMenuTransitionEnd = (e: React.TransitionEvent<HTMLDivElement>) => {
    if (e.target !== menuRef.current) return;
    if (e.propertyName !== "opacity") return;
    if (!visible) {
      onExit();
    }
  };

  return createPortal(
    <div
      className={`top-bar-menu-layer${visible ? " top-bar-menu-layer--active" : ""}`}
    >
      <button
        type="button"
        className="top-bar-menu-dismiss"
        aria-label="Fermer le menu"
        onPointerDown={close}
      />
      <div
        ref={menuRef}
        className={`top-bar-menu${visible ? " top-bar-menu--visible" : ""}`}
        style={{
          top: position.top,
          right: position.right,
          transition: visible
            ? `transform 0.35s ${OPEN_EASING}, opacity 0.35s ${OPEN_EASING}`
            : "transform 0.2s ease-out, opacity 0.2s ease-out",
        }}
        onTransitionEnd={onMenuTransitionEnd}
        onPointerDown={(e) => e.stopPropagation()}
        role="menu"
      >
        <div className="top-bar-menu__row" role="menuitem">
          Keryan
        </div>
      </div>
    </div>,
    document.body,
  );
}