import { formatFactureAmountTtc, getFactureCurrency } from "./factures";
import { getDevisCurrency } from "./devis";
import type { DocCurrency } from "../lib/currency";
import { getAuthUser, supabase } from "../lib/supabase";
import { isCreatedAfterUnreadBaseline } from "../lib/facturationUnread";
import { peekSessionUserId } from "../lib/sessionUser";
import { fmtDate } from "../lib/intlCache";

export type RelanceBucket = "aujourdhui" | "programmee" | "envoyee";

export type RelanceDocKind = "impaye" | "devis";

export type RelanceChannel = "sms" | "email";

export type Relance = {
  id: string;
  clientName: string;
  initials: string;
  amountTtc: number;
  bucket: RelanceBucket;
  docKind: RelanceDocKind;
  /** F-2026-032 ou D-2026-046 */
  documentNumber: string;
  relanceIndex: number;
  relanceTotal: number;
  /** Colonne droite : Auj. · date prévue · date d'envoi */
  rightLine: string;
  rightAccentBlue?: boolean;
  /** Document relancé (pour « Envoyer maintenant » / « Pause »). */
  devisId?: string | null;
  factureId?: string | null;
  canal?: string;
  /** « À valider » pour une relance d'impayé préparée. */
  dateLabel?: string;
  /** ISO — indicateur « Nouveau » (création / planification). */
  createdAt?: string;
};

export type RelanceHistoryEntry = {
  label: string;
  date: string;
};

type RelanceInternal = { scheduledTs?: number; sentTs?: number };

export type RelanceDetail = Relance & {
  statusHeader: string;
  linkedLabel: string;
  channelLabel: string;
  nextRelanceLabel: string;
  messagePreview: string;
  sentHistory: readonly RelanceHistoryEntry[];
};

export const RELANCE_BUCKET_COLOR: Record<RelanceBucket, string> = {
  aujourdhui: "#007AFF",
  programmee: "#8E8E93",
  envoyee: "#34C759",
};

function kindListLabel(kind: RelanceDocKind): string {
  return kind === "impaye" ? "Impayé" : "Devis";
}

export function relanceSubtitle(r: Relance): string {
  return `${kindListLabel(r.docKind)} · ${r.documentNumber} · Relance ${r.relanceIndex}/${r.relanceTotal}`;
}

export { formatFactureAmountTtc as formatRelanceAmount };

/** AD-110 · Monnaie du document relancé (facture, sinon devis ; euro par défaut). */
export function relanceCurrency(r: Pick<Relance, "devisId" | "factureId">): DocCurrency {
  return r.factureId ? getFactureCurrency(r.factureId) : getDevisCurrency(r.devisId);
}

type RelanceDbRow = {
  id: string;
  client: string | null;
  type: string | null;
  canal: string | null;
  statut: string | null;
  scheduled_for: string | null;
  sent_at: string | null;
  devis_id: string | null;
  facture_id: string | null;
  date_label: string | null;
};

export const NEW_RELANCE_DRAFT_ID = "new";

let relanceCache: (Relance & RelanceInternal)[] = [];
/** AD-56 · compte pour lequel relanceCache reflète un chargement complet. */
let relancesPrimedUid = "";

const RELANCE_SEEN_STORAGE_PREFIX = "akno.relance.seen.v1:";

function relanceSeenAccountUid(): string {
  return relancesPrimedUid || peekSessionUserId();
}

function readRelanceSeenLocal(): Record<string, string> {
  const uid = relanceSeenAccountUid();
  if (!uid) return {};
  try {
    const raw = globalThis.localStorage?.getItem(RELANCE_SEEN_STORAGE_PREFIX + uid);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [id, seenAt] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof seenAt === "string") out[id] = seenAt;
    }
    return out;
  } catch {
    return {};
  }
}

function relanceSeenLocal(id: string): string | undefined {
  return readRelanceSeenLocal()[id];
}

function saveRelanceSeenLocal(id: string, seenAt: string): void {
  const uid = relanceSeenAccountUid();
  if (!uid) return;
  try {
    const map = readRelanceSeenLocal();
    map[id] = seenAt;
    globalThis.localStorage?.setItem(
      RELANCE_SEEN_STORAGE_PREFIX + uid,
      JSON.stringify(map),
    );
  } catch {
    /* ignore */
  }
}

