import { formatPhonePairs } from "../components/ClientFiche/phone";
import {
  SILENT_CLIENT_CALL_SUMMARY,
  displayCallSummary,
  isSilentClientCall,
} from "../lib/voice/callSummary";
import { getAuthUser, supabase } from "../lib/supabase";
import { parisDateTimeToIso } from "./appointments";

export type CallListRow = {
  id: string;
  name: string;
  motif: string;
  time: string;
  initials: string;
  recall: boolean;
};

const CALLS_SELECT =
  "id, nom_client, telephone_client, motif, resume, transcript, urgence, type_demande, statut, duration, rdv_date, rappel_souhaite, created_at, recording_url";

const CALL_DETAIL_EXTRA =
  "besoin_detail, adresse, code_postal, ville, email_client, notes, transcript, rappel_creneau";

type CallDbRow = {
  id: string;
  nom_client: string | null;
  telephone_client: string | null;
  motif: string | null;
  resume: string | null;
  transcript: string | null;
  urgence: string | null;
  type_demande: string | null;
  statut: string | null;
  duration: number | null;
  rdv_date: string | null;
  rappel_souhaite: boolean | null;
  created_at: string;
  recording_url: string | null;
  artisan_id?: string;
  source?: string | null;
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
let cachedMessageAccueil: string | undefined;

async function ensureMessageAccueilForCalls(): Promise<string> {
  if (cachedMessageAccueil !== undefined) return cachedMessageAccueil;
  const user = await getAuthUser();
  if (user?.id) {
    const { data } = await supabase
      .from("artisans")
      .select("message_accueil")
      .eq("id", user.id)
      .maybeSingle();
    cachedMessageAccueil =
      typeof data?.message_accueil === "string" ? data.message_accueil.trim() : "";
  } else {
    cachedMessageAccueil = "";
  }
  return cachedMessageAccueil;
}

function listMotifFromRow(row: CallDbRow): string {
  const accueil = cachedMessageAccueil ?? "";
  if (isSilentClientCall({
    transcript: row.transcript,
    resume: row.resume,
    motif: row.motif,
    accueil,
  })) {
    return SILENT_CLIENT_CALL_SUMMARY;
  }
  return displayMotif(row.motif);
}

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
    motif: listMotifFromRow(row),
    time: formatCallTime(row.created_at),
    initials: hasClientName ? initialsFromLabel(name) : "#",
    recall: isRecallRow(row),
  };
}

export function mapCallDetailRow(row: CallDbDetailRow): CallDetail {
  const list = mapCallRow(row);
  const besoinDetail = (row.besoin_detail ?? "").trim();
  const resume = displayCallSummary({
    transcript: row.transcript,
    resume: row.resume,
    motif: row.motif,
    besoinDetail,
    accueil: cachedMessageAccueil ?? "",
  });
  return {
    ...list,
    resume,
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
  await ensureMessageAccueilForCalls();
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

function parisYmd(d = new Date()): string {
  return d.toLocaleDateString("en-CA", { timeZone: "Europe/Paris" });
}

function addDaysYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

/** Lundi (date Paris) de la semaine courante. */
function mondayParisYmd(): string {
  const today = parisYmd();
  const wd = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Paris",
    weekday: "short",
  }).format(new Date());
  const daysSinceMonday: Record<string, number> = {
    Mon: 0,
    Tue: 1,
    Wed: 2,
    Thu: 3,
    Fri: 4,
    Sat: 5,
    Sun: 6,
  };
  const since = daysSinceMonday[wd] ?? 0;
  return addDaysYmd(today, -since);
}

/** Lundi 00:00 Europe/Paris → ISO UTC (borne incluse pour created_at). */
function mondayStartParisIso(): string {
  return parisDateTimeToIso(mondayParisYmd(), "00:00").toISOString();
}

function isQuickNoteSource(source: string | null | undefined): boolean {
  return (source ?? "").toLowerCase() === "note";
}

const WEEK_CALL_COUNT_KEY = "akno:calls-week-count";

type WeekCountCache = { weekMonday: string; count: number };

let lastWeekCountCache: (WeekCountCache & { userId: string }) | null = null;

