import { useState } from "react";
import type { ContractType, TeamMember, TeamMemberDraft } from "../../store/team";
import { CONTRACT_TYPES, TEAM_COLOR_OPTIONS } from "./teamColors";
import "./NewEmployee.css";

export type NewEmployeeProps = {
  onClose: () => void;
  onSave: (draft: TeamMemberDraft) => void | Promise<void>;
  member?: TeamMember;
  onDeleteRequest?: () => void;
};

export function NewEmployee({
  onClose,
  onSave,
  member,
  onDeleteRequest,
}: NewEmployeeProps) {
  const [firstName, setFirstName] = useState(member?.firstName ?? "");
  const [lastName, setLastName] = useState(member?.lastName ?? "");
  const [role, setRole] = useState(member?.role ?? "");
  const [phone, setPhone] = useState(member?.phone ?? "");
  const [email, setEmail] = useState(member?.email ?? "");
  const [hireDate, setHireDate] = useState(member?.hireDate ?? "");
  const [contractType, setContractType] = useState<ContractType>(
    member?.contractType ?? "CDI",
  );
  const [hourlyRate, setHourlyRate] = useState(member?.hourlyRate ?? "");
  const [skills, setSkills] = useState<string[]>(member?.skills ?? []);
  const [skillInput, setSkillInput] = useState("");
  const [color, setColor] = useState<string>(
    member?.color ?? TEAM_COLOR_OPTIONS[0],
  );
  const [notes, setNotes] = useState(member?.notes ?? "");

  const canSave =
    firstName.trim().length > 0 && lastName.trim().length > 0;

  const addSkill = () => {
    const v = skillInput.trim();
    if (!v || skills.includes(v)) return;
    setSkills((s) => [...s, v].slice(0, 12));
    setSkillInput("");
  };

  const handleSave = () => {
    if (!canSave) return;
    onSave({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      role: role.trim(),
      phone: phone.trim(),
      email: email.trim(),
      hireDate: hireDate.trim(),
      contractType,
      hourlyRate: hourlyRate.trim(),
      skills,
      color,
      notes: notes.trim(),
    });
    onClose();
  };

  return (
    <div className="new-employee">
      <h1 className="new-employee__title">
        {member ? "Modifier le salarié" : "Nouveau salarié"}
      </h1>

      <div className="new-employee__scroll">
        <div className="new-employee__card">
          <input
            type="text"
            className="new-employee__field"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            placeholder="Prénom"
            autoComplete="given-name"
          />
          <div className="new-employee__sep" />
          <input
            type="text"
            className="new-employee__field"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            placeholder="Nom"
            autoComplete="family-name"
          />
          <div className="new-employee__sep" />
          <input
            type="text"
            className="new-employee__field"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="Poste"
          />
          <div className="new-employee__sep" />
          <input
            type="tel"
            className="new-employee__field"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Téléphone"
            autoComplete="tel"
          />
          <div className="new-employee__sep" />
          <input
            type="email"
            className="new-employee__field"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="E-mail"
            autoComplete="email"
          />
          <div className="new-employee__sep" />
          <input
            type="date"
            className="new-employee__field"
            value={hireDate}
            onChange={(e) => setHireDate(e.target.value)}
            placeholder="Date d'embauche"
          />
        </div>

        <p className="new-employee__label">Type de contrat</p>
        <div className="new-employee__card">
          <div className="new-employee__contracts">
            {CONTRACT_TYPES.map((c) => (
              <button
                key={c}
                type="button"
                className={`new-employee__chip${contractType === c ? " new-employee__chip--on" : ""}`}
                onClick={() => setContractType(c)}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div className="new-employee__card">
          <input
            type="text"
            inputMode="decimal"
            className="new-employee__field"
            value={hourlyRate}
            onChange={(e) => setHourlyRate(e.target.value)}
            placeholder="Taux horaire (€)"
          />
        </div>

        <p className="new-employee__label">Compétences</p>
        <div className="new-employee__card">
          <div className="new-employee__skill-row">
            <input
              type="text"
              className="new-employee__field"
              value={skillInput}
              onChange={(e) => setSkillInput(e.target.value)}
              placeholder="Ajouter une compétence"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addSkill();
                }
              }}
            />
            <button
              type="button"
              className="new-employee__skill-add"
              onClick={addSkill}
            >
              +
            </button>
          </div>
          {skills.length > 0 ? (
            <div className="new-employee__skills">
              {skills.map((s) => (
                <span key={s} className="new-employee__skill">
                  {s}
                  <button
                    type="button"
                    className="new-employee__skill-x"
                    aria-label={`Retirer ${s}`}
                    onClick={() =>
                      setSkills((list) => list.filter((x) => x !== s))
                    }
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : null}
        </div>

        <p className="new-employee__label">Couleur</p>
        <div className="new-employee__card">
          <div className="new-employee__colors">
            {TEAM_COLOR_OPTIONS.map((c) => (
              <button
                key={c}
                type="button"
                className={`new-employee__color${color === c ? " new-employee__color--on" : ""}`}
                style={{ background: c }}
                aria-label={`Couleur ${c}`}
                onClick={() => setColor(c)}
              />
            ))}
          </div>
        </div>

        <div className="new-employee__card">
          <textarea
            className="new-employee__field new-employee__field--notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes"
            rows={4}
          />
        </div>
      </div>

      <div className="new-employee__footer">
        {onDeleteRequest ? (
          <button
            type="button"
            className="new-employee__save"
            onClick={onDeleteRequest}
          >
            Supprimer le salarié
          </button>
        ) : null}
        <button
          type="button"
          className="new-employee__save"
          data-tour="mission-employe-save"
          disabled={!canSave}
          onClick={handleSave}
        >
          Enregistrer
        </button>
      </div>
    </div>
  );
}