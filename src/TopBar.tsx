import { forwardRef, useState, type RefObject } from "react";
import { ModalSheet } from "./components/ModalSheet/ModalSheet";
import EllipsisIcon from "./assets/icons/ellipsis.svg?react";
import Person2Icon from "./assets/icons/person.2.svg?react";
import PlusIcon from "./assets/icons/plus.svg?react";

type TopBarProps = {
  backdropRef: RefObject<HTMLElement | null>;
};

export const TopBar = forwardRef<HTMLElement, TopBarProps>(function TopBar(
  { backdropRef },
  ref,
) {
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <header ref={ref} className="top-bar">
      <h1 className="top-bar__title">Réception</h1>
      <div className="top-bar__pill">
        <button
          ref={plusBtnRef}
          type="button"
          className="top-bar__btn"
          aria-label="Ajouter"
          onClick={(e) => {
            e.stopPropagation();
            if (!modalOpen) setModalOpen(true);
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
      {modalOpen ? (
        <ModalSheet
          backdropRef={backdropRef}
          onClosed={() => setModalOpen(false)}
        />
      ) : null}
    </header>
  );
});