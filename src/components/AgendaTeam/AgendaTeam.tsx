import { useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { PushPage } from "../PushPage/PushPage";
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
import "./AgendaTeam.css";

export function AgendaTeam() {
  const { members, addMember } = useTeam();
  const [newOpen, setNewOpen] = useState(false);
  const [selected, setSelected] = useState<TeamMember | null>(null);

  const sorted = [...members].sort((a, b) =>
    memberFullName(a).localeCompare(memberFullName(b), "fr", {
      sensitivity: "base",
    }),
  );

  const handleSave = (draft: TeamMemberDraft) => {
    addMember(draft);
  };

  return (
    <div className="agenda-team">
      <button
        type="button"
        className="agenda-team__add"
        onClick={() => setNewOpen(true)}
      >
        <Plus size={20} strokeWidth={2.2} aria-hidden />
        Ajouter un salarié
      </button>

      {sorted.length === 0 ? (
        <FacturationSheetEmpty {...sheetEmptyPresets.team} />
      ) : (
        <ul className="agenda-team__group">
          {sorted.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                className="agenda-team__row"
                onClick={() => setSelected(m)}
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
            onSave={handleSave}
          />
        ) : null}
      </PushPage>

      <PushPage
        open={!!selected}
        onClose={() => setSelected(null)}
        title=""
        transparentHeader
      >
        {selected ? (
          <EmployeeFiche member={selected} onClose={() => setSelected(null)} />
        ) : null}
      </PushPage>
    </div>
  );
}