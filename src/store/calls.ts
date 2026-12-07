import { formatPhonePairs } from "../components/ClientFiche/phone";
import { supabase } from "../lib/supabase";

export type CallListRow = {
  id: string;
  name: string;
  motif: string;
  time: string;
  initials: string;
  recall: boolean;
};

const CALLS_SELECT =
  "id, nom_client, telephone_client, motif, resume, urgence, type_demande, statut, duration, rdv_date, rappel_souhaite, created_at, recording_url";

const CALL_DETAIL_EXTRA =
  "besoin_detail, adresse, code_postal, ville, email_client, notes, transcript, rappel_creneau";

type CallDbRow = {
  id: string;
  nom_client: string | null;
  telephone_client: string | null;
  motif: string | null;
  resume: string | null;
  urgence: string | null;
  type_demande: string | null;
  statut: string | null;
  duration: number | null;
  rdv_date: string | null;
  rappel_souhaite: boolean | null;
  created_at: string;
  recording_url: string | null;
};

type CallDbDetailRow = CallDbRow & {
  besoin_detail: string | null;
  adresse: string | null;
  code_postal: string | null;
  ville: string | null;
  email_client: string | null;
  notes: string | null;
  transcript: string | null;
  rappel_creneau: string | null;
};

export type CallDetail = CallListRow & {
  resume: string;
  besoinDetail: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  transcriptLines: string[];
  recordingUrl: string | null;
  rdvLabel: string | null;
  callWhen: string;
  urgent: boolean;
};

let cachedCalls: CallListRow[] = [];

function matchListRowId(
  rows: CallListRow[],
  name: string,
  time: string,
  motif: string,
): string | undefined {
  return rows.find(
    (c) => c.name === name && c.time === time && c.motif === motif,
  )?.id;
}

export function findCallIdByListRow(
  name: string,
  time: string,
  motif: string,
): string | undefined {
  return matchListRowId(cachedCalls, name, time, motif);
}

/** Repli si le cache ne contient pas la ligne (ex. fiche ouverte sans id). */
export async function resolveCallIdByListRow(
  name: string,
  time: string,
  motif: string,
): Promise<string | undefined> {
  const cached = findCallIdByListRow(name, time, motif);
  if (cached) return cached;

  const { data, error } = await supabase
    .from("calls")
    .select(CALLS_SELECT)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    console.error("[calls] resolveCallIdByListRow", error.message);
    return undefined;
  }
  const rows = (data as CallDbRow[] | null)?.map(mapCallRow) ?? [];
  cachedCalls = rows;
  return matchListRowId(rows, name, time, motif);
}

function isPlaceholderClientName(nom: string): boolean {
  if (!nom) return true;
  return (
    nom.localeCompare("Appel téléphonique", "fr", { sensitivity: "accent" }) ===
    0
  );
}

function callDisplayName(
  nom: string | null | undefined,
  tel: string | null | undefined,
): { name: string; hasClientName: boolean } {
  const n = (nom ?? "").trim();
  if (!isPlaceholderClientName(n)) {
    return { name: n, hasClientName: true };
  }
  const formatted = formatPhonePairs(tel);
  return {
    name: formatted || "Numéro inconnu",
    hasClientName: false,
  };
}

function displayName(
  nom: string | null | undefined,
  tel: string | null | undefined,
): string {
  return callDisplayName(nom, tel).name;
}

function displayMotif(motif: string | null | undefined): string {
  const m = (motif ?? "").trim();
  if (!m || m.toLowerCase() === "autre") return "Sans objet";
  return m;
}

function initialsFromLabel(label: string): string {
  const t = label.trim();
  if (!t) return "?";
  if (/^[\d+]/.test(t)) return t.replace(/\D/g, "").slice(0, 2) || t.slice(0, 2);
  const parts = t.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
  }
  return t.slice(0, 2).toUpperCase();
}

function formatCallTime(createdAt: string): string {
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime())) return "—";
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round(
    (startOfToday.getTime() - startOfDay.getTime()) / 86_400_000,
  );
  if (diffDays === 0) {
    return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  }
  if (diffDays === 1) return "Hier";
  if (diffDays < 7) {
    const wd = d.toLocaleDateString("fr-FR", { weekday: "short" });
    return wd.charAt(0).toUpperCase() + wd.slice(1);
  }
  const short = d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  return short.replace(/\.$/, "");
}

