import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Navigation, Pencil, Phone, Receipt } from "lucide-react";
import { motion } from "motion/react";
import { PushPage } from "../StablePushPage";
import { ModalSheet } from "../ModalSheet/ModalSheet";
import { NewAppointment } from "../NewAppointment/NewAppointment";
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
  reloadAgendaAppointments,
  useAgenda,
  type AgendaAppointment,
  type AppointmentType,
} from "../../store/agenda";
import { formatPhonePairs } from "../ClientFiche/phone";
import { appointmentCardTypeLabel } from "../../store/appointments";
import {
  memberFullName,
  memberInitials,
  useTeam,
  type TeamMember,
} from "../../store/team";
import "../ClientFiche/ClientFiche.css";
import "./AppointmentFiche.css";
import { fmtDate } from "../../lib/intlCache";

const TYPE_COLOR: Record<AppointmentType, string> = {
  devis: "#007AFF",
  chantier: "#FF9500",
  depannage: "#FF3B30",
};

function formatAppointmentDate(iso: string) {
  const d = new Date(`${iso}T12:00:00`);
  return fmtDate(d, "fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

export function openMaps(address: string) {
  const q = encodeURIComponent(address.trim());
  if (!q) return;
  window.open(`https://maps.apple.com/?q=${q}`, "_blank", "noopener,noreferrer");
}

type DeleteSheetProps = {
  open: boolean;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
};

function DeleteActionSheet({
  open,
  busy = false,
  error = null,
  onCancel,
  onConfirm,
}: DeleteSheetProps) {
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
        aria-labelledby="appt-delete-title"
        onClick={(e) => e.stopPropagation()}
      >
        <p id="appt-delete-title" className="appt-fiche-sheet__msg">
          Ce rendez-vous sera définitivement supprimé de l&apos;agenda.
        </p>
        {error ? (
          <p className="appt-fiche-sheet__msg appt-fiche-sheet__msg--error" role="alert">
            {error}
          </p>
        ) : null}
        <button
          type="button"
          className="appt-fiche-sheet__btn appt-fiche-sheet__btn--danger"
          onClick={onConfirm}
          disabled={busy}
          aria-busy={busy}
        >
          {busy ? "Suppression…" : error ? "Réessayer" : "Supprimer le rendez-vous"}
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

export type AppointmentFicheProps = {
  appointment: AgendaAppointment;
  onRequestEdit: () => void;
  onRequestDelete: () => void;
  onOpenEmployee: (member: TeamMember) => void;
};

export function AppointmentFiche({
  appointment: a,
  onRequestEdit,
  onRequestDelete,
  onOpenEmployee,
}: AppointmentFicheProps) {
  const { members } = useTeam();
  const [tab, setTab] = useState<Tab>("det");
  const color = TYPE_COLOR[a.type];
  const addr = a.address.trim();
  const phoneRaw = (a.clientPhone ?? "").trim();
  const phoneDisplay = formatPhonePairs(phoneRaw) || phoneRaw;
  const emailRaw = (a.clientEmail ?? "").trim();
  const subject = a.subject.trim();
  const notes = a.notes.trim();
  const assignee = a.employeeId
    ? members.find((m) => m.id === a.employeeId)
    : undefined;

  const noop = () => {};

  const dial = phoneRaw
    ? () => {
        window.location.href = `tel:${phoneRaw.replace(/\s/g, "")}`;
      }
    : undefined;

  const acts: FAct[] = [
    { I: Phone, l: "Appeler", on: dial, dis: !phoneRaw },
    {
      I: Navigation,
      l: "Itinéraire",
      on: addr ? () => openMaps(addr) : undefined,
      dis: !addr,
    },
    { I: Receipt, l: "Devis", on: noop },
    { I: Pencil, l: "Modifier", on: onRequestEdit },
  ];

  const status = (
    <div className="appt-fiche__status-line">
      <span
        className="appt-fiche__type-pill"
        style={{
          color,
          background: `color-mix(in srgb, ${color} 18%, transparent)`,
        }}
      >
        {appointmentCardTypeLabel(a.type, a.bookingSource)}
      </span>
      <span className="cf-status-muted">
        {formatAppointmentDate(a.date)} · {a.start} – {a.end}
      </span>
    </div>
  );

  const darkBody =
    tab === "hist" ? (
      <p className="cf-empty-hist">Aucun historique pour l&apos;instant.</p>
    ) : (
      <>
        <DBlk>
          {(() => {
            let first = true;
            const takeFirst = () => {
              const f = first;
              first = false;
              return f;
            };
            return (
              <>
          {addr ? (
            <DRow
              first={takeFirst()}
              l="Adresse"
              v={addr}
              on={() => openMaps(addr)}
            />
          ) : (
            <EmptyFieldRow first={takeFirst()} label="Adresse" />
          )}
          {phoneRaw ? (
            <DRow
              first={takeFirst()}
              l="Téléphone"
              v={phoneDisplay}
              on={() => {
                window.location.href = `tel:${phoneRaw.replace(/\s/g, "")}`;
              }}
            />
          ) : null}
          {emailRaw ? (
            <DRow
              first={takeFirst()}
              l="Email"
              v={emailRaw}
              on={() => {
                window.location.href = `mailto:${emailRaw}`;
              }}
            />
          ) : null}
          {subject ? (
            <DRow
              first={takeFirst()}
              l="Objet"
              v={subject}
              on={noop}
            />
          ) : null}
          {assignee ? (
            <DRow
              first={takeFirst()}
              l="Salarié attribué"
              v={
                <span className="appt-fiche__employee-row">
                  <span
                    className="appt-fiche__employee-avatar"
                    style={{ background: assignee.color }}
                    aria-hidden
                  >
                    {memberInitials(assignee)}
                  </span>
                  <span className="appt-fiche__employee-name">
                    {memberFullName(assignee)}
                  </span>
                </span>
              }
              on={() => onOpenEmployee(assignee)}
            />
          ) : (
            <EmptyFieldRow
              first={takeFirst()}
              label="Salarié attribué"
              value="Aucun"
            />
          )}
              </>
            );
          })()}
        </DBlk>
        <DBlk>
          <div className="cf-notes">
            <div className="cf-notes-k">Notes</div>
            <p className={`cf-notes-v${notes ? "" : " is-empty"}`}>
              {notes || "Aucune note."}
            </p>
          </div>
        </DBlk>
        <button
          type="button"
          className="appt-fiche__delete"
          onClick={onRequestDelete}
        >
          Supprimer le rendez-vous
        </button>
      </>
    );

  return (
    <div className="client-fiche client-fiche--immersive appt-fiche">
      <FicheShell
        name={a.client}
        status={status}
        avatar={<DarkAvatar name={a.client} size={120} />}
        acts={acts}
        tab={tab}
        onTab={setTab}
      >
        {darkBody}
      </FicheShell>
    </div>
  );
}

function EmptyFieldRow({
  label,
  value = "—",
  first,
}: {
  label: string;
  value?: string;
  first?: boolean;
}) {
  return (
    <motion.button
      type="button"
      className={`cf-drow${first ? " cf-drow--first" : ""}`}
      disabled
    >
      <span className="cf-drow-text">
        <span className="cf-drow-label">{label}</span>
        <span className="cf-drow-value cf-status-muted">{value}</span>
      </span>
      <ChevronRight
        size={18}
        strokeWidth={2}
        className="cf-drow-chevron"
        style={{ opacity: 0.35 }}
        aria-hidden
      />
    </motion.button>
  );
}

const OpenAppointmentContext = createContext<(id: string) => void>(() => {});

/** Actions RDV sans ouvrir la fiche (menu contextuel appui long de l'agenda). */
export type AppointmentActions = {
  edit: (id: string) => void;
  requestDelete: (id: string) => void;
};

const AppointmentActionsContext = createContext<AppointmentActions>({
  edit: () => {},
  requestDelete: () => {},
});

export function useAppointmentActions() {
  return useContext(AppointmentActionsContext);
}

let pendingDeepLinkId: string | null = null;
let pendingDeepLinkReloaded = false;

/** File d'attente ouverture fiche RDV (notification / ?rdv=). */
export function queueAppointmentDeepLink(id: string) {
  const trimmed = id.trim();
  if (!trimmed) return;
  pendingDeepLinkId = trimmed;
  pendingDeepLinkReloaded = false;
}

export function parseRdvIdFromUrl(url?: string): string | null {
  try {
    const base = typeof window !== "undefined" ? window.location.origin : "http://localhost";
    const u = url ? new URL(url, base) : new URL(window.location.href);
    return u.searchParams.get("rdv")?.trim() || null;
  } catch {
    return null;
  }
}

export function stripRdvSearchParam() {
  if (typeof window === "undefined") return;
  const u = new URL(window.location.href);
  if (!u.searchParams.has("rdv")) return;
  u.searchParams.delete("rdv");
  const qs = u.searchParams.toString();
  const next = `${u.pathname}${qs ? `?${qs}` : ""}${u.hash}`;
  window.history.replaceState(null, "", next);
}

export function useOpenAppointmentFiche() {
  return useContext(OpenAppointmentContext);
}

export function AppointmentFicheProvider({ children }: { children: ReactNode }) {
  const { appointments, removeAppointment } = useAgenda();
  const { members } = useTeam();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteSheet, setDeleteSheet] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [quickEditId, setQuickEditId] = useState<string | null>(null);
  const [quickDeleteId, setQuickDeleteId] = useState<string | null>(null);
  const lastAppointmentRef = useRef<AgendaAppointment | null>(null);
  const [employee, setEmployee] = useState<TeamMember | null>(null);

  const appointment = useMemo(
    () =>
      selectedId
        ? appointments.find((a) => a.id === selectedId) ?? null
        : null,
    [appointments, selectedId],
  );
  if (appointment) lastAppointmentRef.current = appointment;
  // Pendant la suppression (retrait optimiste), la fiche reste affichée jusqu'à la réponse serveur.
  const shownAppointment =
    appointment ?? (deleting && selectedId ? lastAppointmentRef.current : null);

  const open = useCallback(
    (id: string) => {
      if (appointments.some((a) => a.id === id)) {
        setSelectedId(id);
        setEditOpen(false);
        setDeleteSheet(false);
      }
    },
    [appointments],
  );

  useEffect(() => {
    const id = pendingDeepLinkId;
    if (!id) return;

    if (appointments.some((a) => a.id === id)) {
      setSelectedId(id);
      setEditOpen(false);
      setDeleteSheet(false);
      pendingDeepLinkId = null;
      pendingDeepLinkReloaded = false;
      return;
    }

    if (!pendingDeepLinkReloaded) {
      pendingDeepLinkReloaded = true;
      void reloadAgendaAppointments();
      return;
    }

    pendingDeepLinkId = null;
    pendingDeepLinkReloaded = false;
  }, [appointments]);

  const closeFiche = useCallback(() => {
    setSelectedId(null);
    setEditOpen(false);
    setDeleteSheet(false);
  }, []);

  const confirmDelete = useCallback(async () => {
    const targetId = quickDeleteId ?? selectedId;
    if (!targetId || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    const res = await removeAppointment(targetId);
    setDeleting(false);
    if (!res.ok) {
      setDeleteError(
        ("error" in res && res.error) || "Suppression impossible, réessaie.",
      );
      return;
    }
    if (quickDeleteId) {
      setQuickDeleteId(null);
      if (selectedId !== targetId) return;
    }
    setDeleteSheet(false);
    setSelectedId(null);
    setEditOpen(false);
  }, [deleting, quickDeleteId, removeAppointment, selectedId]);

  const cancelDelete = useCallback(() => {
    if (deleting) return;
    setDeleteSheet(false);
    setQuickDeleteId(null);
    setDeleteError(null);
  }, [deleting]);

  const quickEditAppointment = useMemo(
    () =>
      quickEditId
        ? appointments.find((a) => a.id === quickEditId) ?? null
        : null,
    [appointments, quickEditId],
  );
  const editTarget =
    editOpen && appointment ? appointment : quickEditAppointment;
  const closeEdit = useCallback(() => {
    setEditOpen(false);
    setQuickEditId(null);
  }, []);

  const actions = useMemo(
    (): AppointmentActions => ({
      edit: (id: string) => {
        if (appointments.some((a) => a.id === id)) setQuickEditId(id);
      },
      requestDelete: (id: string) => {
        if (!appointments.some((a) => a.id === id)) return;
        setDeleteError(null);
        setQuickDeleteId(id);
      },
    }),
    [appointments],
  );

  const employeeMember = employee
    ? members.find((m) => m.id === employee.id) ?? employee
    : null;

  return (
    <OpenAppointmentContext.Provider value={open}>
    <AppointmentActionsContext.Provider value={actions}>
      {children}
      <PushPage
        open={!!shownAppointment}
        onClose={closeFiche}
        title=""
        transparentHeader
      >
        {shownAppointment ? (
          <AppointmentFiche
            appointment={shownAppointment}
            onRequestEdit={() => setEditOpen(true)}
            onRequestDelete={() => setDeleteSheet(true)}
            onOpenEmployee={(m) => setEmployee(m)}
          />
        ) : null}
      </PushPage>
      <ModalSheet
        open={!!editTarget}
        onClose={closeEdit}
        title=""
        headerBackground="#F2F2F7"
      >
        {editTarget ? (
          <NewAppointment
            key={editTarget.id}
            appointmentId={editTarget.id}
            onClose={closeEdit}
          />
        ) : null}
      </ModalSheet>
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
      <DeleteActionSheet
        open={deleteSheet || quickDeleteId != null}
        busy={deleting}
        error={deleteError}
        onCancel={cancelDelete}
        onConfirm={() => void confirmDelete()}
      />
    </AppointmentActionsContext.Provider>
    </OpenAppointmentContext.Provider>
  );
}