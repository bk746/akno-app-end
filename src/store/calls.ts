import { formatPhonePairs } from "../components/ClientFiche/phone";
import { getAuthUser, supabase } from "../lib/supabase";
import { silentCallResume } from "../lib/voice/callResume";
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
  "id, nom_client, telephone_client, motif, resume, urgence, type_demande, statut, duration, rdv_date, rappel_souhaite, created_at, recording_url";

/** Repli si une colonne optionnelle (ex. rdv_date) fait échouer tout le select. */
const CALLS_SELECT_SAFE =
  "id, nom_client, telephone_client, motif, resume, urgence, statut, duration, rappel_souhaite, created_at";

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

function isRecallFlag(value: unknown): boolean {
  return value === true || value === "true" || value === "t" || value === 1;
}

function isRecallRow(row: Pick<CallDbRow, "statut" | "rappel_souhaite">): boolean {
  if (isRecallFlag(row.rappel_souhaite)) return true;
  return (row.statut ?? "").trim().toLowerCase() === "a_rappeler";
}

export function mapCallRow(row: CallDbRow): CallListRow {
  const { name, hasClientName } = callDisplayName(
    row.nom_client,
    row.telephone_client,
  );
  return {
    id: String(row.id),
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
    resume: silentCallResume(resume, besoinDetail, list.motif, row.transcript),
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

async function currentArtisanId(): Promise<string | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session?.user?.id ?? null;
}

export async function fetchCallDetail(id: string): Promise<CallDetail | null> {
  const uid = await currentArtisanId();
  const selects = [
    `${CALLS_SELECT}, ${CALL_DETAIL_EXTRA}`,
    `${CALLS_SELECT_SAFE}, ${CALL_DETAIL_EXTRA}`,
  ];
  for (const select of selects) {
    let query = supabase.from("calls").select(select).eq("id", id);
    if (uid) query = query.eq("artisan_id", uid);
    const { data, error } = await query.maybeSingle();
    if (error) {
      console.error("[calls] fetchCallDetail", error.message);
      continue;
    }
    if (!data) return null;
    return mapCallDetailRow(data as unknown as CallDbDetailRow);
  }
  return null;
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

/** Lundi 00:00 Europe/Paris → ISO UTC (borne incluse pour created_at). */
function mondayStartParisIso(): string {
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
  const mondayYmd = addDaysYmd(today, -since);
  return parisDateTimeToIso(mondayYmd, "00:00").toISOString();
}

const weekCallCountListeners = new Set<(count: number) => void>();

function publishWeekCallCount(count: number): void {
  weekCallCountListeners.forEach((fn) => fn(count));
}

function refreshWeekCallCount(): void {
  void countCallsThisWeek().then(publishWeekCallCount);
}

/** Appels artisan depuis lundi 00:00 (Paris), hors notes rapides (source « note »). */
export async function countCallsThisWeek(): Promise<number> {
  const uid = await currentArtisanId();
  if (!uid) return 0;

  const since = mondayStartParisIso();
  const base = () =>
    supabase
      .from("calls")
      .select("id", { count: "exact", head: true })
      .eq("artisan_id", uid)
      .gte("created_at", since);

  const all = await base();
  if (all.error) {
    console.error("[calls] countCallsThisWeek", all.error.message);
    return 0;
  }
  const notes = await base().eq("source", "note");
  if (notes.error) {
    console.error("[calls] countCallsThisWeek notes", notes.error.message);
    return all.count ?? 0;
  }
  return Math.max(0, (all.count ?? 0) - (notes.count ?? 0));
}

/** Compteur semaine + rafraîchissement sur le canal Realtime des appels. */
export function subscribeCallsWeekCount(
  onCount: (count: number) => void,
): () => void {
  weekCallCountListeners.add(onCount);
  const publish = () => {
    void countCallsThisWeek().then((count) => {
      if (weekCallCountListeners.has(onCount)) onCount(count);
    });
  };
  publish();
  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange(() => {
    publish();
  });
  const onVisible = () => {
    if (document.visibilityState === "visible") publish();
  };
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    weekCallCountListeners.delete(onCount);
    subscription.unsubscribe();
    document.removeEventListener("visibilitychange", onVisible);
  };
}

export async function hasAnyCallInList(): Promise<boolean> {
  const rows = cachedCalls.length > 0 ? cachedCalls : await fetchCalls();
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

const CALL_PAGE = 1000;

async function selectArtisanCalls(
  uid: string,
  select: string,
): Promise<{ rows: CallDbRow[] | null; error: string | null }> {
  const rows: CallDbRow[] = [];
  for (let from = 0; from < 5000; from += CALL_PAGE) {
    const { data, error } = await supabase
      .from("calls")
      .select(select)
      .eq("artisan_id", uid)
      .order("created_at", { ascending: false })
      .range(from, from + CALL_PAGE - 1);
    if (error) return { rows: null, error: error.message };
    const batch = (data as unknown as CallDbRow[] | null) ?? [];
    rows.push(...batch);
    if (batch.length < CALL_PAGE) break;
  }
  return { rows, error: null };
}

async function loadArtisanCallRows(uid: string): Promise<CallDbRow[] | null> {
  const full = await selectArtisanCalls(uid, CALLS_SELECT);
  if (full.rows) return full.rows;
  console.error("[calls] fetchCalls", full.error);
  const safe = await selectArtisanCalls(uid, CALLS_SELECT_SAFE);
  if (safe.rows) return safe.rows;
  console.error("[calls] fetchCalls fallback", safe.error);
  return null;
}

let fetchCallsInflight: Promise<CallListRow[]> | null = null;
/** Ids déjà remis à la page Réception par fetchCalls (pas par le rattrapage). */
const handedToReception = new Set<string>();

async function loadCallList(handOff: boolean): Promise<CallListRow[]> {
  const uid = await currentArtisanId();
  if (!uid) return [];
  const rows = await loadArtisanCallRows(uid);
  if (!rows) return [];
  const mapped = rows.map(mapCallRow);
  cachedCalls = mapped;
  if (handOff) {
    for (const row of mapped) handedToReception.add(row.id);
  }
  return mapped;
}

export function fetchCalls(): Promise<CallListRow[]> {
  if (!fetchCallsInflight) {
    fetchCallsInflight = loadCallList(true).finally(() => {
      fetchCallsInflight = null;
    });
  }
  return fetchCallsInflight;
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
  let stopped = false;
  let ready = false;
  const seen = new Set<string>();
  let channel: ReturnType<typeof supabase.channel> | null = null;

  const sync = async () => {
    const rows = await loadCallList(false);
    if (stopped) return;
    const missing = rows.filter((row) => !handedToReception.has(row.id) && !seen.has(row.id));
    for (const row of [...missing].reverse()) {
      seen.add(row.id);
      handedToReception.add(row.id);
      onInsert(row);
    }
    refreshWeekCallCount();
  };

  const onRow = async (row: CallDbRow) => {
    if (!row?.id || stopped) return;
    const uid = await currentArtisanId();
    let full: CallDbRow = row;
    if (uid) {
      const { data, error } = await supabase
        .from("calls")
        .select(CALLS_SELECT)
        .eq("id", row.id)
        .eq("artisan_id", uid)
        .maybeSingle();
      if (!error && data) full = data as CallDbRow;
    }
    if (stopped) return;
    const mapped = mapCallRow(full);
    applyCallListRow(mapped);
    seen.add(mapped.id);
    onInsert(mapped);
    refreshWeekCallCount();
  };

  const timers: number[] = [];

  const onVisible = () => {
    if (ready && document.visibilityState === "visible") void sync();
  };
  document.addEventListener("visibilitychange", onVisible);

  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange(() => {
    if (ready) void sync();
  });

  void (async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (stopped) return;
    if (session?.access_token) {
      await supabase.realtime.setAuth(session.access_token);
    }
    if (stopped) return;
    ready = true;
    for (const ms of [1200, 4000]) {
      timers.push(window.setTimeout(() => {
        void sync();
      }, ms));
    }
    if (stopped) return;
    const uid = session?.user?.id;
    channel = supabase
      .channel(`reception-calls-${uid ?? "anon"}-${Math.random().toString(36).slice(2, 8)}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "calls",
          ...(uid ? { filter: `artisan_id=eq.${uid}` } : {}),
        },
        (payload) => {
          void onRow(payload.new as CallDbRow);
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "calls",
          ...(uid ? { filter: `artisan_id=eq.${uid}` } : {}),
        },
        (payload) => {
          void onRow(payload.new as CallDbRow);
        },
      )
      .subscribe();
  })();

  return () => {
    stopped = true;
    ready = false;
    timers.forEach((id) => window.clearTimeout(id));
    document.removeEventListener("visibilitychange", onVisible);
    subscription.unsubscribe();
    if (channel) void supabase.removeChannel(channel);
  };
}