const RELANCE_SEEN_AT = new Map<string, string>();

export function isRelanceUnread(id: string): boolean {
  if (id === NEW_RELANCE_DRAFT_ID) return false;
  const base = getRelanceById(id);
  if (!base?.createdAt || RELANCE_SEEN_AT.get(id) || relanceSeenLocal(id)) return false;
  return isCreatedAfterUnreadBaseline(base.createdAt);
}

export function markRelanceSeen(id: string): boolean {
  if (id === NEW_RELANCE_DRAFT_ID) return false;
  if (RELANCE_SEEN_AT.has(id) || relanceSeenLocal(id)) return false;
  const seenAt = new Date().toISOString();
  RELANCE_SEEN_AT.set(id, seenAt);
  saveRelanceSeenLocal(id, seenAt);
  return true;
}

export function seedMarkRelanceSeen(id: string): void {
  if (RELANCE_SEEN_AT.has(id) || relanceSeenLocal(id)) return;
  const seenAt = new Date().toISOString();
  RELANCE_SEEN_AT.set(id, seenAt);
  saveRelanceSeenLocal(id, seenAt);
}

/** AD-56 · relances déjà chargées pour ce compte (sans brouillon), lecture synchrone ; null = jamais chargées. */
export function peekRelancesCache(userId: string): Relance[] | null {
  if (!userId || relancesPrimedUid !== userId) return null;
  return relanceCache.filter((r) => r.id !== NEW_RELANCE_DRAFT_ID);
}

function emptyRelanceDraft(): Relance {
  return {
    id: NEW_RELANCE_DRAFT_ID,
    clientName: "Nouvelle relance",
    initials: "?",
    amountTtc: 0,
    bucket: "programmee",
    docKind: "impaye",
    documentNumber: "—",
    relanceIndex: 1,
    relanceTotal: 1,
    rightLine: "—",
  };
}

/** Brouillon local pour le formulaire « Nouvelle relance » (id fixe `new`). */
export function ensureNewRelanceDraft(): RelanceDetail {
  const existing = relanceCache.find((r) => r.id === NEW_RELANCE_DRAFT_ID);
  if (existing) return buildDetail(existing);
  const draft = emptyRelanceDraft();
  relanceCache = [draft, ...relanceCache];
  return buildDetail(draft);
}

function parisYmd(d = new Date()): string {
  return fmtDate(d, "en-CA", { timeZone: "Europe/Paris" });
}

function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || "?";
}

function shortFrDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const today = parisYmd();
  const day = parisYmd(d);
  if (day === today) return "Auj.";
  return fmtDate(d, "fr-FR", {
    day: "numeric",
    month: "short",
    timeZone: "Europe/Paris",
  });
}

function bucketForRow(row: RelanceDbRow): RelanceBucket {
  const statut = (row.statut || "").toLowerCase();
  if (statut === "env" || row.sent_at) return "envoyee";
  if (row.date_label === "À valider") return "aujourdhui";
  const sched = row.scheduled_for;
  // Prévue aujourd'hui ou en retard (ex. offre suspendue) : à traiter aujourd'hui.
  if (sched && parisYmd(new Date(sched)) <= parisYmd()) return "aujourdhui";
  return "programmee";
}

/** Relances arrêtées (devis signé/refusé, facture réglée, pause) : elles ne partiront plus, on ne les affiche pas. */
function isLiveRow(row: RelanceDbRow): boolean {
  const statut = (row.statut || "").toLowerCase();
  return statut === "prog" || statut === "env" || Boolean(row.sent_at);
}

function docKindForRow(row: RelanceDbRow): RelanceDocKind {
  if (row.facture_id) return "impaye";
  return "devis";
}

function statusHeader(bucket: RelanceBucket): string {
  if (bucket === "aujourdhui") return "Prévue aujourd'hui";
  if (bucket === "envoyee") return "Envoyée";
  return "Programmée";
}

function relancesOfSameDoc(base: Relance): (Relance & RelanceInternal)[] {
  return relanceCache.filter(
    (r) =>
      r.id !== NEW_RELANCE_DRAFT_ID &&
      ((base.devisId && r.devisId === base.devisId) ||
        (base.factureId && r.factureId === base.factureId)),
  );
}

