import { forwardRef, useRef, useState } from "react";
import EllipsisIcon from "./assets/icons/ellipsis.svg?react";
import Person2Icon from "./assets/icons/person.2.svg?react";
import PlusIcon from "./assets/icons/plus.svg?react";
import { TopBarPlusMenu } from "./TopBarPlusMenu";

export const TopBar = forwardRef<HTMLElement>(function TopBar(_props, ref) {
  const plusBtnRef = useRef<HTMLButtonElement>(null);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);

  return (
    <header ref={ref} className="top-bar">
      <h1 className="top-bar__title">Réception</h1>
      <div className="top-bar__pill">
        <button
          ref={plusBtnRef}
          type="button"
          className="top-bar__btn"
          aria-label="Ajouter"
          aria-haspopup="menu"
          aria-expanded={plusMenuOpen}
          onClick={(e) => {
            e.stopPropagation();
            if (!plusMenuOpen) setPlusMenuOpen(true);
          }}
        >
          <PlusIcon className="top-bar__icon top-bar__icon--plus" aria-hidden />
        </button>
        <button type="button" className="top-bar__btn" aria-label="Contacts">
          <Person2Icon
            className="top-bar__icon top-bar__icon--person"
            aria-hidden
          />
        </button>
        <button type="button" className="top-bar__btn" aria-label="Plus">
          <EllipsisIcon
            className="top-bar__icon top-bar__icon--ellipsis"
            aria-hidden
          />
        </button>
      </div>
      {plusMenuOpen ? (
        <TopBarPlusMenu
          anchorRef={plusBtnRef}
          onExit={() => setPlusMenuOpen(false)}
        />
      ) : null}
    </header>
  );
});