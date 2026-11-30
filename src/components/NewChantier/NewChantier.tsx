import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEventHandler,
} from "react";
import { Check } from "lucide-react";
import {
  memberFullName,
  memberInitials,
  useTeam,
} from "../../store/team";
import type {
  ChantierStatusInput,
  NewChantierInput,
} from "../../store/chantiers";
import type { Chantier } from "../../store/chantiers";
import "../NewNote/NewNote.css";
import "./NewChantier.css";

const STATUS_OPTIONS: ChantierStatusInput[] = [
  "En cours",
  "À venir",
  "Terminé",
  "En retard",
];

export type NewChantierDraft = Omit<NewChantierInput, "lat" | "lng">;

export type NewChantierProps = {
  onClose: () => void;
  /** Enregistre le chantier (géocodage compris). Le parent ferme le formulaire. */
  onSave: (draft: NewChantierDraft) => Promise<void>;
  /** Mode édition : champs préremplis. */
  initial?: Chantier;
  heading?: string;
  submitLabel?: string;
  savingLabel?: string;
};

function isoToday(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

const rowStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 12,
  minHeight: 44,
};

const labelStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  fontSize: 17,
  color: "#000",
};

const inlineInput: CSSProperties = {
  flex: "none",
  border: "none",
  background: "transparent",
  color: "#007AFF",
  fontFamily: "inherit",
  fontSize: 17,
  outline: "none",
  textAlign: "right",
};

