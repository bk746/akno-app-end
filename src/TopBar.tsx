import { forwardRef } from "react";
import ellipsisIcon from "./assets/icons/ellipsis.png";
import person2Icon from "./assets/icons/person.2.png";
import plusIcon from "./assets/icons/plus.png";

export const TopBar = forwardRef<HTMLElement>(function TopBar(_props, ref) {
  return (
    <header ref={ref} className="top-bar">
      <h1 className="top-bar__title">Réception</h1>
      <div className="top-bar__pill">
        <button type="button" className="top-bar__btn" aria-label="Ajouter">
          <img
            src={plusIcon}
            className="top-bar__icon top-bar__icon--plus"
            alt=""
            aria-hidden
            draggable={false}
          />
        </button>
        <button type="button" className="top-bar__btn" aria-label="Contacts">
          <img
            src={person2Icon}
            className="top-bar__icon top-bar__icon--person"
            alt=""
            aria-hidden
            draggable={false}
          />
        </button>
        <button type="button" className="top-bar__btn" aria-label="Plus">
          <img
            src={ellipsisIcon}
            className="top-bar__icon top-bar__icon--ellipsis"
            alt=""
            aria-hidden
            draggable={false}
          />
        </button>
      </div>
    </header>
  );
});