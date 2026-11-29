import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Camera, Navigation, Phone, Receipt } from "lucide-react";
import { PushPage } from "../PushPage/PushPage";
import { EmployeeFiche } from "../EmployeeFiche/EmployeeFiche";
import {
  DBlk,
  DRow,
  DarkAvatar,
  FicheShell,
  type FAct,
  type Tab,
} from "../ClientFiche/FicheShell";
import {
  CHANTIER_STATUS_COLOR,
  useChantiers,
  type Chantier,
} from "../../store/chantiers";
import {
  memberFullName,
  memberInitials,
  useTeam,
  type TeamMember,
} from "../../store/team";
import "../ClientFiche/ClientFiche.css";
import "./ChantierFiche.css";

function formatRange(start: string, end: string) {
  const fmt = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  return `${fmt(start)} → ${fmt(end)}`;
}

function openMaps(address: string) {
  const q = encodeURIComponent(address.trim());
  if (!q) return;
  window.open(`https://maps.apple.com/?q=${q}`, "_blank", "noopener,noreferrer");
}

function callPhone(phone: string) {
  const tel = phone.replace(/\s/g, "");
  if (!tel) return;
  window.location.href = `tel:${tel}`;
}

export type ChantierFicheProps = {
  chantier: Chantier;
  onOpenEmployee: (member: TeamMember) => void;
};

export function ChantierFiche({ chantier: c, onOpenEmployee }: ChantierFicheProps) {
  const { members } = useTeam();
  const [tab, setTab] = useState<Tab>("det");
  const color = CHANTIER_STATUS_COLOR[c.status];
  const addr = c.address.trim();
  const notes = c.notes.trim();
  const rawPhone = c.phone.replace(/\s/g, "");
  const team = c.employeeIds
    .map((id) => members.find((m) => m.id === id))
    .filter((m): m is TeamMember => !!m);

  const noop = () => {};

  const acts: FAct[] = [
    {
      I: Navigation,
      l: "Itinéraire",
      on: addr ? () => openMaps(addr) : undefined,
      dis: !addr,
    },
    {
      I: Phone,
      l: "Appeler",
      on: rawPhone ? () => callPhone(c.phone) : undefined,
      dis: !rawPhone,
    },
    { I: Receipt, l: "Devis", on: noop },
    { I: Camera, l: "Photos", on: noop },
  ];

  const status = (
    <>
      <span
        className="chantier-fiche__status-pill"
        style={{
          color,
          background: `color-mix(in srgb, ${color} 22%, transparent)`,
        }}
      >
        {c.status}
      </span>
      <p className="cf-status-muted">{c.client}</p>
      <div className="chantier-fiche__progress-hero">
        <div className="chantier-fiche__progress-track">
          <div
            className="chantier-fiche__progress-fill"
            style={{ width: `${Math.min(100, Math.max(0, c.progress))}%` }}
          />
        </div>
        <p className="chantier-fiche__progress-label">{c.progress} %</p>
      </div>
    </>
  );

  const darkBody =
    tab === "hist" ? (
      <p className="cf-empty-hist">Aucun historique pour l&apos;instant.</p>
    ) : (
      <>
        <DBlk>
          {addr ? (
            <DRow first l="Adresse" v={addr} on={() => openMaps(addr)} />
          ) : null}
          <DRow
            first={!addr}
            l="Dates"
            v={formatRange(c.startDate, c.endDate)}
            on={noop}
          />
        </DBlk>
        <DBlk>
          <TeamBlock team={team} onOpen={onOpenEmployee} />
        </DBlk>
        <DBlk>
          <div className="cf-notes">
            <div className="cf-notes-k">Notes</div>
            <p className={`cf-notes-v${notes ? "" : " is-empty"}`}>
              {notes || "Aucune note."}
            </p>
          </div>
        </DBlk>
      </>
    );

  return (
    <div className="client-fiche client-fiche--immersive">
      <FicheShell
        name={c.title}
        status={status}
        avatar={<DarkAvatar name={c.client} size={120} />}
        acts={acts}
        tab={tab}
        onTab={setTab}
      >
        {darkBody}
      </FicheShell>
    </div>
  );
}

function TeamBlock({
  team,
  onOpen,
}: {
  team: TeamMember[];
  onOpen: (m: TeamMember) => void;
}) {
  if (team.length === 0) {
    return (
      <div className="cf-notes">
        <div className="cf-notes-k">Équipe</div>
        <p className="cf-notes-v is-empty">Aucun salarié attribué.</p>
      </div>
    );
  }
  return (
    <div className="cf-notes">
      <div className="cf-notes-k">Équipe</div>
      <div className="chantier-fiche__team">
        {team.map((m) => (
          <button
            key={m.id}
            type="button"
            className="chantier-fiche__team-btn"
            onClick={() => onOpen(m)}
          >
            <span
              className="chantier-fiche__team-avatar"
              style={{ background: m.color }}
              aria-hidden
            >
              {memberInitials(m)}
            </span>
            {memberFullName(m)}
          </button>
        ))}
      </div>
    </div>
  );
}

const OpenChantierContext = createContext<(id: string) => void>(() => {});

export function useOpenChantierFiche() {
  return useContext(OpenChantierContext);
}

export function ChantierFicheProvider({ children }: { children: ReactNode }) {
  const { chantiers } = useChantiers();
  const { members } = useTeam();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [employee, setEmployee] = useState<TeamMember | null>(null);

  const chantier = useMemo(
    () =>
      selectedId ? chantiers.find((c) => c.id === selectedId) ?? null : null,
    [chantiers, selectedId],
  );

  const open = useCallback(
    (id: string) => {
      if (chantiers.some((c) => c.id === id)) setSelectedId(id);
    },
    [chantiers],
  );

  const closeFiche = useCallback(() => {
    setSelectedId(null);
  }, []);

  const employeeMember = employee
    ? members.find((m) => m.id === employee.id) ?? employee
    : null;

  return (
    <OpenChantierContext.Provider value={open}>
      {children}
      <PushPage
        open={!!chantier}
        onClose={closeFiche}
        title=""
        transparentHeader
      >
        {chantier ? (
          <ChantierFiche
            chantier={chantier}
            onOpenEmployee={(m) => setEmployee(m)}
          />
        ) : null}
      </PushPage>
      <PushPage
        open={!!employeeMember}
        onClose={() => setEmployee(null)}
        title=""
        transparentHeader
      >
        {employeeMember ? (
          <EmployeeFiche
            member={employeeMember}
            onClose={() => setEmployee(null)}
          />
        ) : null}
      </PushPage>
    </OpenChantierContext.Provider>
  );
}