function firstName(name: string): string {
  const n = name.trim();
  return n && n !== "Client" ? ` ${n}` : "";
}

/** Aperçu fidèle au message réellement envoyé (vouvoiement, mêmes formules que le serveur). */
function messagePreviewFor(base: Relance): string {
  if (base.id === NEW_RELANCE_DRAFT_ID) return "";
  const who = firstName(base.clientName);
  if (base.docKind === "impaye") {
    return `Bonjour${who}, sauf erreur de notre part, la facture n° ${base.documentNumber} d'un montant de ${formatFactureAmountTtc(base.amountTtc, relanceCurrency(base))} TTC reste à régler. Si le paiement a été effectué entre-temps, merci de ne pas tenir compte de ce message.`;
  }
  return `Bonjour${who}, nous nous permettons de revenir vers vous au sujet du devis n° ${base.documentNumber}. Avez-vous pu le consulter ? Vous pouvez le signer en ligne en quelques secondes.`;
}

function buildDetail(base: Relance): RelanceDetail {
  const linked =
    base.docKind === "impaye"
      ? `Facture ${base.documentNumber}`
      : `Devis ${base.documentNumber}`;
  const group = relancesOfSameDoc(base);
  const next = group
    .filter((r) => r.bucket !== "envoyee")
    .sort((a, b) => (a.scheduledTs ?? 0) - (b.scheduledTs ?? 0))[0];
  const sent = group
    .filter((r) => r.bucket === "envoyee")
    .sort((a, b) => (a.sentTs ?? 0) - (b.sentTs ?? 0));
  return {
    ...base,
    statusHeader:
      base.dateLabel === "À valider" && base.bucket !== "envoyee"
        ? "À valider"
        : statusHeader(base.bucket),
    linkedLabel: linked,
    channelLabel: base.canal?.trim() || "E-mail",
    nextRelanceLabel: next
      ? next.dateLabel === "À valider"
        ? "À valider"
        : next.rightLine
      : "Aucune",
    messagePreview: messagePreviewFor(base),
    sentHistory: sent.map((r, i) => ({
      label: `Relance ${i + 1} · ${r.canal?.trim() || "E-mail"}`,
      date: r.rightLine,
    })),
  };
}

