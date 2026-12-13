import { useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Plus } from "lucide-react";
import { PushPage } from "../StablePushPage";
import { ModalSheet } from "../ModalSheet/ModalSheet";
import { EmployeeFiche } from "../EmployeeFiche/EmployeeFiche";
import { NewEmployee } from "../NewEmployee/NewEmployee";
import {
  memberFullName,
  memberInitials,
  useTeam,
  type TeamMember,
  type TeamMemberDraft,
} from "../../store/team";
import {
  FacturationSheetEmpty,
  sheetEmptyPresets,
} from "../Facturation/FacturationSheetEmpty";
import "../AppointmentFiche/AppointmentFiche.css";
import "./AgendaTeam.css";

function DeleteEmployeSheet({
  open,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;
  return createPortal(
    <div
      className="appt-fiche-sheet-root"
      role="presentation"
      onClick={onCancel}
    >
      <div
        className="appt-fiche-sheet"
        role="dialog"
        aria-labelledby="team-delete-title"
        onClick={(e) => e.stopPropagation()}
      >
        <p id="team-delete-title" className="appt-fiche-sheet__msg">
          Ce salarié sera définitivement retiré de l&apos;équipe.
        </p>
        <button
          type="button"
          className="appt-fiche-sheet__btn appt-fiche-sheet__btn--danger"
          onClick={onConfirm}
        >
          Supprimer le salarié
        </button>
      </div>
      <button
        type="button"
        className="appt-fiche-sheet__btn appt-fiche-sheet__btn--cancel"
        onClick={onCancel}
      >
        Annuler
      </button>
    </div>,
    document.body,
  );
}

export function AgendaTeam() {
  const { members, ready, createMember, updateMember, removeMember } = useTeam();
  const [newOpen, setNewOpen] = useState(false);
  const [selected, setSelected] = useState<TeamMember | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const sorted = [...members].sort((a, b) =>
    memberFullName(a).localeCompare(memberFullName(b), "fr", {
      sensitivity: "base",
    }),
  );

  const handleCreate = async (draft: TeamMemberDraft) => {
    setSaveError(null);
    const r = await createMember(draft);
    if (!r.ok) {
      setSaveError(r.error);
      return;
    }
    setNewOpen(false);
  };

  const handleUpdate = async (draft: TeamMemberDraft) => {
    if (!selected) return;
    setSaveError(null);
    const r = await updateMember(selected.id, draft);
    if (!r.ok) {
      setSaveError(r.error);
      return;
    }
    setSelected(r.member);
    setEditOpen(false);
  };

  const confirmDelete = async () => {
    if (!selected) return;
    const r = await removeMember(selected.id);
    setDeleteOpen(false);
    if (r.ok) {
      setEditOpen(false);
      setSelected(null);
    } else if (r.error) setSaveError(r.error);
  };

  return (
    <div className="agenda-team">
      <button
        type="button"
        className="agenda-team__add"
        data-tour="mission-equipe-add"
        onClick={() => {
          setSaveError(null);
          setNewOpen(true);
        }}
      >
        <Plus size={20} strokeWidth={2.2} aria-hidden />
        Ajouter un salarié
      </button>

      {saveError ? (
        <p className="agenda-team__role" role="alert">
          {saveError}
        </p>
      ) : null}

      {sorted.length === 0 ? (
        /* AD-96 · pas d'« Aucun membre » tant que la liste n'est pas connue (cache vide + 1er chargement). */
        ready ? (
          <FacturationSheetEmpty {...sheetEmptyPresets.team} compact />
        ) : null
      ) : (
        <ul className="agenda-team__group">
          {sorted.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                className="agenda-team__row"
                onClick={() => {
                  setSaveError(null);
                  setSelected(m);
                }}
              >
                <span
                  className="agenda-team__avatar"
                  style={{ background: m.color }}
                  aria-hidden
                >
                  {memberInitials(m)}
                </span>
                <span className="agenda-team__body">
                  <p className="agenda-team__name">{memberFullName(m)}</p>
                  {m.role ? (
                    <p className="agenda-team__role">{m.role}</p>
                  ) : null}
                </span>
                <ChevronRight
                  className="agenda-team__chevron"
                  size={20}
                  strokeWidth={2}
                  aria-hidden
                />
              </button>
            </li>
          ))}
        </ul>
      )}

      <PushPage
        open={newOpen}
        onClose={() => setNewOpen(false)}
        title=""
        transparentHeader
      >
        {newOpen ? (
          <NewEmployee
            onClose={() => setNewOpen(false)}
            onSave={handleCreate}
          />
        ) : null}
      </PushPage>

      <PushPage
        open={!!selected && !editOpen}
        onClose={() => setSelected(null)}
        title=""
        transparentHeader
      >
        {selected && !editOpen ? (
          <EmployeeFiche
            member={selected}
            onClose={() => setSelected(null)}
            onRequestEdit={() => {
              setSaveError(null);
              setEditOpen(true);
            }}
            onRequestDelete={() => setDeleteOpen(true)}
          />
        ) : null}
      </PushPage>

      <ModalSheet
        open={editOpen && !!selected}
        onClose={() => setEditOpen(false)}
        title=""
        headerBackground="#F2F2F7"
      >
        {editOpen && selected ? (
          <NewEmployee
            member={selected}
            onClose={() => setEditOpen(false)}
            onSave={handleUpdate}
            onDeleteRequest={() => setDeleteOpen(true)}
          />
        ) : null}
      </ModalSheet>

      <DeleteEmployeSheet
        open={deleteOpen}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}