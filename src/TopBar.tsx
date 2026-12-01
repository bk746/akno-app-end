/* VERROUILLÉ — validé sur iPhone par Keryan le 29/11/2026. Ne pas modifier sans son accord explicite. Réutiliser tel quel, seul le contenu change. */

import { forwardRef, useState } from "react";
import { ModalSheet } from "./components/ModalSheet/ModalSheet";
import { ContactsList } from "./components/ContactsList/ContactsList";
import { NewNote } from "./components/NewNote/NewNote";
import { PushPage } from "./components/PushPage/PushPage";
import EllipsisIcon from "./assets/icons/ellipsis.svg?react";
import Person2Icon from "./assets/icons/person.2.svg?react";
import PlusIcon from "./assets/icons/plus.svg?react";

export const TopBar = forwardRef<HTMLDivElement>(function TopBar(_props, ref) {
  const [modalOpen, setModalOpen] = useState(false);
  const [isContactsOpen, setIsContactsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  return (
    <header className="top-bar">
      <h1 className="top-bar__title">Réception</h1>
      <div ref={ref} className="top-bar__motion">
      <div className="top-bar__pill">
        <button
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
        <button
          type="button"
          className="top-bar__btn"
          aria-label="Contacts"
          onClick={(e) => {
            e.stopPropagation();
            if (!isContactsOpen) setIsContactsOpen(true);
          }}
        >
          <Person2Icon
            className="top-bar__icon top-bar__icon--person"
            aria-hidden
          />
        </button>
        <button
          type="button"
          className="top-bar__btn"
          aria-label="Réglages"
          onPointerUp={(e) => {
            e.stopPropagation();
            if (!isSettingsOpen) setIsSettingsOpen(true);
          }}
        >
          <EllipsisIcon
            className="top-bar__icon top-bar__icon--ellipsis"
            aria-hidden
          />
        </button>
      </div>
      </div>
      <ModalSheet
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title=""
        headerBackground="#F2F2F7"
      >
        {modalOpen ? <NewNote onClose={() => setModalOpen(false)} /> : null}
      </ModalSheet>
      <ModalSheet
        open={isContactsOpen}
        onClose={() => setIsContactsOpen(false)}
        title="Contacts"
        blurHeader
      >
        {isContactsOpen ? <ContactsList /> : null}
      </ModalSheet>
      <PushPage
        open={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        title="Réglages"
      />
    </header>
  );
});