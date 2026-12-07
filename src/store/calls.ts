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

function displayName(nom: string | null | undefined, tel: string | null | undefined): string {
  const n = (nom ?? "").trim();
  if (n) return n;
  const t = (tel ?? "").trim();
  return t || "Appel inconnu";
}

function displayMotif(motif: string | null | undefined): string {
  const m = (motif ?? "").trim();
  return m || "Appel";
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

function isRecallRow(row: Pick<CallDbRow, "statut" | "rappel_souhaite">): boolean {
  if (row.rappel_souhaite === true) return true;
  return (row.statut ?? "").toLowerCase() === "a_rappeler";
}

export function mapCallRow(row: CallDbRow): CallListRow {
  const name = displayName(row.nom_client, row.telephone_client);
  return {
    id: row.id,
    name,
    motif: displayMotif(row.motif),
    time: formatCallTime(row.created_at),
    initials: initialsFromLabel(name),
    recall: isRecallRow(row),
  };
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
  return (data as CallDbRow[] | null)?.map(mapCallRow) ?? [];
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
        onInsert(mapCallRow(row));
      },
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}