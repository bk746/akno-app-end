import { supabase } from "../lib/supabase";
import { dateFormatter } from "../lib/intlCache";

export type AppointmentType = "devis" | "chantier" | "depannage";

export type AgendaAppointment = {
  id: string;
  client: string;
  address: string;
  subject: string;
  date: string;
  start: string;
  end: string;
  type: AppointmentType;
  employeeId: string | null;
  notes: string;
  callId?: string | null;
  bookingSource?: string | null;
  clientPhone?: string | null;
  clientEmail?: string | null;
};

const APPOINTMENT_TYPE_LABEL: Record<AppointmentType, string> = {
  devis: "Devis",
  chantier: "Chantier",
  depannage: "Dépannage",
};

/** Libellé du badge type sur les cartes agenda (ex. réservation publique → « En ligne »). */
export function appointmentCardTypeLabel(
  type: AppointmentType,
  bookingSource?: string | null,
): string {
  if ((bookingSource ?? "").toLowerCase() === "public") return "En ligne";
  return APPOINTMENT_TYPE_LABEL[type];
}

export type AgendaAppointmentDraft = Omit<AgendaAppointment, "id" | "callId">;

export type CreateAppointmentInput = {
  client: string;
  subject?: string;
  date: string;
  start: string;
  end: string;
  address?: string;
  notes?: string;
  kind: AppointmentType;
  telephone_client?: string | null;
  email_client?: string | null;
  client_id?: string | null;
  chantier_id?: string | null;
  employe_id?: string | null;
};

export type UpdateAppointmentPatch = Partial<CreateAppointmentInput>;

const TZ = "Europe/Paris";

const APPOINTMENT_SELECT =
  "id, title, client, telephone_client, email_client, start, end, adresse, ville, notes, kind, status, call_id, devis_id, chantier_id, employe_id, booking_source";

export type AppointmentDbRow = {
  id: string | number;
  title: string | null;
  client: string | null;
  telephone_client: string | null;
  email_client: string | null;
  start: string;
  end: string;
  adresse: string | null;
  ville: string | null;
  notes: string | null;
  kind: string | null;
  status: string | null;
  call_id: string | number | null;
  devis_id: string | null;
  chantier_id: string | null;
  employe_id: string | null;
  booking_source?: string | null;
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Date du RDV en heure de Paris (AAAA-MM-JJ), quel que soit le fuseau de l'appareil. */
export function parisDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = parisParts(d);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** Heure du RDV en heure de Paris (HH:MM), quel que soit le fuseau de l'appareil. */
export function parisTimeHm(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "00:00";
  const p = parisParts(d);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** Minutes depuis minuit d'un « HH:MM » (NaN si invalide). */
export function hmToMinutes(hm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hm ?? "").trim());
  if (!m) return Number.NaN;
  return Number(m[1]) * 60 + Number(m[2]);
}

export const END_BEFORE_START_ERROR =
  "Choisis une heure de fin après l'heure de début.";

/** `null` si la plage est valide, sinon le message (tutoiement artisan). */
export function validateAppointmentRange(start: string, end: string): string | null {
  const a = hmToMinutes(start);
  const b = hmToMinutes(end);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return "Heure invalide.";
  if (b <= a) return END_BEFORE_START_ERROR;
  return null;
}

/** RDV actifs du même jour qui chevauchent la plage (hors RDV en cours d'édition).
 *  AD-99 · avec `slot.employeeId`, on ne compare qu'aux RDV de la même personne
 *  (sans personne assignée = l'artisan lui-même). Sans cette clé, tous les RDV du jour comptent. */
export function findOverlappingAppointments<
  T extends Pick<AgendaAppointment, "id" | "date" | "start" | "end"> & {
    employeeId?: string | null;
  },
>(
  list: T[],
  slot: { date: string; start: string; end: string; employeeId?: string | null },
  ignoreId?: string | null,
): T[] {
  const a = hmToMinutes(slot.start);
  const b = hmToMinutes(slot.end);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return [];
  return list.filter((x) => {
    if (x.id === ignoreId || x.date !== slot.date) return false;
    if (x.id.startsWith("rdv-pending")) return false;
    if (slot.employeeId !== undefined && (x.employeeId ?? null) !== (slot.employeeId ?? null)) {
      return false;
    }
    const xa = hmToMinutes(x.start);
    const xb = hmToMinutes(x.end);
    return Number.isFinite(xa) && Number.isFinite(xb) && xa < b && xb > a;
  });
}

