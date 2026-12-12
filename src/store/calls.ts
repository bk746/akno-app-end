import { formatPhonePairs } from "../components/ClientFiche/phone";
import {
  SILENT_CLIENT_CALL_SUMMARY,
  displayCallSummary,
  isSilentClientCall,
} from "../lib/voice/callSummary";
import {
  parseAndCleanTranscript,
  type TranscriptTurn,
} from "../lib/voice/transcriptClean";
import { getAuthUser, supabase } from "../lib/supabase";
import { peekSessionUserId } from "../lib/sessionUser";
import { parisDateTimeToIso } from "./appointments";
import { ficheKey } from "./devis";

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
  transcriptTurns: TranscriptTurn[];
  recordingUrl: string | null;
  rdvLabel: string | null;
  callWhen: string;
  urgent: boolean;
};

let cachedCalls: CallListRow[] = [];
let cachedMessageAccueil: string | undefined;
/** AD-56 · compte pour lequel cachedCalls reflète un chargement complet (liste vide comprise). */
let callsPrimedUid = "";

/**
 * AD-56 · Liste déjà chargée pour ce compte, lue de façon synchrone : Réception l'affiche dès le
 * montage (retour d'onglet) au lieu d'attendre le réseau. null = jamais chargée pour ce compte.
 */
export function peekCachedCalls(userId: string): CallListRow[] | null {
  if (!userId) return null;
  if (callsPrimedUid === userId) return cachedCalls;
  // AD-67 · lancement à froid / réseau lent : dernière liste complète de CE compte (localStorage),
  // affichée tout de suite puis revalidée par fetchCalls. Jamais de carte « Récents » vide.
  const persisted = readPersistedCalls(userId);
  if (!persisted) return null;
  cachedCalls = persisted;
  callsPrimedUid = userId;
  return cachedCalls;
}

/** AD-67 · date de création par appel (pour recalculer « Hier », « Lun »… à la relecture du cache). */
const callCreatedAt = new Map<string, string>();

const CALLS_STORAGE_PREFIX = "akno.calls.list.v1:";

type PersistedCalls = { v: 1; items: (CallListRow & { at?: string })[] };

function persistCalls(userId: string, rows: CallListRow[]): void {
  if (!userId) return;
  try {
    const payload: PersistedCalls = {
      v: 1,
      items: rows.map((r) => ({ ...r, at: callCreatedAt.get(r.id) })),
    };
    globalThis.localStorage?.setItem(
      CALLS_STORAGE_PREFIX + userId,
      JSON.stringify(payload),
    );
  } catch {
    /* quota / mode privé */
  }
}

function readPersistedCalls(userId: string): CallListRow[] | null {
  try {
    const raw = globalThis.localStorage?.getItem(CALLS_STORAGE_PREFIX + userId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedCalls;
    if (parsed?.v !== 1 || !Array.isArray(parsed.items)) return null;
    return parsed.items
      .filter((r) => r && typeof r.id === "string" && typeof r.name === "string")
      .map(({ at, ...r }) => {
        if (typeof at === "string" && at) {
          callCreatedAt.set(r.id, at);
          return { ...r, time: formatCallTime(at) };
        }
        return r;
      });
  } catch {
    return null;
  }
}

/** Met à jour la liste en mémoire et sa copie locale du compte chargé. */
function setCachedCalls(rows: CallListRow[]): void {
  cachedCalls = rows;
  if (callsPrimedUid) persistCalls(callsPrimedUid, rows);
}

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
  setCachedCalls(rows);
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

function transcriptLinesFromTurns(turns: TranscriptTurn[]): string[] {
  return turns.map((t) => `${t.label}: ${t.text}`);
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
  if (row.id && row.created_at) callCreatedAt.set(row.id, row.created_at);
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
    ...(() => {
      const transcriptTurns = parseAndCleanTranscript(row.transcript);
      return {
        transcriptTurns,
        transcriptLines: transcriptLinesFromTurns(transcriptTurns),
      };
    })(),
    recordingUrl: (row.recording_url ?? "").trim() || null,
    rdvLabel: formatRdvLabel(row.rdv_date, row.rappel_creneau),
    callWhen: formatCallWhen(row.created_at, row.duration),
    urgent: isUrgent(row.urgence),
  };
}

export type FetchCallDetailResult =
  | { ok: true; detail: CallDetail }
  | { ok: false; error: string };

