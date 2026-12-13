import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronRight, Plus } from "lucide-react";
import { useAgenda, type AppointmentType } from "../../store/agenda";
import {
  findOverlappingAppointments,
  hmToMinutes,
  validateAppointmentRange,
} from "../../store/appointments";
import {
  formatClientSnapshotAddress,
  getClientSnapshotByContactId,
  resolveContactIdByName,
  saveNewClientContact,
  type DevisClientSnapshot,
} from "../../store/devis";
import {
  ClientsPickerPushBody,
  NouveauDocPickerStyles,
} from "../Facturation/NouveauDoc";
import { NewClient, type NewClientDraft } from "../NewClient/NewClient";
import { EnvoiSuccessView } from "../EnvoiSheet";
import { requestAgendaFocus } from "../../lib/agendaFocus";
import { formatPhonePairs } from "../ClientFiche/phone";
import ChevronLeftIcon from "../PushPage/chevron.left.svg?react";
import { fmtDate } from "../../lib/intlCache";
import {
  motionPushPanelPhase,
  motionTransitionStandard,
  MOTION_SPRING_SOFT,
} from "../../lib/motion";
import { memberFullName, memberInitials, useTeam } from "../../store/team";
import {
  formatCalendarPill,
  InlineCalendar,
} from "../NewChantier/InlineCalendar";
import "../NewChantier/InlineCalendar.css";
import {
  formatAppointmentTimeLabel,
  InlineTimeWheel,
} from "./InlineTimeWheel";
import {
  defaultAppointmentSlot,
  endAfterStart,
  slotOnDayAtOpening,
} from "./defaultSlot";
import "./InlineTimeWheel.css";
import "./NewAppointment.css";

function clientInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]!.charAt(0)}${parts[parts.length - 1]!.charAt(0)}`.toUpperCase();
  }
  return name.trim().slice(0, 2).toUpperCase();
}

/** « lun. 14 déc. · 07:00–08:00 » pour la validation « RDV pris ». */
function rdvWhenLabel(dateIso: string, start: string, end: string): string {
  const d = new Date(`${dateIso}T12:00:00`);
  const day = Number.isNaN(d.getTime())
    ? dateIso
    : fmtDate(d, "fr-FR", { weekday: "short", day: "numeric", month: "short" });
  return `${day} · ${formatAppointmentTimeLabel(start)}–${formatAppointmentTimeLabel(end)}`;
}

/** Durée d'affichage de la validation avant la fermeture animée de la feuille. */
const RDV_SAVED_VISIBLE_MS = 1200;

type PushScreen = "clients" | "newClient" | null;

type OpenPicker = "date" | "start" | "end" | null;

const TYPE_OPTIONS: { id: AppointmentType; label: string }[] = [
  { id: "devis", label: "Devis" },
  { id: "chantier", label: "Chantier" },
  { id: "depannage", label: "Dépannage" },
];

export type NewAppointmentProps = {
  onClose: () => void;
  appointmentId?: string;
  /** AD-99 · ouverture depuis un jour ou un créneau précis : on garde ce jour / cette heure. */
  initialDate?: string;
  initialStart?: string;
  initialEnd?: string;
};

export function NewAppointment({
  onClose,
  appointmentId,
  initialDate,
  initialStart,
  initialEnd,
}: NewAppointmentProps) {
  const {
    appointments,
    addAppointment,
    updateAppointment,
    persistError,
    clearPersistError,
  } = useAgenda();
  const existing = appointmentId
    ? appointments.find((a) => a.id === appointmentId)
    : undefined;
  const isEdit = !!existing;
  const { members } = useTeam();
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion() ?? false;

  /* AD-99 · créneau de départ calculé une seule fois à l'ouverture. */
  const [slot0] = useState(() => {
    const def = defaultAppointmentSlot();
    const base =
      initialDate && initialDate !== def.date ? slotOnDayAtOpening(initialDate) : def;
    const start = initialStart ?? base.start;
    return {
      date: initialDate ?? base.date,
      start,
      end: initialEnd ?? (initialStart ? endAfterStart(start) : base.end),
    };
  });
  const [client, setClient] = useState(existing?.client ?? "");
  /* AD-96 · même bloc Client que Nouveau devis : fiche du contact choisi ou créé. */
  const [contactId, setContactId] = useState<string | null>(() =>
    existing?.client ? (resolveContactIdByName(existing.client) ?? null) : null,
  );
  const [clientSnapshot, setClientSnapshot] = useState<DevisClientSnapshot | null>(
    () => (contactId ? (getClientSnapshotByContactId(contactId) ?? null) : null),
  );
  const [address, setAddress] = useState(existing?.address ?? "");
  const [phone, setPhone] = useState(existing?.clientPhone ?? "");
  const [email, setEmail] = useState(existing?.clientEmail ?? "");
  /** Adresse remplie depuis la fiche client : on ne réécrit jamais une adresse tapée par l'artisan. */
  const autoAddress = useRef("");
  const addressRef = useRef(address);
  addressRef.current = address;
  const [push, setPush] = useState<PushScreen>(null);
  const [subject, setSubject] = useState(existing?.subject ?? "");
  const [date, setDateRaw] = useState(existing?.date ?? slot0.date);
  const [start, setStartRaw] = useState(existing?.start ?? slot0.start);
  const [end, setEndRaw] = useState(existing?.end ?? slot0.end);
  /** AD-99 · l'erreur d'horaire n'apparaît qu'après un geste sur la date ou les heures (ou à l'enregistrement). */
  const [timesTouched, setTimesTouched] = useState(false);
  const setDate = useCallback((v: string) => {
    setTimesTouched(true);
    setDateRaw(v);
  }, []);
  const setStart = useCallback((v: string) => {
    setTimesTouched(true);
    setStartRaw(v);
  }, []);
  const setEnd = useCallback((v: string | ((prev: string) => string)) => {
    setTimesTouched(true);
    setEndRaw(v);
  }, []);
  const [openPicker, setOpenPicker] = useState<OpenPicker>(null);
  const [type, setType] = useState<AppointmentType>(existing?.type ?? "devis");
  const [employeeId, setEmployeeId] = useState<string | null>(
    existing?.employeeId ?? null,
  );
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const saveLockRef = useRef(false);
  const [savedHud, setSavedHud] = useState<{ title: string; subtitle: ReactNode } | null>(
    null,
  );

  /* AD-99 · une seule source : la validation lit toujours les valeurs affichées (date, début, fin). */
  const rangeError = validateAppointmentRange(start, end);
  const showRangeError = rangeError !== null && timesTouched;
  /* Conflit = un AUTRE RDV de la même personne (sans assigné = l'artisan). Pendant l'enregistrement et
     après, le RDV qu'on vient d'ajouter (provisoire puis définitif) est déjà dans la liste : on ne
     le compare plus à lui-même. */
  const overlaps = useMemo(
    () =>
      rangeError || saving || savedHud
        ? []
        : findOverlappingAppointments(
            appointments,
            { date, start, end, employeeId },
            appointmentId ?? null,
          ),
    [appointments, appointmentId, date, employeeId, end, rangeError, saving, savedHud, start],
  );
  const overlapWarning = overlaps.length
    ? `Attention : un autre RDV est déjà prévu sur ce créneau (${overlaps
        .map((o) => `${formatAppointmentTimeLabel(o.start)}–${formatAppointmentTimeLabel(o.end)}`)
        .join(", ")}).`
    : null;

  const canSave =
    client.trim().length > 0 &&
    date.trim().length > 0 &&
    !rangeError &&
    !saving &&
    !savedHud;

  useEffect(() => {
    clearPersistError();
  }, [clearPersistError]);

  const applyClientSnapshot = useCallback((snap: DevisClientSnapshot) => {
    setContactId(snap.contactId);
    setClientSnapshot(snap);
    setClient(snap.name);
    setPhone(snap.phone?.trim() ?? "");
    setEmail(snap.email?.trim() ?? "");
    const formatted = formatClientSnapshotAddress(snap);
    const cur = addressRef.current;
    if (!cur.trim() || cur === autoAddress.current) {
      autoAddress.current = formatted;
      setAddress(formatted);
    }
  }, []);

  const blurActive = () => {
    const el = document.activeElement;
    if (el instanceof HTMLElement) el.blur();
  };

  const openClients = useCallback(() => {
    blurActive();
    setOpenPicker(null);
    setPush("clients");
  }, []);

  const openNewClient = useCallback(() => {
    blurActive();
    setOpenPicker(null);
    setPush("newClient");
  }, []);

  const popPush = useCallback(() => {
    blurActive();
    requestAnimationFrame(() => setPush(null));
  }, []);

  const selectClientFromPicker = useCallback(
    (id: string) => {
      const snap = getClientSnapshotByContactId(id);
      if (snap) applyClientSnapshot(snap);
      requestAnimationFrame(() => setPush(null));
    },
    [applyClientSnapshot],
  );

  /** Même enregistrement que Contacts / Nouveau devis : le client rejoint la liste des contacts. */
  const handleNewClientSave = useCallback(
    (draft: NewClientDraft) => {
      applyClientSnapshot(saveNewClientContact(draft));
    },
    [applyClientSnapshot],
  );

  const closeNewClientPush = useCallback(() => {
    requestAnimationFrame(() => setPush(null));
  }, []);

  const selectedDisplay = useMemo(() => {
    if (!client.trim()) return null;
    const phoneRaw = (clientSnapshot?.phone ?? phone).trim();
    return {
      name: client.trim(),
      initials: clientInitials(client),
      phone: phoneRaw ? formatPhonePairs(phoneRaw) || phoneRaw : "",
      email: (clientSnapshot?.email ?? email).trim(),
    };
  }, [client, clientSnapshot, email, phone]);

  const togglePicker = useCallback((target: Exclude<OpenPicker, null>) => {
    setOpenPicker((cur) => (cur === target ? null : target));
  }, []);

  const growNotes = () => {
    const el = notesRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  };

  /** Fermeture avec l'animation de la feuille (même chemin que la croix), jamais d'un coup. */
  const closeAnimated = useCallback(() => {
    const closeBtn = rootRef.current
      ?.closest(".modal-sheet")
      ?.querySelector<HTMLButtonElement>(".modal-sheet-close");
    if (closeBtn) {
      closeBtn.click();
      return;
    }
    onClose();
  }, [onClose]);

  /* AD-99 · la validation reste affichée ~1,2 s, puis la feuille se ferme avec son animation normale
     (la pastille verte descend avec elle, plus de fondu qui dévoile le formulaire). */
  const closeAnimatedRef = useRef(closeAnimated);
  closeAnimatedRef.current = closeAnimated;
  useEffect(() => {
    if (!savedHud) return;
    const t = window.setTimeout(() => closeAnimatedRef.current(), RDV_SAVED_VISIBLE_MS);
    return () => window.clearTimeout(t);
  }, [savedHud]);

  const handleSave = async () => {
    if (rangeError) {
      setTimesTouched(true);
      return;
    }
    if (!canSave || saveLockRef.current) return;
    saveLockRef.current = true;
    setSaving(true);
    blurActive();
    setOpenPicker(null);
    const draft = {
      client: client.trim(),
      clientPhone: phone.trim() || null,
      clientEmail: email.trim() || null,
      address: address.trim(),
      subject: subject.trim(),
      date,
      start,
      end,
      type,
      employeeId,
      notes: notes.trim(),
    };
    const result =
      isEdit && appointmentId
        ? await updateAppointment(appointmentId, draft)
        : await addAppointment(draft);
    if (!result.ok) {
      saveLockRef.current = false;
      setSaving(false);
      return;
    }
    setSaving(false);
    /* L'Agenda se place sur le jour du RDV derrière la feuille : à la fermeture il est déjà visible. */
    requestAgendaFocus(date);
    const clientName = client.trim();
    setSavedHud({
      title: isEdit ? "RDV modifié" : "RDV pris",
      subtitle: (
        <>
          {rdvWhenLabel(date, start, end)}
          {clientName ? (
            <>
              <br />
              {clientName}
            </>
          ) : null}
        </>
      ),
    });
  };

  const pushTransition = motionTransitionStandard(reduceMotion);

  return (
    <div
      ref={rootRef}
      className={`new-appointment${push ? " new-appointment--push" : ""}${
        push === "clients" ? " new-appointment--push-clients" : ""
      }`}
    >
      <NouveauDocPickerStyles />
      {savedHud ? (
        <div className="new-appointment__hud" role="status" aria-live="polite">
          <EnvoiSuccessView
            key="rdv-saved"
            kind="devis"
            title={savedHud.title}
            subtitle={savedHud.subtitle}
          />
        </div>
      ) : null}
      {push ? (
        <header
          className={`nouveau-doc__nav nouveau-doc__nav--push${
            push === "clients" ? " nouveau-doc__nav--push-clients" : ""
          }`}
          aria-label={push === "clients" ? "Clients" : "Nouveau client"}
        >
          <div className="nouveau-doc__nav-slot--leading">
            <button
              type="button"
              className="nouveau-doc__nav-back"
              aria-label="Retour"
              onClick={popPush}
            >
              <ChevronLeftIcon className="nouveau-doc__nav-back__icon" aria-hidden />
            </button>
          </div>
          <h1 className="nouveau-doc__nav-title">{push === "clients" ? "Clients" : ""}</h1>
          {push === "clients" ? (
            <div
              style={{
                flex: "none",
                display: "flex",
                justifyContent: "flex-end",
                minWidth: 76,
                pointerEvents: "auto",
              }}
            >
              <button
                type="button"
                className="nouveau-doc__clients-add"
                aria-label="Nouveau client"
                onClick={openNewClient}
              >
                <Plus size={22} strokeWidth={2.4} aria-hidden />
              </button>
            </div>
          ) : (
            <div style={{ flex: "none", minWidth: 52 }} aria-hidden />
          )}
        </header>
      ) : (
        <h1 className="new-appointment__title">
          {isEdit ? "Modifier le rendez-vous" : "Nouveau rendez-vous"}
        </h1>
      )}

      <div className="new-appointment__scroll" aria-hidden={push ? true : undefined}>
        <p className="nouveau-doc__section-label">Client</p>
        {selectedDisplay ? (
          <motion.div
            key={contactId ?? selectedDisplay.name}
            className="nouveau-doc__client-selected"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={MOTION_SPRING_SOFT}
          >
            <div className="nouveau-doc__card">
              <button
                type="button"
                className="nouveau-doc__client-card"
                onClick={openClients}
              >
                <span className="nouveau-doc__client-avatar" aria-hidden>
                  {selectedDisplay.initials}
                </span>
                <span className="nouveau-doc__client-body">
                  <span className="nouveau-doc__client-name">{selectedDisplay.name}</span>
                  {selectedDisplay.phone ? (
                    <span className="nouveau-doc__client-meta">{selectedDisplay.phone}</span>
                  ) : null}
                  {selectedDisplay.email ? (
                    <span className="nouveau-doc__client-meta">{selectedDisplay.email}</span>
                  ) : null}
                </span>
                <ChevronRight size={20} strokeWidth={2.2} className="nouveau-doc__row-chevron" />
              </button>
              <div className="nouveau-doc__sep" />
              <button
                type="button"
                className="nouveau-doc__client-change"
                onClick={openClients}
              >
                Changer de client
              </button>
            </div>
          </motion.div>
        ) : (
          <div className="nouveau-doc__card">
            <button
              type="button"
              className="nouveau-doc__row"
              data-tour="mission-rdv-client"
              onClick={openClients}
            >
              <span className="nouveau-doc__row-label">Choisir un client</span>
              <ChevronRight size={20} strokeWidth={2.2} className="nouveau-doc__row-chevron" />
            </button>
            <div className="nouveau-doc__sep" />
            <button
              type="button"
              className="nouveau-doc__link nouveau-doc__link--client"
              onClick={openNewClient}
            >
              Nouveau client
            </button>
          </div>
        )}

        <p className="nouveau-doc__section-label">Rendez-vous</p>
        <div className="new-appointment__card">
          <input
            type="text"
            className="new-appointment__field new-appointment__field--strong"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Objet"
            autoComplete="off"
            enterKeyHint="next"
          />
          <div className="new-appointment__sep" />
          <input
            type="text"
            className="new-appointment__field"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Adresse du rendez-vous"
            autoComplete="off"
            enterKeyHint="done"
          />
        </div>

        <div className="new-appointment__card new-appointment__card--pickers">
          <button
            type="button"
            className="new-appointment__pill-row"
            onClick={() => togglePicker("date")}
            aria-expanded={openPicker === "date"}
          >
            <span className="new-appointment__pill-label">Date</span>
            <span
              className={`new-appointment__pill-value${
                openPicker === "date"
                  ? " new-appointment__pill-value--active"
                  : ""
              }`}
            >
              {formatCalendarPill(date)}
            </span>
          </button>
          <div
            className={`new-appointment__picker-slot${
              openPicker === "date" ? " new-appointment__picker-slot--open" : ""
            }`}
          >
            <div className="new-appointment__picker-slot-inner">
              {openPicker === "date" ? (
                <InlineCalendar
                  value={date}
                  onSelect={(iso) => {
                    setDate(iso);
                    setOpenPicker(null);
                  }}
                />
              ) : null}
            </div>
          </div>
          <button
            type="button"
            className="new-appointment__pill-row"
            onClick={() => togglePicker("start")}
            aria-expanded={openPicker === "start"}
          >
            <span className="new-appointment__pill-label">Début</span>
            <span
              className={`new-appointment__pill-value${
                openPicker === "start"
                  ? " new-appointment__pill-value--active"
                  : ""
              }`}
            >
              {formatAppointmentTimeLabel(start)}
            </span>
          </button>
          <div
            className={`new-appointment__picker-slot${
              openPicker === "start" ? " new-appointment__picker-slot--open" : ""
            }`}
          >
            <div className="new-appointment__picker-slot-inner">
              {openPicker === "start" ? (
                <InlineTimeWheel
                  value={start}
                  onChange={(t) => {
                    setStart(t);
                    setEnd((prev) =>
                      hmToMinutes(prev) <= hmToMinutes(t) ? endAfterStart(t) : prev,
                    );
                  }}
                />
              ) : null}
            </div>
          </div>
          <button
            type="button"
            className="new-appointment__pill-row new-appointment__pill-row--last"
            onClick={() => togglePicker("end")}
            aria-expanded={openPicker === "end"}
          >
            <span className="new-appointment__pill-label">Fin</span>
            <span
              className={`new-appointment__pill-value${
                openPicker === "end"
                  ? " new-appointment__pill-value--active"
                  : ""
              }`}
            >
              {formatAppointmentTimeLabel(end)}
            </span>
          </button>
          <div
            className={`new-appointment__picker-slot${
              openPicker === "end" ? " new-appointment__picker-slot--open" : ""
            }`}
          >
            <div className="new-appointment__picker-slot-inner">
              {openPicker === "end" ? (
                <InlineTimeWheel value={end} onChange={setEnd} />
              ) : null}
            </div>
          </div>
        </div>

        {showRangeError ? (
          <div className="new-appointment__notes" aria-live="polite">
            <p className="new-appointment__note new-appointment__note--error" role="alert">
              {rangeError}
            </p>
          </div>
        ) : null}

        <div className="new-appointment__card new-appointment__card--segmented">
          <p className="new-appointment__label">Type</p>
          <div className="new-appointment__type-seg" role="tablist">
            {TYPE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={type === opt.id}
                className={`new-appointment__type-btn${type === opt.id ? " new-appointment__type-btn--active" : ""}`}
                onClick={() => setType(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="new-appointment__card new-appointment__card--team">
          <button
            type="button"
            className={`new-appointment__member${employeeId === null ? " new-appointment__member--picked" : ""}`}
            onClick={() => setEmployeeId(null)}
          >
            <span
              className="new-appointment__avatar new-appointment__avatar--none"
              aria-hidden
            >
              —
            </span>
            <span className="new-appointment__member-name">Aucun</span>
            <span className="new-appointment__check" aria-hidden />
          </button>
          {members.map((m) => {
            const picked = employeeId === m.id;
            return (
              <button
                key={m.id}
                type="button"
                className={`new-appointment__member${picked ? " new-appointment__member--picked" : ""}`}
                onClick={() => setEmployeeId(m.id)}
              >
                <span
                  className="new-appointment__avatar"
                  style={{ background: m.color }}
                  aria-hidden
                >
                  {memberInitials(m)}
                </span>
                <span className="new-appointment__member-name">
                  {memberFullName(m)}
                </span>
                <span className="new-appointment__check" aria-hidden />
              </button>
            );
          })}
        </div>

        <div className="new-appointment__card">
          <textarea
            ref={notesRef}
            className="new-appointment__textarea"
            value={notes}
            onChange={(e) => {
              setNotes(e.target.value);
              growNotes();
            }}
            placeholder="Notes"
            rows={3}
          />
        </div>
      </div>

      <footer className="new-appointment__footer" aria-hidden={push ? true : undefined}>
        {overlapWarning ? (
          <p className="new-appointment__footer-warn" role="status" aria-live="polite">
            {overlapWarning}
          </p>
        ) : null}
        {persistError ? (
          <p role="alert" style={{ margin: "0 0 8px", color: "#ff3b30", fontSize: 15, textAlign: "center" }}>
            {persistError}
          </p>
        ) : null}
        <button
          type="button"
          className="new-appointment__save"
          data-tour="mission-rdv-save"
          disabled={!canSave}
          aria-busy={saving || undefined}
          onClick={() => void handleSave()}
        >
          {saving ? (
            <span className="new-appointment__spinner" role="status" aria-label="Enregistrement…" />
          ) : (
            "Enregistrer"
          )}
        </button>
      </footer>

      <AnimatePresence>
        {push ? (
          <motion.div
            key={push}
            className={`nouveau-doc__push-panel new-appointment__push${
              push === "clients"
                ? " nouveau-doc__push-panel--clients"
                : " nouveau-doc__push-panel--new-client"
            }`}
            initial={motionPushPanelPhase(reduceMotion, "initial")}
            animate={motionPushPanelPhase(reduceMotion, "animate")}
            exit={motionPushPanelPhase(reduceMotion, "exit")}
            transition={pushTransition}
            style={{ willChange: "transform, opacity" }}
          >
            {push === "clients" ? (
              <ClientsPickerPushBody
                selectedContactId={contactId}
                onSelect={selectClientFromPicker}
                onCreate={openNewClient}
              />
            ) : (
              <NewClient onClose={closeNewClientPush} onSave={handleNewClientSave} />
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