function readWeekCountCache(userId: string): number | undefined {
  const weekMonday = mondayParisYmd();
  if (
    lastWeekCountCache?.userId === userId &&
    lastWeekCountCache.weekMonday === weekMonday
  ) {
    return lastWeekCountCache.count;
  }
  try {
    const raw = localStorage.getItem(`${WEEK_CALL_COUNT_KEY}:${userId}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as WeekCountCache;
    if (parsed.weekMonday !== weekMonday || typeof parsed.count !== "number") {
      return undefined;
    }
    lastWeekCountCache = { userId, ...parsed };
    return parsed.count;
  } catch {
    return undefined;
  }
}

function writeWeekCountCache(userId: string, count: number): void {
  const weekMonday = mondayParisYmd();
  lastWeekCountCache = { userId, weekMonday, count };
  try {
    localStorage.setItem(
      `${WEEK_CALL_COUNT_KEY}:${userId}`,
      JSON.stringify({ weekMonday, count }),
    );
  } catch {
    /* quota / mode privé */
  }
}

const weekCallCountListeners = new Set<(count: number) => void>();

function publishWeekCallCount(count: number): void {
  weekCallCountListeners.forEach((fn) => fn(count));
}

function refreshWeekCallCount(): void {
  void countCallsThisWeek().then((count) => {
    if (count !== null) publishWeekCallCount(count);
  });
}

let weekCountAuthSubscribed = false;

function ensureWeekCountAuthRefresh(): void {
  if (weekCountAuthSubscribed || typeof window === "undefined") return;
  weekCountAuthSubscribed = true;
  supabase.auth.onAuthStateChange(() => {
    cachedCalls = [];
    cachedMessageAccueil = undefined;
    lastWeekCountCache = null;
    void countCallsThisWeek().then((count) => {
      if (count !== null) publishWeekCallCount(count);
    });
  });
}

/** Appels artisan depuis lundi 00:00 (Paris), hors notes rapides (source « note »). */
export async function countCallsThisWeek(): Promise<number | null> {
  const user = await getAuthUser();
  if (!user) return null;

  const since = mondayStartParisIso();
  const { count, error } = await supabase
    .from("calls")
    .select("id", { count: "exact", head: true })
    .eq("artisan_id", user.id)
    .gte("created_at", since)
    .or("source.is.null,source.neq.note");

  if (error) {
    console.error("[calls] countCallsThisWeek", error.message);
    return null;
  }
  const n = count ?? 0;
  writeWeekCountCache(user.id, n);
  return n;
}

/** Dernière valeur hebdo persistée (même semaine Paris), pour éviter un faux 0 au montage. */
export function peekWeekCallCountCache(userId: string): number | undefined {
  return readWeekCountCache(userId);
}

/** Compteur semaine + rafraîchissement sur le canal Realtime des appels. */
export function subscribeCallsWeekCount(
  onCount: (count: number) => void,
): () => void {
  ensureWeekCountAuthRefresh();
  weekCallCountListeners.add(onCount);
  void (async () => {
    const user = await getAuthUser();
    if (user) {
      const cached = readWeekCountCache(user.id);
      if (cached !== undefined) onCount(cached);
    }
    const fresh = await countCallsThisWeek();
    if (fresh !== null) onCount(fresh);
  })();
  return () => {
    weekCallCountListeners.delete(onCount);
  };
}

export async function hasAnyCallInList(): Promise<boolean> {
  if (cachedCalls.length > 0) return true;
  const rows = await fetchCalls();
  if (rows === null) return false;
  return rows.length > 0;
}

export type InsertCallNoteInput = {
  nomClient: string;
  telephoneClient?: string;
  notes: string;
  rappelSouhaite: boolean;
  motif?: string;
  urgent?: boolean;
};

export type InsertCallNoteResult =
  | { ok: true; call: CallListRow }
  | { ok: false; error: string };

function callNoteInsertError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("row-level security") || m.includes("permission")) {
    return "Vous n’avez pas l’autorisation d’enregistrer cette note. Reconnectez-vous puis réessayez.";
  }
  if (m.includes("network") || m.includes("fetch")) {
    return "Connexion impossible. Vérifiez le réseau et réessayez.";
  }
  return "Impossible d’enregistrer la note pour le moment. Réessayez dans quelques instants.";
}

export async function insertCallFromNote(
  input: InsertCallNoteInput,
): Promise<InsertCallNoteResult> {
  const user = await getAuthUser();
  if (!user) {
    return {
      ok: false,
      error: "Connectez-vous à votre compte Akno pour enregistrer une note.",
    };
  }

  const nomClient = input.nomClient.trim();
  if (!nomClient) {
    return { ok: false, error: "Indiquez le nom du client." };
  }

  const notes = input.notes.trim();
  const motifRaw = (input.motif ?? "").trim();
  const motif = motifRaw || (notes ? notes.slice(0, 120) : "Note rapide");

  const { data, error } = await supabase
    .from("calls")
    .insert({
      artisan_id: user.id,
      nom_client: nomClient,
      telephone_client: input.telephoneClient?.trim() || null,
      notes: notes || null,
      motif,
      rappel_souhaite: input.rappelSouhaite,
      statut: input.rappelSouhaite ? "a_rappeler" : null,
      source: "note",
      urgence: input.urgent ? "urgent" : "normal",
    })
    .select(CALLS_SELECT)
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: callNoteInsertError(error?.message ?? "Erreur inconnue"),
    };
  }

  const mapped = mapCallRow(data as CallDbRow);
  cachedCalls = [mapped, ...cachedCalls.filter((c) => c.id !== mapped.id)].slice(
    0,
    100,
  );
  return { ok: true, call: mapped };
}

export type UpdateCallRecallResult =
  | { ok: true; recall: boolean }
  | { ok: false; error: string };

export async function updateCallRappelSouhaite(
  callId: string,
  rappelSouhaite: boolean,
): Promise<UpdateCallRecallResult> {
  const user = await getAuthUser();
  if (!user) {
    return {
      ok: false,
      error: "Connectez-vous pour modifier le rappel.",
    };
  }

  const { data, error } = await supabase
    .from("calls")
    .update({
      rappel_souhaite: rappelSouhaite,
      statut: rappelSouhaite ? "a_rappeler" : "traite",
    })
    .eq("id", callId)
    .eq("artisan_id", user.id)
    .select(CALLS_SELECT)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: callNoteInsertError(error?.message ?? "Mise à jour impossible"),
    };
  }

  const mapped = mapCallRow(data as CallDbRow);
  cachedCalls = cachedCalls.map((c) => (c.id === mapped.id ? mapped : c));
  return { ok: true, recall: mapped.recall };
}

export async function fetchCalls(): Promise<CallListRow[] | null> {
  const user = await getAuthUser();
  if (!user) return null;

  await ensureMessageAccueilForCalls();
  const { data, error } = await supabase
    .from("calls")
    .select(CALLS_SELECT)
    .eq("artisan_id", user.id)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    console.error("[calls] fetchCalls", error.message);
    return null;
  }
  const rows = (data as CallDbRow[] | null)?.map(mapCallRow) ?? [];
  cachedCalls = rows;
  return rows;
}

function applyCallListRow(mapped: CallListRow): void {
  cachedCalls = [mapped, ...cachedCalls.filter((c) => c.id !== mapped.id)].slice(
    0,
    100,
  );
}

export function subscribeCallsInserts(
  onInsert: (call: CallListRow) => void,
): () => void {
  const onRow = (row: CallDbRow) => {
    if (!row?.id) return;
    void getAuthUser().then((user) => {
      if (!user) return;
      if (row.artisan_id && row.artisan_id !== user.id) return;
      if (isQuickNoteSource(row.source)) return;
      const mapped = mapCallRow(row);
      applyCallListRow(mapped);
      onInsert(mapped);
      refreshWeekCallCount();
    });
  };

  const channel = supabase
    .channel("reception-calls-insert")
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "calls" },
      (payload) => {
        onRow(payload.new as CallDbRow);
      },
    )
    .on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "calls" },
      (payload) => {
        onRow(payload.new as CallDbRow);
      },
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}