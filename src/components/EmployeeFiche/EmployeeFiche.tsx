import { Mail, MessageSquareText, Phone } from "lucide-react";
import {
  memberFullName,
  memberInitials,
  type TeamMember,
} from "../../store/team";
import { EmployeeSchedule } from "./EmployeeSchedule";
import "./EmployeeFiche.css";
import { fmtDate } from "../../lib/intlCache";

export type EmployeeFicheProps = {
  member: TeamMember;
  onClose: () => void;
  onRequestEdit?: () => void;
  onRequestDelete?: () => void;
};

function formatHireDate(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return fmtDate(d, "fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function EmployeeFiche({
  member,
  onClose,
  onRequestEdit,
  onRequestDelete,
}: EmployeeFicheProps) {
  void onClose;

  const name = memberFullName(member);
  const rawPhone = member.phone.replace(/\s/g, "");
  const hasPhone = rawPhone.length > 0;
  const hasEmail = member.email.trim().length > 0;

  const noop = () => {};

  return (
    <div className="employee-fiche">
      <div className="employee-fiche__scroll">
        <header className="employee-fiche__hero">
          <span
            className="employee-fiche__avatar"
            style={{ background: member.color }}
            aria-hidden
          >
            {memberInitials(member)}
          </span>
          <h1 className="employee-fiche__name">{name}</h1>
          {member.role ? (
            <p className="employee-fiche__role">{member.role}</p>
          ) : null}
        </header>

        <div className="employee-fiche__acts">
          <button
            type="button"
            className="employee-fiche__act"
            aria-label="Appeler"
            disabled={!hasPhone}
            onClick={hasPhone ? noop : undefined}
          >
            <span className="employee-fiche__act-circle">
              <Phone size={20} strokeWidth={1.75} aria-hidden />
            </span>
          </button>
          <button
            type="button"
            className="employee-fiche__act"
            aria-label="Message"
            disabled={!hasPhone}
            onClick={hasPhone ? noop : undefined}
          >
            <span className="employee-fiche__act-circle">
              <MessageSquareText size={20} strokeWidth={1.75} aria-hidden />
            </span>
          </button>
          <button
            type="button"
            className="employee-fiche__act"
            aria-label="E-mail"
            disabled={!hasEmail}
            onClick={hasEmail ? noop : undefined}
          >
            <span className="employee-fiche__act-circle">
              <Mail size={20} strokeWidth={1.75} aria-hidden />
            </span>
          </button>
        </div>

        <div className="employee-fiche__cards">
          <div className="employee-fiche__card">
            <p className="employee-fiche__card-k">Contrat</p>
            <p className="employee-fiche__card-v">{member.contractType}</p>
          </div>
          <div className="employee-fiche__card">
            <p className="employee-fiche__card-k">Date d&apos;embauche</p>
            <p className="employee-fiche__card-v">
              {formatHireDate(member.hireDate)}
            </p>
          </div>
          <div className="employee-fiche__card">
            <p className="employee-fiche__card-k">Taux horaire</p>
            <p className="employee-fiche__card-v">
              {member.hourlyRate
                ? `${member.hourlyRate} €`
                : "—"}
            </p>
          </div>
          {member.phone ? (
            <div className="employee-fiche__card">
              <p className="employee-fiche__card-k">Téléphone</p>
              <p className="employee-fiche__card-v">{member.phone}</p>
            </div>
          ) : null}
          {member.email ? (
            <div className="employee-fiche__card">
              <p className="employee-fiche__card-k">E-mail</p>
              <p className="employee-fiche__card-v">{member.email}</p>
            </div>
          ) : null}
          <div className="employee-fiche__card">
            <p className="employee-fiche__card-k">Compétences</p>
            {member.skills.length > 0 ? (
              <div className="employee-fiche__skills">
                {member.skills.map((s) => (
                  <span key={s} className="employee-fiche__skill">
                    {s}
                  </span>
                ))}
              </div>
            ) : (
              <p className="employee-fiche__card-v">—</p>
            )}
          </div>
          <div className="employee-fiche__card">
            <p className="employee-fiche__card-k">Notes</p>
            <p
              className={`employee-fiche__notes${member.notes ? "" : " employee-fiche__notes--empty"}`}
            >
              {member.notes || "Aucune note."}
            </p>
          </div>
        </div>

        <EmployeeSchedule employeeId={member.id} />

        {onRequestEdit || onRequestDelete ? (
          <div className="employee-fiche__actions">
            {onRequestEdit ? (
              <button
                type="button"
                className="employee-fiche__action"
                onClick={onRequestEdit}
              >
                Modifier le salarié
              </button>
            ) : null}
            {onRequestDelete ? (
              <button
                type="button"
                className="employee-fiche__action employee-fiche__action--danger"
                onClick={onRequestDelete}
              >
                Supprimer le salarié
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}