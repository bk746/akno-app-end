import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import { MapPin, Search, X } from "lucide-react";
import { useAgenda, type AgendaAppointment, type AgendaTask } from "../../store/agenda";
import { memberInitials, useTeam } from "../../store/team";
import "../AgendaDay/AgendaDay.css";
import "./AgendaSearch.css";

const MARGIN_X = 16;
const CLOSE_SIZE = 44;
const GAP = 8;
const BAR_SPRING = { type: "spring" as const, stiffness: 420, damping: 34 };
const FADE_MS = 120;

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

type BarFrame = {
  top: number;
  left: number;
  width: number;
  height: number;
};

type AgendaSearchProps = {
  open: boolean;
  onClose: () => void;
  headerRef: RefObject<HTMLElement | null>;
  query: string;
  onQueryChange: (value: string) => void;
};

export function AgendaSearch({
  open,
  onClose,
  headerRef,
  query,
  onQueryChange,
}: AgendaSearchProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [pillFrame, setPillFrame] = useState<BarFrame | null>(null);
  const [expanded, setExpanded] = useState(false);
  const closingRef = useRef(false);

  const measurePill = () => {
    const pill = agendaPillEl;
    if (!pill) return null;
    const r = pill.getBoundingClientRect();
    return { top: r.top, left: r.left, width: r.width, height: r.height };
  };

  const expandedFrame = (): BarFrame | null => {
    if (!pillFrame) return null;
    const vw = window.innerWidth;
    const totalW = vw - MARGIN_X * 2;
    return {
      top: pillFrame.top,
      left: MARGIN_X,
      width: totalW,
      height: 44,
    };
  };

  useLayoutEffect(() => {
    if (!open) return;
    closingRef.current = false;
    const frame = measurePill();
    if (!frame) return;
    setPillFrame(frame);
    setExpanded(false);
    requestAnimationFrame(() => setExpanded(true));
  }, [open]);

  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const title = header.querySelector(".top-bar__title") as HTMLElement | null;
    const pill = header.querySelector(".top-bar__pill") as HTMLElement | null;
    if (!title || !pill) return;
    const fade = open ? "0" : "1";
    title.style.transition = `opacity ${FADE_MS}ms ease`;
    pill.style.transition = `opacity ${FADE_MS}ms ease`;
    title.style.opacity = fade;
    pill.style.opacity = fade;
    title.style.pointerEvents = open ? "none" : "";
    pill.style.pointerEvents = open ? "none" : "";
    return () => {
      if (!open) {
        title.style.removeProperty("opacity");
        pill.style.removeProperty("opacity");
        title.style.removeProperty("pointer-events");
        pill.style.removeProperty("pointer-events");
      }
    };
  }, [open, headerRef]);

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => inputRef.current?.focus(), 180);
    return () => window.clearTimeout(id);
  }, [open]);

  const requestClose = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    inputRef.current?.blur();
    setExpanded(false);
    const header = headerRef.current;
    if (header) {
      const title = header.querySelector(".top-bar__title") as HTMLElement | null;
      const pill = header.querySelector(".top-bar__pill") as HTMLElement | null;
      if (title && pill) {
        title.style.opacity = "1";
        pill.style.opacity = "1";
        title.style.pointerEvents = "";
        pill.style.pointerEvents = "";
      }
    }
    window.setTimeout(() => {
      onClose();
      closingRef.current = false;
    }, 280);
  };

  const target =
    expanded && pillFrame ? expandedFrame()! : pillFrame;
  if (!target) return null;

  const fieldWidth = expanded
    ? target.width - CLOSE_SIZE - GAP
    : target.width;

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="agenda-search-bar"
          className={`agenda-search-bar${expanded ? " agenda-search-bar--interactive" : ""}`}
          initial={pillFrame ?? target}
          animate={{
            top: target.top,
            left: target.left,
            width: target.width,
            height: target.height,
            borderRadius: 22,
          }}
          exit={pillFrame ?? target}
          transition={BAR_SPRING}
          style={{ position: "fixed" }}
        >
          <motion.div
            className="agenda-search-bar__field-wrap"
            style={{ width: fieldWidth }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.12, delay: 0.05 } }}
          >
            <form
              className="agenda-search-bar__field"
              onSubmit={(e) => e.preventDefault()}
            >
              <Search
                className="agenda-search-bar__field-icon"
                size={17}
                strokeWidth={2.2}
                aria-hidden
              />
              <input
                ref={inputRef}
                type="search"
                className="agenda-search-bar__input"
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                placeholder="Client, adresse, tâche…"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="search"
              />
              {query.length > 0 ? (
                <button
                  type="button"
                  className="agenda-search-bar__clear"
                  aria-label="Effacer"
                  onClick={() => {
                    onQueryChange("");
                    inputRef.current?.focus();
                  }}
                >
                  <X size={14} strokeWidth={2.5} />
                </button>
              ) : null}
            </form>
          </motion.div>
          {expanded ? (
            <motion.button
              type="button"
              className="agenda-search-bar__close"
              aria-label="Fermer la recherche"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1, transition: { delay: 0.08 } }}
              onClick={requestClose}
            >
              <X size={20} strokeWidth={2.5} />
            </motion.button>
          ) : null}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export let agendaPillEl: HTMLElement | null = null;

export function registerAgendaPill(el: HTMLElement | null) {
  agendaPillEl = el;
}

type AgendaSearchResultsProps = {
  query: string;
  onSelectAppointment: (dateIso: string) => void;
};

export function AgendaSearchResults({
  query,
  onSelectAppointment,
}: AgendaSearchResultsProps) {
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
                          <p className="agenda-day__card-client" style={{ marginTop: 4, fontWeight: 400, fontSize: 15 }}>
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

export function parseAgendaDateKey(iso: string) {
  return dateFromIso(iso);
}