/** Détail d'un appel avec l'erreur (réseau, appel introuvable) au lieu d'un simple null. */
export async function fetchCallDetailResult(id: string): Promise<FetchCallDetailResult> {
  try {
    await ensureMessageAccueilForCalls();
    const { data, error } = await supabase
      .from("calls")
      .select(`${CALLS_SELECT}, ${CALL_DETAIL_EXTRA}`)
      .eq("id", id)
      .maybeSingle();
    if (error) {
      console.error("[calls] fetchCallDetail", error.message);
      return { ok: false, error: "Impossible de charger l'appel. Vérifie ta connexion." };
    }
    if (!data) return { ok: false, error: "Cet appel n'existe plus." };
    return { ok: true, detail: mapCallDetailRow(data as CallDbDetailRow) };
  } catch (err) {
    console.error("[calls] fetchCallDetail", err);
    return { ok: false, error: "Impossible de charger l'appel. Vérifie ta connexion." };
  }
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
  supabase.auth.onAuthStateChange((_event, session) => {
    // AD-56 · même compte (INITIAL_SESSION, TOKEN_REFRESHED…) : la liste en cache reste valable.
    if (!session || session.user.id !== callsPrimedUid) {
      cachedCalls = [];
      callsPrimedUid = "";
    }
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
    return "Connexion impossible. Vérifie le réseau et réessaie.";
  }
  return "Impossible d’enregistrer la note pour le moment. Réessaie dans quelques instants.";
}

export async function insertCallFromNote(
  input: InsertCallNoteInput,
): Promise<InsertCallNoteResult> {
  const user = await getAuthUser();
  if (!user) {
    return {
      ok: false,
      error: "Connecte-toi à ton compte Akno pour enregistrer une note.",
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
  setCachedCalls(
    [mapped, ...cachedCalls.filter((c) => c.id !== mapped.id)].slice(0, 100),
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
      error: "Connecte-toi pour modifier le rappel.",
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
  setCachedCalls(cachedCalls.map((c) => (c.id === mapped.id ? mapped : c)));
  return { ok: true, recall: mapped.recall };
}

/** Délais entre les tentatives de chargement de la liste (erreur réseau passagère). */
export const FETCH_CALLS_RETRY_MS = [1000, 3000, 6000];

async function fetchCallsOnce(userId: string): Promise<CallListRow[] | null> {
  try {
    await ensureMessageAccueilForCalls();
    const { data, error } = await supabase
      .from("calls")
      .select(CALLS_SELECT)
      .eq("artisan_id", userId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error || !Array.isArray(data)) {
      console.error("[calls] fetchCalls", error?.message);
      return null;
    }
    return (data as CallDbRow[]).map(mapCallRow);
  } catch (err) {
    console.error("[calls] fetchCalls", err);
    return null;
  }
}

/**
 * AD-67 · Compte de la session, sans jamais lever d'exception : getUser (réseau) puis, en repli,
 * la session locale (le jeton reste valable pour la RLS). null = vraiment déconnecté.
 */
async function resolveCallsUserId(): Promise<string | null> {
  try {
    const user = await getAuthUser();
    if (user?.id) return user.id;
  } catch {
    /* réseau indisponible : repli sur la session locale */
  }
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return session?.user?.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Liste des appels. Une erreur ne renvoie jamais une liste vide : on réessaie
 * (1 s, 3 s, 6 s). AD-67 : ne lève jamais d'exception, réessaie aussi quand le compte n'a pas
 * encore pu être résolu (réseau lent au lancement) et, en dernier recours, renvoie la dernière
 * liste connue de ce compte plutôt que null (sinon la carte « Récents » restait vide).
 */
export async function fetchCalls(
  retryDelays: number[] = FETCH_CALLS_RETRY_MS,
): Promise<CallListRow[] | null> {
  for (let attempt = 0; ; attempt++) {
    const userId = await resolveCallsUserId();
    if (userId) {
      const rows = await fetchCallsOnce(userId);
      if (rows) {
        callsPrimedUid = userId;
        setCachedCalls(rows);
        return rows;
      }
    } else if (attempt === 0) {
      // Pas de session locale du tout : déconnecté, rien à réessayer.
      const local = peekSessionUserId();
      if (!local) return null;
    }
    if (attempt >= retryDelays.length) {
      const uid = userId ?? peekSessionUserId();
      return uid ? peekCachedCalls(uid) : null;
    }
    await new Promise((r) => setTimeout(r, retryDelays[attempt]));
  }
}

/** Remplace un appel à sa place dans la liste (sans le remonter en tête). */
export function mergeCallRowInPlace(
  list: CallListRow[],
  call: CallListRow,
): CallListRow[] {
  const i = list.findIndex((c) => c.id === call.id);
  if (i < 0) return [call, ...list].slice(0, 100);
  const next = list.slice();
  next[i] = call;
  return next;
}

export type CallFicheEdit = {
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
};

export type UpdateCallFicheResult =
  | { ok: true; detail: CallDetail | null }
  | { ok: false; error: string };

/**
 * Enregistre les infos client modifiées depuis la fiche d'appel : dans l'appel
 * (calls) puis dans la fiche client (client_fiches, clé = nom normalisé).
 */
export async function updateCallFiche(
  callId: string,
  edit: CallFicheEdit,
): Promise<UpdateCallFicheResult> {
  const user = await getAuthUser();
  if (!user) return { ok: false, error: "Connecte-toi pour modifier la fiche." };
  const name = edit.name.trim();
  if (!name) return { ok: false, error: "Indique le nom du client." };
  const email = edit.email.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Adresse e-mail invalide." };
  }
  const phone = edit.phone.trim();
  const address = edit.address.trim();
  const notes = edit.notes.trim();
  try {
    const { data, error } = await supabase
      .from("calls")
      .update({
        nom_client: name,
        telephone_client: phone || null,
        email_client: email ? email.toLowerCase() : null,
        adresse: address || null,
        code_postal: null,
        ville: null,
        notes: notes || null,
      })
      .eq("id", callId)
      .eq("artisan_id", user.id)
      .select(`${CALLS_SELECT}, ${CALL_DETAIL_EXTRA}`)
      .maybeSingle();
    if (error || !data) {
      console.error("[calls] updateCallFiche", error?.message);
      return { ok: false, error: "Enregistrement impossible, réessaie." };
    }
    const detail = mapCallDetailRow(data as CallDbDetailRow);
    setCachedCalls(mergeCallRowInPlace(cachedCalls, mapCallRow(data as CallDbRow)));
    const cle = ficheKey(name);
    if (cle) {
      const { error: fErr } = await supabase.from("client_fiches").upsert(
        {
          artisan_id: user.id,
          cle,
          nom: name,
          telephone: phone || null,
          email: email ? email.toLowerCase() : null,
          adresse: address || null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "artisan_id,cle" },
      );
      if (fErr) console.error("[calls] updateCallFiche client_fiches", fErr.message);
    }
    return { ok: true, detail };
  } catch (err) {
    console.error("[calls] updateCallFiche", err);
    return { ok: false, error: "Enregistrement impossible, réessaie." };
  }
}

export type ClientHistoryKind = "phone" | "calendar" | "file" | "receipt" | "card";
export type ClientHistoryItem = { kind: ClientHistoryKind; t: string; d: string; at: string };

function sameText(a: unknown, b: string): boolean {
  return ficheKey(String(a ?? "")) === ficheKey(b);
}

function digits(v: unknown): string {
  const d = String(v ?? "").replace(/\D/g, "");
  return d.length >= 9 ? d.slice(-9) : "";
}

function shortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/Paris",
  });
}

function euros(v: unknown): string {
  const n = Number(v);
  return Number.isFinite(n)
    ? `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
    : "";
}

/**
 * Historique réel d'un client (appels, RDV, devis, factures, chantiers), du plus
 * récent au plus ancien. Rapprochement par nom normalisé ou par numéro (9 derniers chiffres).
 */
export async function fetchClientHistory(input: {
  name: string;
  phone?: string;
}): Promise<{ ok: true; items: ClientHistoryItem[] } | { ok: false; error: string }> {
  const user = await getAuthUser();
  if (!user) return { ok: false, error: "Connecte-toi pour voir l'historique." };
  const name = input.name.trim();
  const tel = digits(input.phone);
  if (!ficheKey(name) && !tel) return { ok: true, items: [] };
  const match = (n: unknown, p: unknown) =>
    (!!ficheKey(name) && sameText(n, name)) || (!!tel && digits(p) === tel);
  try {
    const [calls, rdvs, devis, factures, chantiers] = await Promise.all([
      supabase.from("calls").select("id, nom_client, telephone_client, motif, created_at, source").eq("artisan_id", user.id).order("created_at", { ascending: false }).limit(300),
      supabase.from("appointments").select("id, client, telephone_client, title, start, status").eq("artisan_id", user.id).order("start", { ascending: false }).limit(300),
      supabase.from("devis").select("id, numero, objet, client_nom, client_telephone, total_ttc, created_at").eq("artisan_id", user.id).order("created_at", { ascending: false }).limit(300),
      supabase.from("factures").select("id, numero, objet, client_nom, total_ttc, created_at").eq("artisan_id", user.id).order("created_at", { ascending: false }).limit(300),
      supabase.from("chantiers").select("id, title, client_nom, client_telephone, created_at").eq("artisan_id", user.id).order("created_at", { ascending: false }).limit(300),
    ]);
    const firstError = [calls, rdvs, devis, factures, chantiers].find((r) => r.error);
    if (firstError?.error) {
      console.error("[calls] fetchClientHistory", firstError.error.message);
      return { ok: false, error: "Historique indisponible, réessaie." };
    }
    type R = Record<string, unknown>;
    const items: ClientHistoryItem[] = [];
    for (const r of (calls.data ?? []) as R[]) {
      if (isQuickNoteSource(r.source as string)) continue;
      if (!match(r.nom_client, r.telephone_client)) continue;
      const at = String(r.created_at ?? "");
      items.push({ kind: "phone", t: displayMotif(r.motif as string) || "Appel", d: shortDate(at), at });
    }
    for (const r of (rdvs.data ?? []) as R[]) {
      if (r.status === "annule" || !match(r.client, r.telephone_client)) continue;
      const at = String(r.start ?? "");
      items.push({ kind: "calendar", t: String(r.title || "Rendez-vous"), d: shortDate(at), at });
    }
    for (const r of (devis.data ?? []) as R[]) {
      if (!match(r.client_nom, r.client_telephone)) continue;
      const at = String(r.created_at ?? "");
      const label = [`Devis ${r.numero ?? ""}`.trim(), euros(r.total_ttc)].filter(Boolean).join(" · ");
      items.push({ kind: "file", t: label, d: [String(r.objet ?? "").trim(), shortDate(at)].filter(Boolean).join(" · "), at });
    }
    for (const r of (factures.data ?? []) as R[]) {
      if (!match(r.client_nom, null)) continue;
      const at = String(r.created_at ?? "");
      const label = [`Facture ${r.numero ?? ""}`.trim(), euros(r.total_ttc)].filter(Boolean).join(" · ");
      items.push({ kind: "receipt", t: label, d: [String(r.objet ?? "").trim(), shortDate(at)].filter(Boolean).join(" · "), at });
    }
    for (const r of (chantiers.data ?? []) as R[]) {
      if (!match(r.client_nom, r.client_telephone)) continue;
      const at = String(r.created_at ?? "");
      items.push({ kind: "card", t: `Chantier · ${String(r.title || "Chantier")}`, d: shortDate(at), at });
    }
    items.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
    return { ok: true, items };
  } catch (err) {
    console.error("[calls] fetchClientHistory", err);
    return { ok: false, error: "Historique indisponible, réessaie." };
  }
}

function applyCallListRow(mapped: CallListRow): void {
  setCachedCalls(
    [mapped, ...cachedCalls.filter((c) => c.id !== mapped.id)].slice(0, 100),
  );
}

/**
 * Temps réel. INSERT : nouvel appel en tête. UPDATE : l'appel garde sa place.
 * Sans `onUpdate`, la mise à jour n'est transmise à `onInsert` (qui place en tête)
 * que si l'appel est déjà le premier de la liste ou n'y figure pas encore.
 */
export function subscribeCallsInserts(
  onInsert: (call: CallListRow) => void,
  onUpdate?: (call: CallListRow) => void,
): () => void {
  const onRow = (row: CallDbRow, eventType: "INSERT" | "UPDATE") => {
    if (!row?.id) return;
    void getAuthUser().then((user) => {
      if (!user) return;
      if (row.artisan_id && row.artisan_id !== user.id) return;
      if (isQuickNoteSource(row.source)) return;
      const mapped = mapCallRow(row);
      if (eventType === "UPDATE") {
        const index = cachedCalls.findIndex((c) => c.id === mapped.id);
        if (index >= 0) {
          setCachedCalls(mergeCallRowInPlace(cachedCalls, mapped));
          if (onUpdate) onUpdate(mapped);
          else if (index === 0) onInsert(mapped);
          return;
        }
      }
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
        onRow(payload.new as CallDbRow, "INSERT");
      },
    )
    .on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "calls" },
      (payload) => {
        onRow(payload.new as CallDbRow, "UPDATE");
      },
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
if (typeof window !== "undefined") {
  // AD-56 · changement de compte / déconnexion : le cache synchrone ne doit jamais servir un autre compte.
  supabase.auth.onAuthStateChange((_event, session) => {
    if (!session || session.user.id !== callsPrimedUid) {
      if (callsPrimedUid) cachedCalls = [];
      callsPrimedUid = "";
    }
  });
}