function normalizeEmail(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  return t ? t.toLowerCase() : null;
}

function normalizePhone(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  return t || null;
}

function formatAddress(adresse: string | null, ville: string | null): string {
  const street = (adresse ?? "").trim();
  const city = (ville ?? "").trim();
  return [street, city].filter(Boolean).join(", ");
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function uuidOrNull(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  return UUID_RE.test(v) ? v : null;
}

function logSupabaseError(
  scope: string,
  error: { message?: string; code?: string } | null | undefined,
) {
  if (!error) return;
  console.error(`[appointments] ${scope}`, error.message, error.code);
}

/** UI → colonne `kind` (appointments_kind_chk). */
function appointmentTypeToDbKind(type: AppointmentType): string {
  switch (type) {
    case "chantier":
      return "chantier";
    case "depannage":
      return "urgence";
    case "devis":
    default:
      return "visite";
  }
}

/** Lecture fetch / realtime : kind DB → type agenda. */
function mapKind(kind: string | null | undefined): AppointmentType {
  const k = (kind ?? "").toLowerCase();
  if (k === "chantier") return "chantier";
  if (k === "urgence" || k === "sav") return "depannage";
  if (k === "visite" || k === "rdv") return "devis";
  return "devis";
}

/** title vide → nom client ou « Rendez-vous » ; sinon le titre (ex. motif). */
function mapSubject(title: string | null | undefined, client: string | null | undefined): string {
  const t = (title ?? "").trim();
  const c = (client ?? "").trim();
  if (!t) return c || "Rendez-vous";
  return t;
}

function mapClientName(client: string | null | undefined): string {
  const c = (client ?? "").trim();
  return c || "Client";
}

function parisParts(d: Date) {
  const fmt = dateFormatter("en-GB", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const p = Object.fromEntries(
    fmt
      .formatToParts(d)
      .filter((x) => x.type !== "literal")
      .map((x) => [x.type, x.value]),
  );
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour),
    minute: Number(p.minute),
  };
}

/** Date + heure interprétées en Europe/Paris → ISO UTC. */
export function parisDateTimeToIso(date: string, time: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  const utcGuess = Date.UTC(y, m - 1, d, h, min, 0);
  const p = parisParts(new Date(utcGuess));
  const asIf = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return new Date(utcGuess + (Date.UTC(y, m - 1, d, h, min) - asIf));
}

function splitAddress(address: string): { adresse: string; ville: string | null } {
  const raw = address.trim();
  if (!raw) return { adresse: "", ville: null };
  const comma = raw.lastIndexOf(",");
  if (comma <= 0) return { adresse: raw, ville: null };
  return {
    adresse: raw.slice(0, comma).trim(),
    ville: raw.slice(comma + 1).trim() || null,
  };
}

export function draftToCreateInput(draft: AgendaAppointmentDraft): CreateAppointmentInput {
  return {
    // Clés omises si le brouillon ne les porte pas : une mise à jour n'efface pas le contact.
    ...(draft.clientPhone !== undefined
      ? { telephone_client: normalizePhone(draft.clientPhone) }
      : {}),
    ...(draft.clientEmail !== undefined
      ? { email_client: normalizeEmail(draft.clientEmail) }
      : {}),
    client: draft.client,
    subject: draft.subject,
    date: draft.date,
    start: draft.start,
    end: draft.end,
    address: draft.address,
    notes: draft.notes,
    kind: draft.type,
    employe_id: draft.employeeId,
  };
}

export function mapAppointmentRow(row: AppointmentDbRow): AgendaAppointment | null {
  if ((row.status ?? "").toLowerCase() === "annule") return null;
  const startIso = row.start;
  const endIso = row.end;
  const date = parisDateKey(startIso);
  if (!date) return null;
  const callRaw = row.call_id;
  const callId =
    callRaw != null && String(callRaw).trim() !== ""
      ? String(callRaw)
      : null;
  return {
    id: String(row.id),
    client: mapClientName(row.client),
    address: formatAddress(row.adresse, row.ville),
    subject: mapSubject(row.title, row.client),
    date,
    start: parisTimeHm(startIso),
    end: parisTimeHm(endIso),
    type: mapKind(row.kind),
    employeeId: row.employe_id ? String(row.employe_id) : null,
    notes: (row.notes ?? "").trim(),
    callId,
    bookingSource: row.booking_source ?? null,
    clientPhone: (row.telephone_client ?? "").trim() || null,
    clientEmail: (row.email_client ?? "").trim() || null,
  };
}