function relanceCounts(rows: RelanceDbRow[]): Map<string, { index: number; total: number }> {
  const groups = new Map<string, RelanceDbRow[]>();
  for (const row of rows) {
    const key = row.devis_id
      ? `d:${row.devis_id}`
      : row.facture_id
        ? `f:${row.facture_id}`
        : `r:${row.id}`;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  const out = new Map<string, { index: number; total: number }>();
  for (const [, list] of groups) {
    const sorted = [...list].sort((a, b) => {
      const ta = Date.parse(a.sent_at || a.scheduled_for || "");
      const tb = Date.parse(b.sent_at || b.scheduled_for || "");
      return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
    });
    const total = sorted.length;
    sorted.forEach((row, i) => {
      out.set(row.id, { index: i + 1, total });
    });
  }
  return out;
}

export function getRelanceById(id: string): Relance | undefined {
  return relanceCache.find((r) => r.id === id);
}

export function getRelanceDetail(id: string): RelanceDetail | undefined {
  if (id === NEW_RELANCE_DRAFT_ID) {
    return ensureNewRelanceDraft();
  }
  const base = getRelanceById(id);
  if (!base) return undefined;
  return buildDetail(base);
}

export async function fetchRelancesForArtisan(): Promise<Relance[]> {
  const user = await getAuthUser();
  if (!user) {
    relanceCache = [];
    relancesPrimedUid = "";
    return [];
  }
  const { data, error } = await supabase
    .from("relances")
    .select(
      "id, client, type, canal, statut, scheduled_for, sent_at, devis_id, facture_id, date_label",
    )
    .eq("artisan_id", user.id)
    .order("scheduled_for", { ascending: false, nullsFirst: false });

  if (error) {
    console.warn("[relances] fetch", error.message);
    relanceCache = [];
    return [];
  }

  const rows = ((data as RelanceDbRow[] | null) ?? []).filter(isLiveRow);
  const counts = relanceCounts(rows);

  const devisIds = [
    ...new Set(rows.map((r) => r.devis_id).filter(Boolean) as string[]),
  ];
  const factureIds = [
    ...new Set(rows.map((r) => r.facture_id).filter(Boolean) as string[]),
  ];

  const devisMap = new Map<string, { numero: string; ttc: number }>();
  const factureMap = new Map<string, { numero: string; ttc: number }>();

  if (devisIds.length) {
    const { data: devisRows } = await supabase
      .from("devis")
      .select("id, numero, total_ttc")
      .in("id", devisIds);
    for (const d of devisRows || []) {
      devisMap.set(String(d.id), {
        numero: String(d.numero || "—"),
        ttc: Number(d.total_ttc || 0),
      });
    }
  }
  if (factureIds.length) {
    const { data: factureRows } = await supabase
      .from("factures")
      .select("id, numero, statut, total_ttc, acompte_deduit, retenue_garantie_pct")
      .in("id", factureIds);
    /* Avoirs émis sur ces factures : déduits du montant dû (comme /payer et l'e-mail de relance). */
    const { data: avoirRows } = await supabase
      .from("factures")
      .select("facture_origine_id, total_ttc")
      .eq("type", "avoir")
      .not("numero", "is", null)
      .in("facture_origine_id", factureIds);
    const credited = new Map<string, number>();
    for (const a of avoirRows || []) {
      const key = String(a.facture_origine_id);
      credited.set(key, (credited.get(key) || 0) + Math.abs(Number(a.total_ttc || 0)));
    }
    for (const f of factureRows || []) {
      const ttc = Number(f.total_ttc || 0);
      const retenue =
        Math.round(ttc * (Number(f.retenue_garantie_pct) || 0)) / 100;
      const due = Math.round((ttc - Number(f.acompte_deduit || 0) - retenue - (credited.get(String(f.id)) || 0)) * 100) / 100;
      factureMap.set(String(f.id), {
        numero: String(f.numero || "—"),
        // Montant réellement dû : acompte, retenue de garantie et avoirs déduits ; 0 si la facture est annulée.
        ttc: f.statut === "annulee" ? 0 : Math.max(0, due),
      });
    }
  }

  const mapped = rows
    .map((row): (Relance & RelanceInternal) | null => {
      const bucket = bucketForRow(row);
      const docKind = docKindForRow(row);
      const doc =
        row.devis_id != null
          ? devisMap.get(String(row.devis_id))
          : row.facture_id != null
            ? factureMap.get(String(row.facture_id))
            : undefined;
      const count = counts.get(row.id) ?? { index: 1, total: 1 };
      const clientName = (row.client || "Client").trim() || "Client";
      const rightIso = row.sent_at || row.scheduled_for || "";
      return {
        id: row.id,
        clientName,
        initials: initialsFromName(clientName),
        amountTtc: doc?.ttc ?? 0,
        bucket,
        docKind,
        documentNumber: doc?.numero ?? "—",
        relanceIndex: count.index,
        relanceTotal: count.total,
        rightLine:
          bucket !== "envoyee" && row.date_label === "À valider"
            ? "À valider"
            : rightIso
              ? shortFrDate(rightIso)
              : "—",
        rightAccentBlue: bucket === "aujourdhui",
        devisId: row.devis_id,
        factureId: row.facture_id,
        canal: row.canal ?? undefined,
        dateLabel: row.date_label ?? undefined,
        createdAt:
          row.sent_at ||
          row.scheduled_for ||
          new Date().toISOString(),
        scheduledTs: Date.parse(row.scheduled_for || "") || 0,
        sentTs: Date.parse(row.sent_at || "") || 0,
      };
    })
    .filter((r): r is Relance & RelanceInternal => r != null);

  const rowTs = (row: RelanceDbRow) => {
    const iso = row.sent_at || row.scheduled_for || "";
    const t = Date.parse(iso);
    return Number.isFinite(t) ? t : 0;
  };
  const tsById = new Map(rows.map((row) => [row.id, rowTs(row)]));

  mapped.sort((a, b) => {
    const order = { aujourdhui: 0, programmee: 1, envoyee: 2 } as const;
    const bo = order[a.bucket] - order[b.bucket];
    if (bo !== 0) return bo;
    return (tsById.get(b.id) ?? 0) - (tsById.get(a.id) ?? 0);
  });

  relanceCache = mapped;
  relancesPrimedUid = user.id;
  return mapped;
}