function formatCallWhen(createdAt: string, duration: number | null): string {
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime())) return "—";
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round(
    (startOfToday.getTime() - startOfDay.getTime()) / 86_400_000,
  );
  let datePart: string;
  if (diffDays === 0) {
    datePart = `Aujourd'hui, ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
  } else if (diffDays === 1) {
    datePart = `Hier, ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
  } else {
    datePart = d.toLocaleString("fr-FR", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  const dur =
    duration != null && duration > 0
      ? ` · ${duration >= 60 ? `${Math.round(duration / 60)} min` : `${duration} s`}`
      : "";
  return `${datePart}${dur}`;
}

function formatAddress(row: Pick<CallDbDetailRow, "adresse" | "code_postal" | "ville">): string {
  const street = (row.adresse ?? "").trim();
  const city = [(row.code_postal ?? "").trim(), (row.ville ?? "").trim()]
    .filter(Boolean)
    .join(" ");
  return [street, city].filter(Boolean).join(", ");
}

function formatRdvLabel(
  rdvDate: string | null | undefined,
  rappelCreneau: string | null | undefined,
): string | null {
  const creneau = (rappelCreneau ?? "").trim();
  const iso = (rdvDate ?? "").trim();
  if (!iso && !creneau) return null;
  if (!iso) return creneau;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return creneau || iso;
  const date = d.toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const time = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const base = `${date} à ${time}`;
  return creneau ? `${base} · ${creneau}` : base;
}

function transcriptLines(transcript: string | null | undefined): string[] {
  return (transcript ?? "")
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function isUrgent(urgence: string | null | undefined): boolean {
  const u = (urgence ?? "").toLowerCase();
  return u === "urgent" || u === "haute" || u === "oui";
}

function isRecallRow(row: Pick<CallDbRow, "statut" | "rappel_souhaite">): boolean {
  if (row.rappel_souhaite === true) return true;
  return (row.statut ?? "").toLowerCase() === "a_rappeler";
}

export function mapCallRow(row: CallDbRow): CallListRow {
  const { name, hasClientName } = callDisplayName(
    row.nom_client,
    row.telephone_client,
  );
  return {
    id: row.id,
    name,
    motif: displayMotif(row.motif),
    time: formatCallTime(row.created_at),
    initials: hasClientName ? initialsFromLabel(name) : "#",
    recall: isRecallRow(row),
  };
}

export function mapCallDetailRow(row: CallDbDetailRow): CallDetail {
  const list = mapCallRow(row);
  const resume = (row.resume ?? "").trim();
  const besoinDetail = (row.besoin_detail ?? "").trim();
  return {
    ...list,
    resume: resume || besoinDetail || list.motif,
    besoinDetail,
    phone: (row.telephone_client ?? "").trim(),
    email: (row.email_client ?? "").trim(),
    address: formatAddress(row),
    notes: (row.notes ?? "").trim(),
    transcriptLines: transcriptLines(row.transcript),
    recordingUrl: (row.recording_url ?? "").trim() || null,
    rdvLabel: formatRdvLabel(row.rdv_date, row.rappel_creneau),
    callWhen: formatCallWhen(row.created_at, row.duration),
    urgent: isUrgent(row.urgence),
  };
}

export async function fetchCallDetail(id: string): Promise<CallDetail | null> {
  const { data, error } = await supabase
    .from("calls")
    .select(`${CALLS_SELECT}, ${CALL_DETAIL_EXTRA}`)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    console.error("[calls] fetchCallDetail", error.message);
    return null;
  }
  if (!data) return null;
  return mapCallDetailRow(data as CallDbDetailRow);
}

export type ClientCallSummary = {
  name: string;
  motif: string;
  time: string;
  duration?: string;
};

export async function fetchCallsForClientName(
  clientName: string,
): Promise<ClientCallSummary[]> {
  const needle = clientName.trim();
  if (!needle) return [];
  const { data, error } = await supabase
    .from("calls")
    .select(CALLS_SELECT)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    console.error("[calls] fetchCallsForClientName", error.message);
    return [];
  }
  const rows = (data as CallDbRow[] | null) ?? [];
  return rows
    .filter(
      (r) =>
        displayName(r.nom_client, r.telephone_client).localeCompare(
          needle,
          "fr",
          { sensitivity: "base" },
        ) === 0,
    )
    .map((r) => ({
      name: displayName(r.nom_client, r.telephone_client),
      motif: displayMotif(r.motif),
      time: formatCallTime(r.created_at),
      duration:
        r.duration != null && r.duration > 0
          ? r.duration >= 60
            ? `${Math.round(r.duration / 60)} min`
            : `${r.duration} s`
          : undefined,
    }));
}

export async function fetchCalls(): Promise<CallListRow[]> {
  const { data, error } = await supabase
    .from("calls")
    .select(CALLS_SELECT)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    console.error("[calls] fetchCalls", error.message);
    return [];
  }
  const rows = (data as CallDbRow[] | null)?.map(mapCallRow) ?? [];
  cachedCalls = rows;
  return rows;
}

export function subscribeCallsInserts(
  onInsert: (call: CallListRow) => void,
): () => void {
  const channel = supabase
    .channel("reception-calls-insert")
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "calls" },
      (payload) => {
        const row = payload.new as CallDbRow;
        if (!row?.id) return;
        const mapped = mapCallRow(row);
        cachedCalls = [mapped, ...cachedCalls.filter((c) => c.id !== mapped.id)].slice(
          0,
          100,
        );
        onInsert(mapped);
      },
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}