export type FetchAppointmentsResult =
  | { ok: true; appointments: AgendaAppointment[] }
  | { ok: false; error: string };

/**
 * Lecture des RDV. Une erreur (réseau, Supabase) renvoie `ok: false` :
 * l'appelant garde les RDV déjà affichés au lieu de vider l'agenda.
 */
export async function fetchAppointmentsResult(
  from: string,
  to: string,
): Promise<FetchAppointmentsResult> {
  try {
    const { data, error } = await supabase
      .from("appointments")
      .select(APPOINTMENT_SELECT)
      .gte("start", from)
      .lt("start", to)
      .neq("status", "annule")
      .order("start");
    if (error || !Array.isArray(data)) {
      logSupabaseError("fetchAppointments", error);
      return { ok: false, error: error?.message || "fetch_failed" };
    }
    return {
      ok: true,
      appointments: (data as AppointmentDbRow[])
        .map(mapAppointmentRow)
        .filter((a): a is AgendaAppointment => a != null),
    };
  } catch (err) {
    console.error("[appointments] fetchAppointments", err);
    return { ok: false, error: "network" };
  }
}

/** Compat : liste vide en cas d'erreur (préférer fetchAppointmentsResult). */
export async function fetchAppointments(
  from: string,
  to: string,
): Promise<AgendaAppointment[]> {
  const res = await fetchAppointmentsResult(from, to);
  return res.ok ? res.appointments : [];
}

export async function createAppointment(
  input: CreateAppointmentInput,
): Promise<
  { ok: true; appointment: AgendaAppointment } | { ok: false; error: string }
> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const artisanId = session?.user?.id;
  if (!artisanId) return { ok: false, error: "Non authentifié." };

  const rangeError = validateAppointmentRange(input.start, input.end);
  if (rangeError) return { ok: false, error: rangeError };
  const startAt = parisDateTimeToIso(input.date, input.start);
  const endAt = parisDateTimeToIso(input.date, input.end);
  if (endAt.getTime() <= startAt.getTime()) {
    return { ok: false, error: END_BEFORE_START_ERROR };
  }

  const { adresse, ville } = splitAddress(input.address ?? "");
  const title = (input.subject ?? "").trim() || "Rendez-vous";

  const row: Record<string, unknown> = {
    artisan_id: artisanId,
    title,
    client: input.client.trim(),
    telephone_client: normalizePhone(input.telephone_client),
    email_client: normalizeEmail(input.email_client),
    start: startAt.toISOString(),
    end: endAt.toISOString(),
    adresse: adresse || null,
    ville: ville || null,
    notes: (input.notes ?? "").trim() || null,
    kind: appointmentTypeToDbKind(input.kind),
    status: "prevu",
    client_id: uuidOrNull(input.client_id),
    chantier_id: uuidOrNull(input.chantier_id),
    employe_id: uuidOrNull(input.employe_id),
  };

  let data: unknown = null;
  let error: { message?: string; code?: string } | null = null;
  try {
    ({ data, error } = await supabase
      .from("appointments")
      .insert(row)
      .select(APPOINTMENT_SELECT)
      .maybeSingle());
  } catch (err) {
    console.error("[appointments] createAppointment", err);
    return { ok: false, error: "network" };
  }

  if (error || !data) {
    logSupabaseError("createAppointment", error);
    return { ok: false, error: error?.message || "insert_failed" };
  }

  const mapped = mapAppointmentRow(data as AppointmentDbRow);
  if (!mapped) return { ok: false, error: "invalid_row" };
  return { ok: true, appointment: mapped };
}

export async function createAppointmentFromDraft(
  draft: AgendaAppointmentDraft,
): Promise<
  { ok: true; appointment: AgendaAppointment } | { ok: false; error: string }
> {
  return createAppointment(draftToCreateInput(draft));
}