export function NewChantier({
  onSave,
  initial,
  heading = "Nouveau chantier",
  submitLabel = "Ajouter",
  savingLabel = "Ajout…",
}: NewChantierProps) {
  const { members } = useTeam();
  const titleRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const mountedRef = useRef(true);
  const keyboardOpenRef = useRef(false);
  const viewportBaselineRef = useRef(0);
  const focusScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const [title, setTitle] = useState(initial?.title ?? "");
  const [client, setClient] = useState(initial?.client ?? "");
  const [address, setAddress] = useState(initial?.adresse ?? "");
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [startDate, setStartDate] = useState(
    () => initial?.startDate ?? isoToday(),
  );
  const [endDate, setEndDate] = useState(
    () => initial?.endDate ?? isoToday(30),
  );
  const [status, setStatus] = useState<ChantierStatusInput>(
    initial?.status ?? "À venir",
  );
  const [teamIds, setTeamIds] = useState<string[]>(initial?.equipe ?? []);
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [saving, setSaving] = useState(false);

  const canSave =
    title.trim().length > 0 && address.trim().length > 0 && !saving;

  const sortedMembers = useMemo(
    () =>
      [...members].sort((a, b) =>
        memberFullName(a).localeCompare(memberFullName(b), "fr", {
          sensitivity: "base",
        }),
      ),
    [members],
  );

  const handleFieldFocus = useCallback<FocusEventHandler<HTMLElement>>((e) => {
    const el = e.currentTarget;
    if (focusScrollTimerRef.current) {
      clearTimeout(focusScrollTimerRef.current);
    }
    focusScrollTimerRef.current = window.setTimeout(() => {
      focusScrollTimerRef.current = null;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 300);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const id = requestAnimationFrame(() => titleRef.current?.focus());
    const vv = window.visualViewport;
    if (vv) {
      viewportBaselineRef.current = vv.height;
      const onViewportResize = () => {
        if (vv.height >= viewportBaselineRef.current * 0.92) {
          viewportBaselineRef.current = Math.max(
            viewportBaselineRef.current,
            vv.height,
          );
        }
        const open = vv.height < viewportBaselineRef.current * 0.85;
        if (keyboardOpenRef.current && !open) {
          window.scrollTo(0, 0);
          window.setTimeout(() => window.scrollTo(0, 0), 150);
        }
        keyboardOpenRef.current = open;
      };
      vv.addEventListener("resize", onViewportResize);
      return () => {
        mountedRef.current = false;
        cancelAnimationFrame(id);
        vv.removeEventListener("resize", onViewportResize);
        if (focusScrollTimerRef.current) {
          clearTimeout(focusScrollTimerRef.current);
        }
      };
    }
    return () => {
      mountedRef.current = false;
      cancelAnimationFrame(id);
      if (focusScrollTimerRef.current) {
        clearTimeout(focusScrollTimerRef.current);
      }
    };
  }, []);

  const growNotes = () => {
    const el = notesRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  };

  const toggleMember = (id: string) =>
    setTeamIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await onSave({
        title: title.trim(),
        client: client.trim(),
        adresse: address.trim(),
        phone: phone.trim(),
        startDate,
        endDate: endDate < startDate ? startDate : endDate,
        status,
        equipe: teamIds,
        notes: notes.trim(),
      });
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  return (
    <div className="new-note chantier-form">
      <h1 className="new-note__title">{heading}</h1>

      <div className="new-note__scroll">
        <div className="new-note__card">
          <input
            ref={titleRef}
            type="text"
            className="new-note__field new-note__field--name"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Objet du chantier"
            autoComplete="off"
            onFocus={handleFieldFocus}
          />
          <div className="new-note__sep" />
          <input
            type="text"
            className="new-note__field new-note__field--subject"
            value={client}
            onChange={(e) => setClient(e.target.value)}
            placeholder="Client"
            autoComplete="off"
            onFocus={handleFieldFocus}
          />
          <div className="new-note__sep" />
          <input
            type="text"
            className="new-note__field new-note__field--subject"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Adresse"
            autoComplete="street-address"
            onFocus={handleFieldFocus}
          />
          <div className="new-note__sep" />
          <input
            type="tel"
            className="new-note__field new-note__field--subject"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Téléphone"
            autoComplete="tel"
            onFocus={handleFieldFocus}
          />
        </div>

        <div className="new-note__card">
          <label style={rowStyle}>
            <span style={labelStyle}>Début</span>
            <input
              type="date"
              style={inlineInput}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              onFocus={handleFieldFocus}
            />
          </label>
          <div className="new-note__sep" />
          <label style={rowStyle}>
            <span style={labelStyle}>Fin</span>
            <input
              type="date"
              style={inlineInput}
              value={endDate}
              min={startDate}
              onChange={(e) => setEndDate(e.target.value)}
              onFocus={handleFieldFocus}
            />
          </label>
          <div className="new-note__sep" />
          <label style={rowStyle}>
            <span style={labelStyle}>Statut</span>
            <select
              style={{ ...inlineInput, appearance: "none" }}
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as ChantierStatusInput)
              }
              onFocus={handleFieldFocus}
            >
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="new-note__card new-note__card--flags">
          {sortedMembers.length === 0 ? (
            <p
              style={{
                margin: 0,
                padding: "14px 16px",
                fontSize: 17,
                color: "#8E8E93",
              }}
            >
              Aucun salarié
            </p>
          ) : (
            sortedMembers.map((m, i) => {
              const on = teamIds.includes(m.id);
              return (
                <div key={m.id}>
                  {i > 0 ? (
                    <div className="new-note__sep new-note__sep--inset" />
                  ) : null}
                  <button
                    type="button"
                    className="new-note__flag-row"
                    aria-pressed={on}
                    onClick={() => toggleMember(m.id)}
                    style={{
                      width: "100%",
                      border: "none",
                      background: "transparent",
                      font: "inherit",
                      textAlign: "left",
                    }}
                  >
                    <span
                      aria-hidden
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flex: "none",
                        width: 30,
                        height: 30,
                        borderRadius: "50%",
                        background: m.color,
                        color: "#fff",
                        fontSize: 12,
                        fontWeight: 600,
                      }}
                    >
                      {memberInitials(m)}
                    </span>
                    <span className="new-note__flag-label">
                      {memberFullName(m)}
                    </span>
                    <span
                      aria-hidden
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: 24,
                        height: 24,
                        borderRadius: "50%",
                        background: on ? "#007AFF" : "transparent",
                        border: on ? "none" : "1.5px solid #C7C7CC",
                        color: "#fff",
                        boxSizing: "border-box",
                      }}
                    >
                      {on ? <Check size={15} strokeWidth={3} /> : null}
                    </span>
                  </button>
                </div>
              );
            })
          )}
        </div>
        <p className="new-note__hint" style={{ margin: "-8px 16px 20px" }}>
          Équipe : sélectionne un ou plusieurs salariés.
        </p>

        <div className="new-note__card">
          <textarea
            ref={notesRef}
            className="new-note__field new-note__field--description"
            value={notes}
            onChange={(e) => {
              setNotes(e.target.value);
              growNotes();
            }}
            placeholder="Notes"
            rows={3}
            onFocus={handleFieldFocus}
          />
        </div>
      </div>

      <div className="new-note__footer">
        <button
          type="button"
          className="new-note__save"
          disabled={!canSave}
          onClick={() => void handleSave()}
        >
          {saving ? savingLabel : submitLabel}
        </button>
      </div>
    </div>
  );
}

export default NewChantier;
