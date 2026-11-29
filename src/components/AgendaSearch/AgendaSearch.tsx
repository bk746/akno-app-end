import { useEffect, useMemo, useRef, useState } from "react";
import { MapPin, Search, X } from "lucide-react";
import { useAgenda, type AgendaAppointment, type AgendaTask } from "../../store/agenda";
import { memberInitials, useTeam } from "../../store/team";
import "../AgendaDay/AgendaDay.css";
import "./AgendaSearch.css";

const TYPE_COLOR: Record<AgendaAppointment["type"], string> = {
  devis: "#007AFF",
  chantier: "#FF9500",
  depannage: "#FF3B30",
};

const TYPE_LABEL: Record<AgendaAppointment["type"], string> = {
  devis: "Devis",
  chantier: "Chantier",
  depannage: "Dépannage",
};

function normalize(s: string) {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

function formatDateLabel(iso: string) {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

function dateFromIso(iso: string) {
  const d = new Date(`${iso}T12:00:00`);
  d.setHours(0, 0, 0, 0);
  return d;
}

function splitHighlight(text: string, query: string) {
  const nq = normalize(query.trim());
  if (!nq) return [{ text, match: false }];
  const nt = normalize(text);
  const idx = nt.indexOf(nq);
  if (idx < 0) return [{ text, match: false }];
  return [
    { text: text.slice(0, idx), match: false },
    { text: text.slice(idx, idx + query.trim().length), match: true },
    { text: text.slice(idx + query.trim().length), match: false },
  ].filter((p) => p.text.length > 0);
}

function Highlight({ text, query }: { text: string; query: string }) {
  const parts = splitHighlight(text, query);
  return (
    <>
      {parts.map((p, i) =>
        p.match ? (
          <mark key={i}>{p.text}</mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

export type AgendaSearchProps = {
  onSelectAppointment: (dateIso: string) => void;
};

function AgendaSearchResults({
  query,
  onSelectAppointment,
}: {
  query: string;
  onSelectAppointment: (dateIso: string) => void;
}) {
  const { appointments, tasks } = useAgenda();
  const { members } = useTeam();
  const trimmed = query.trim();

  const { appts, taskHits } = useMemo(() => {
    const nq = normalize(trimmed);
    if (!nq) return { appts: [] as AgendaAppointment[], taskHits: [] as AgendaTask[] };
    const appts = appointments.filter((a) =>
      [a.client, a.address, a.subject].some((f) => normalize(f).includes(nq)),
    );
    const taskHits = tasks.filter((t) => normalize(t.title).includes(nq));
    appts.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
    return { appts, taskHits };
  }, [appointments, tasks, trimmed]);

  if (!trimmed) {
    return (
      <div className="agenda-search-results">
        <p className="agenda-search-results__hint">
          Recherche un client, une adresse ou une tâche
        </p>
      </div>
    );
  }

  if (appts.length === 0 && taskHits.length === 0) {
    return (
      <div className="agenda-search-results">
        <p className="agenda-search-results__empty">
          Aucun résultat pour « {trimmed} »
        </p>
      </div>
    );
  }

  return (
    <div className="agenda-search-results">
      {appts.length > 0 ? (
        <section className="agenda-day__section" aria-label="Rendez-vous">
          <h3 className="agenda-day__section-title">Rendez-vous</h3>
          {appts.map((rdv) => {
            const color = TYPE_COLOR[rdv.type];
            const assignee = rdv.employeeId
              ? members.find((m) => m.id === rdv.employeeId)
              : undefined;
            return (
              <div key={rdv.id} className="agenda-search-results__item">
                <p className="agenda-search-results__date">
                  {formatDateLabel(rdv.date)}
                </p>
                <ul className="agenda-day__cards">
                  <li className="agenda-day__card">
                    <button
                      type="button"
                      className="agenda-search-results__card-btn"
                      onClick={() => onSelectAppointment(rdv.date)}
                    >
                      <span
                        className="agenda-day__card-bar"
                        style={{ background: color }}
                        aria-hidden
                      />
                      <div className="agenda-day__card-body">
                        {assignee ? (
                          <span
                            className="agenda-day__card-assignee"
                            style={{ background: assignee.color }}
                            aria-hidden
                          >
                            {memberInitials(assignee)}
                          </span>
                        ) : null}
                        <p className="agenda-day__card-time">
                          {rdv.start} – {rdv.end}
                        </p>
                        <p className="agenda-day__card-client">
                          <Highlight text={rdv.client} query={trimmed} />
                        </p>
                        <p className="agenda-day__card-address">
                          <MapPin
                            className="agenda-day__card-pin"
                            size={14}
                            strokeWidth={2}
                            aria-hidden
                          />
                          <Highlight text={rdv.address} query={trimmed} />
                        </p>
                        {rdv.subject ? (
                          <p
                            className="agenda-day__card-client"
                            style={{
                              marginTop: 4,
                              fontWeight: 400,
                              fontSize: 15,
                            }}
                          >
                            <Highlight text={rdv.subject} query={trimmed} />
                          </p>
                        ) : null}
                        <span
                          className="agenda-day__type-pill"
                          style={{
                            color,
                            background: `color-mix(in srgb, ${color} 14%, transparent)`,
                          }}
                        >
                          {TYPE_LABEL[rdv.type]}
                        </span>
                      </div>
                    </button>
                  </li>
                </ul>
              </div>
            );
          })}
        </section>
      ) : null}

      {taskHits.length > 0 ? (
        <section className="agenda-day__section" aria-label="Tâches">
          <h3 className="agenda-day__section-title">Tâches</h3>
          <ul className="agenda-day__tasks">
            {taskHits.map((task) => (
              <li key={task.id} className="agenda-day__task">
                <span
                  className={`agenda-day__task-check${task.done ? " agenda-day__task-check--done" : ""}`}
                  aria-hidden
                />
                <span
                  className={`agenda-day__task-text${task.done ? " agenda-day__task-text--done" : ""}`}
                >
                  <Highlight text={task.title} query={trimmed} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

export function AgendaSearch({ onSelectAppointment }: AgendaSearchProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, []);

  return (
    <div className="agenda-search">
      <div className="agenda-search__scroll">
        <form
          className="agenda-search__field"
          onSubmit={(e) => e.preventDefault()}
        >
          <Search
            className="agenda-search__field-icon"
            size={17}
            strokeWidth={2.2}
            aria-hidden
          />
          <input
            ref={inputRef}
            type="search"
            className="agenda-search__input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Client, adresse, tâche…"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
          />
          {query.length > 0 ? (
            <button
              type="button"
              className="agenda-search__clear"
              aria-label="Effacer"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
            >
              <X size={12} strokeWidth={2.5} />
            </button>
          ) : null}
        </form>
        <AgendaSearchResults
          query={query}
          onSelectAppointment={onSelectAppointment}
        />
      </div>
    </div>
  );
}

export function parseAgendaDateKey(iso: string) {
  return dateFromIso(iso);
}