export async function updateAppointment(
  id: string,
  patch: UpdateAppointmentPatch,
): Promise<
  { ok: true; appointment: AgendaAppointment } | { ok: false; error: string }
> {
  const existing = { ...patch };
  const body: Record<string, unknown> = {};

  if (existing.client != null) body.client = existing.client.trim();
  if (existing.subject != null) {
    body.title = existing.subject.trim() || "Rendez-vous";
  }
  if (existing.notes != null) body.notes = existing.notes.trim() || null;
  if (existing.kind != null) {
    body.kind = appointmentTypeToDbKind(existing.kind);
  }
  if (existing.telephone_client !== undefined) {
    body.telephone_client = normalizePhone(existing.telephone_client);
  }
  if (existing.email_client !== undefined) {
    body.email_client = normalizeEmail(existing.email_client);
  }
  if (existing.client_id !== undefined) {
    body.client_id = uuidOrNull(existing.client_id);
  }
  if (existing.chantier_id !== undefined) {
    body.chantier_id = uuidOrNull(existing.chantier_id);
  }
  if (existing.employe_id !== undefined) {
    body.employe_id = uuidOrNull(existing.employe_id);
  }

  if (existing.address != null) {
    const { adresse, ville } = splitAddress(existing.address);
    body.adresse = adresse || null;
    body.ville = ville || null;
  }

  if (existing.start && existing.end) {
    const rangeError = validateAppointmentRange(existing.start, existing.end);
    if (rangeError) return { ok: false, error: rangeError };
  }
  if (existing.date && existing.start) {
    body.start = parisDateTimeToIso(existing.date, existing.start).toISOString();
  }
  if (existing.date && existing.end) {
    body.end = parisDateTimeToIso(existing.date, existing.end).toISOString();
  }

  let data: unknown = null;
  let error: { message?: string; code?: string } | null = null;
  try {
    ({ data, error } = await supabase
      .from("appointments")
      .update(body)
      .eq("id", id)
      .select(APPOINTMENT_SELECT)
      .maybeSingle());
  } catch (err) {
    console.error("[appointments] updateAppointment", err);
    return { ok: false, error: "network" };
  }

  if (error || !data) {
    logSupabaseError("updateAppointment", error);
    return { ok: false, error: error?.message || "update_failed" };
  }

  const mapped = mapAppointmentRow(data as AppointmentDbRow);
  if (!mapped) return { ok: false, error: "invalid_row" };
  return { ok: true, appointment: mapped };
}

export async function updateAppointmentFromDraft(
  id: string,
  draft: AgendaAppointmentDraft,
): Promise<
  { ok: true; appointment: AgendaAppointment } | { ok: false; error: string }
> {
  return updateAppointment(id, draftToCreateInput(draft));
}

export async function deleteAppointment(
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    // Vraie suppression (et plus un simple statut « annulé » qui laissait la
    // ligne en base). Les rappels liés partent avec (ON DELETE CASCADE).
    const { data, error } = await supabase
      .from("appointments")
      .delete()
      .eq("id", id)
      .select("id");
    if (error) {
      logSupabaseError("deleteAppointment", error);
      return { ok: false, error: error.message || "delete_failed" };
    }
    if (Array.isArray(data) && data.length === 0) {
      // Rien supprimé : déjà supprimé ailleurs (succès) ou refusé par la base.
      const { data: still, error: checkErr } = await supabase
        .from("appointments")
        .select("id")
        .eq("id", id)
        .maybeSingle();
      if (checkErr || still) return { ok: false, error: "not_found" };
    }
    return { ok: true };
  } catch (err) {
    console.error("[appointments] deleteAppointment", err);
    return { ok: false, error: "network" };
  }
}

export function subscribeAppointmentsChanges(
  onChange: (payload: { eventType: string; row: AppointmentDbRow | null }) => void,
): () => void {
  const channel = supabase
    .channel("agenda-appointments-realtime")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "appointments" },
      (payload) => {
        const eventType = payload.eventType;
        if (eventType === "DELETE") {
          const old = payload.old as AppointmentDbRow | undefined;
          onChange({ eventType, row: old?.id != null ? old : null });
          return;
        }
        const row = payload.new as AppointmentDbRow | undefined;
        if (!row?.id) return;
        onChange({ eventType, row });
      },
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}