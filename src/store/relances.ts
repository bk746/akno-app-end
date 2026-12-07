import { formatFactureAmountTtc } from "./factures";
import { getAuthUser, supabase } from "../lib/supabase";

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
};

export type RelanceHistoryEntry = {
  label: string;
  date: string;
};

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

let relanceCache: Relance[] = [];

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
  return d.toLocaleDateString("en-CA", { timeZone: "Europe/Paris" });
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
  return d.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    timeZone: "Europe/Paris",
  });
}

function bucketForRow(row: RelanceDbRow): RelanceBucket {
  const statut = (row.statut || "").toLowerCase();
  if (statut === "env" || row.sent_at) return "envoyee";
  const sched = row.scheduled_for;
  if (sched && parisYmd(new Date(sched)) === parisYmd()) return "aujourdhui";
  return "programmee";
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

function buildDetail(base: Relance): RelanceDetail {
  const linked =
    base.docKind === "impaye"
      ? `Facture ${base.documentNumber}`
      : `Devis ${base.documentNumber}`;
  return {
    ...base,
    statusHeader: statusHeader(base.bucket),
    linkedLabel: linked,
    channelLabel: "—",
    nextRelanceLabel: base.bucket === "envoyee" ? "—" : base.rightLine,
    messagePreview: "",
    sentHistory: [],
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

  const rows = (data as RelanceDbRow[] | null) ?? [];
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
      .select("id, numero, total_ttc, acompte_deduit")
      .in("id", factureIds);
    for (const f of factureRows || []) {
      factureMap.set(String(f.id), {
        numero: String(f.numero || "—"),
        ttc: Number(f.total_ttc || 0) - Number(f.acompte_deduit || 0),
      });
    }
  }

  const mapped = rows
    .map((row): Relance | null => {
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
        rightLine: rightIso ? shortFrDate(rightIso) : "—",
        rightAccentBlue: bucket === "aujourdhui",
      };
    })
    .filter((r): r is Relance => r != null);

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
  return mapped;
}