import { useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronRight, Search, X } from "lucide-react";
import { CHANTIER_STATUS_COLOR, type Chantier } from "../../store/chantiers";
import { chantierAvancementPercent } from "../../store/checklist";
import {
  memberFullName,
  useTeam,
  type TeamMember,
} from "../../store/team";
import "../NewNote/NewNote.css";
import "../ContactsList/ContactsList.css";
import { fmtDate } from "../../lib/intlCache";

type ChantierHistoryProps = {
  chantiers: Chantier[];
  onClose: () => void;
  onSelect: (chantier: Chantier) => void;
};

type MonthGroup = { key: string; label: string; items: Chantier[] };

function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "");
}

function normalizeForSearch(s: string): string {
  return stripAccents(s).toLowerCase();
}

function monthKey(iso: string) {
  return iso.slice(0, 7);
}

function monthLabel(key: string) {
  const d = new Date(`${key}-01T12:00:00`);
  if (Number.isNaN(d.getTime())) return "Sans date";
  const label = fmtDate(d, "fr-FR", {
    month: "long",
    year: "numeric",
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function formatDates(start: string, end: string) {
  const fmt = (iso: string) =>
    fmtDate(new Date(`${iso}T12:00:00`), "fr-FR", {
      day: "numeric",
      month: "short",
    });
  return `${fmt(start)} → ${fmt(end)}`;
}

function chantierSearchText(
  c: Chantier,
  members: TeamMember[],
): string {
  const teamNames = c.employeeIds
    .map((id) => members.find((m) => m.id === id))
    .filter((m): m is TeamMember => !!m)
    .map((m) => memberFullName(m))
    .join(" ");
  return [
    c.title,
    c.client,
    c.address,
    c.adresse,
    c.phone,
    c.status,
    teamNames,
  ].join(" ");
}

function matchesChantier(
  c: Chantier,
  query: string,
  members: TeamMember[],
): boolean {
  const q = normalizeForSearch(query.trim());
  if (!q) return true;
  return normalizeForSearch(chantierSearchText(c, members)).includes(q);
}

const sectionLabel: CSSProperties = {
  margin: "0 32px 6px",
  fontSize: 13,
  color: "#6E6E73",
  textTransform: "uppercase",
  letterSpacing: 0.2,
};

const groupStyle: CSSProperties = {
  margin: "0 16px 20px",
  borderRadius: 12,
  background: "#FFFFFF",
  overflow: "hidden",
};

const roundBtn: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: 32,
  height: 32,
  padding: 0,
  border: "none",
  borderRadius: "50%",
  background: "#FFFFFF",
  color: "#007AFF",
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
};

const clearBtnStyle: CSSProperties = {
  display: "flex",
  flex: "none",
  alignItems: "center",
  justifyContent: "center",
  width: 22,
  height: 22,
  margin: 0,
  padding: 0,
  border: "none",
  borderRadius: "50%",
  background: "rgba(120, 120, 128, 0.35)",
  color: "rgba(60, 60, 67, 0.75)",
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
};

export function ChantierHistory({
  chantiers,
  onClose,
  onSelect,
}: ChantierHistoryProps) {
  const { members } = useTeam();
  const rootRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");

  const closeAnimated = () => {
    const btn = rootRef.current
      ?.closest(".modal-sheet")
      ?.querySelector<HTMLButtonElement>(".modal-sheet-close");
    if (btn) btn.click();
    else onClose();
  };

  const filtered = useMemo(
    () => chantiers.filter((c) => matchesChantier(c, query, members)),
    [chantiers, query, members],
  );

  const groups = useMemo<MonthGroup[]>(() => {
    const sorted = [...filtered].sort((a, b) =>
      b.startDate.localeCompare(a.startDate),
    );
    const out: MonthGroup[] = [];
    for (const c of sorted) {
      const key = monthKey(c.startDate);
      const last = out[out.length - 1];
      if (last && last.key === key) last.items.push(c);
      else out.push({ key, label: monthLabel(key), items: [c] });
    }
    return out;
  }, [filtered]);

  const trimmedQuery = query.trim();
  const emptyList = chantiers.length === 0;
  const noSearchResults =
    !emptyList && trimmedQuery.length > 0 && groups.length === 0;

  return (
    <div ref={rootRef} className="new-note chantier-history">
      <style>{`.modal-sheet:has(.chantier-history) .modal-sheet-close{display:none!important}`}</style>
      <div
        className="chantier-history__bar"
        style={{
          position: "absolute",
          top: -44,
          right: 20,
          left: 20,
          zIndex: 2,
          display: "flex",
          alignItems: "center",
          height: 44,
          pointerEvents: "none",
        }}
      >
        <h1
          className="new-note__title"
          style={{ position: "static", flex: 1, height: 44, padding: 0 }}
        >
          Historique
        </h1>
        <button
          type="button"
          aria-label="Fermer"
          onClick={closeAnimated}
          style={{ ...roundBtn, pointerEvents: "auto", flex: "none" }}
        >
          <X size={17} strokeWidth={2.5} aria-hidden />
        </button>
      </div>

      <div className="new-note__scroll" style={{ paddingTop: 12 }}>
        <div
          className="contacts-list__search-wrap"
          style={{
            background: "transparent",
            padding: "0 16px 12px",
          }}
        >
          <div className="contacts-list__search-row">
            <label className="contacts-list__search">
              <Search
                className="contacts-list__search-icon"
                size={17}
                strokeWidth={2.2}
                aria-hidden
              />
              <input
                type="search"
                className="contacts-list__search-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Rechercher un chantier"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
              />
              {query.length > 0 ? (
                <button
                  type="button"
                  style={clearBtnStyle}
                  aria-label="Effacer"
                  onClick={() => setQuery("")}
                >
                  <X size={12} strokeWidth={2.5} aria-hidden />
                </button>
              ) : null}
            </label>
          </div>
        </div>

        {emptyList ? (
          <p
            style={{
              margin: "24px 16px",
              fontSize: 17,
              color: "#8E8E93",
              textAlign: "center",
            }}
          >
            Aucun chantier
          </p>
        ) : noSearchResults ? (
          <p
            style={{
              margin: "24px 16px",
              fontSize: 17,
              color: "#8E8E93",
              textAlign: "center",
            }}
          >
            Aucun chantier trouvé
          </p>
        ) : (
          groups.map((g) => (
            <section key={g.key}>
              <p style={sectionLabel}>{g.label}</p>
              <div style={groupStyle}>
                {g.items.map((c, i) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelect(c)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      width: "100%",
                      minHeight: 64,
                      margin: 0,
                      padding: "10px 12px 10px 16px",
                      border: "none",
                      borderTop:
                        i === 0
                          ? "none"
                          : "0.5px solid rgba(60, 60, 67, 0.16)",
                      background: "transparent",
                      textAlign: "left",
                      fontFamily: "inherit",
                      boxSizing: "border-box",
                      cursor: "pointer",
                      WebkitTapHighlightColor: "transparent",
                    }}
                  >
                    <span
                      aria-hidden
                      style={{
                        flex: "none",
                        width: 10,
                        height: 10,
                        borderRadius: "50%",
                        background:
                          CHANTIER_STATUS_COLOR[
                            c.status as keyof typeof CHANTIER_STATUS_COLOR
                          ] ?? "#8E8E93",
                      }}
                    />
                    <span
                      style={{
                        flex: 1,
                        minWidth: 0,
                        display: "flex",
                        flexDirection: "column",
                        gap: 2,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 17,
                          lineHeight: 1.25,
                          color: "#000",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {c.title}
                      </span>
                      <span
                        style={{
                          fontSize: 15,
                          lineHeight: 1.3,
                          color: "#6E6E73",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {c.client} · {formatDates(c.startDate, c.endDate)}
                      </span>
                    </span>
                    <span
                      style={{
                        flex: "none",
                        fontSize: 17,
                        color: "#8E8E93",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {chantierAvancementPercent(c)} %
                    </span>
                    <ChevronRight
                      size={18}
                      strokeWidth={2}
                      color="#C7C7CC"
                      aria-hidden
                    />
                  </button>
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}

export default ChantierHistory;