import { supabase } from "../lib/supabase";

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
};

export type AgendaAppointmentDraft = Omit<AgendaAppointment, "id" | "callId">;

const APPOINTMENT_SELECT =
  "id, title, client, telephone_client, start, end, adresse, ville, notes, kind, status, call_id, devis_id, chantier_id, employe_id";

export type AppointmentDbRow = {
  id: string | number;
  title: string | null;
  client: string | null;
  telephone_client: string | null;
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
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function localDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function localTimeHm(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "00:00";
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatAddress(adresse: string | null, ville: string | null): string {
  const street = (adresse ?? "").trim();
  const city = (ville ?? "").trim();
  return [street, city].filter(Boolean).join(", ");
}

function mapKind(kind: string | null | undefined): AppointmentType {
  const k = (kind ?? "").toLowerCase();
  if (k === "chantier") return "chantier";
  if (k === "depannage" || k === "urgence") return "depannage";
  return "devis";
}

/** title vide → client ; sinon libellé « Rendez-vous » (spec produit). */
function mapSubject(title: string | null | undefined, client: string | null | undefined): string {
  const t = (title ?? "").trim();
  const c = (client ?? "").trim();
  if (!t) return c || "Rendez-vous";
  return "Rendez-vous";
}

function mapClientName(client: string | null | undefined): string {
  const c = (client ?? "").trim();
  return c || "Client";
}

export function mapAppointmentRow(row: AppointmentDbRow): AgendaAppointment | null {
  if ((row.status ?? "").toLowerCase() === "annule") return null;
  const startIso = row.start;
  const endIso = row.end;
  const date = localDateKey(startIso);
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
    start: localTimeHm(startIso),
    end: localTimeHm(endIso),
    type: mapKind(row.kind),
    employeeId: row.employe_id ? String(row.employe_id) : null,
    notes: (row.notes ?? "").trim(),
    callId,
  };
}

export async function fetchAppointments(
  from: string,
  to: string,
): Promise<AgendaAppointment[]> {
  const { data, error } = await supabase
    .from("appointments")
    .select(APPOINTMENT_SELECT)
    .gte("start", from)
    .lt("start", to)
    .neq("status", "annule")
    .order("start");

  if (error) {
    console.error("[appointments] fetchAppointments", error.message);
    return [];
  }
  return (data as AppointmentDbRow[] | null)
    ?.map(mapAppointmentRow)
    .filter((a): a is AgendaAppointment => a != null) ?? [];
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