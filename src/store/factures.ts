import {
  allocateNextDocumentNumber,
  seedNumerotationFromExisting,
} from "../lib/numerotation";
import { supabase } from "../lib/supabase";
import { CO, docSiteAddress, type DDoc } from "../lib/devisDoc";
import { normalizeFactureNature, type FactureNature } from "../lib/conformite";
import { api } from "../lib/accountApi";
import { lastKnownFxRates } from "../lib/fx";
import { cleanSiren, clientProProblem } from "../lib/clientPro";
import { docTotals, remiseLinesFor, r2 } from "../lib/docCalc";
import {
  clientSnapshotForName,
  getClientSnapshotByContactId,
  computeRetenueGarantieAmount,
  clampRetenueRatePercent,
  formatClientSnapshotAddress,
  resolveContactIdByName,
  resolveDocumentClientContactId,
  type DevisClientSnapshot,
  type DocumentBillingOptions,
  getDevisDetail,
  getDevisCurrency,
  getDevisNouveauDocSeed,
  markDevisInvoiced,
  recordDevisFactureCreated,
  syncDevisFactureLinks,
} from "./devis";
import { isCreatedAfterUnreadBaseline } from "../lib/facturationUnread";
import { fmtDate, fmtTime } from "../lib/intlCache";
import { peekSessionUserId } from "../lib/sessionUser";
import {
  DEFAULT_DOC_CURRENCY,
  formatCurrencyTotals,
  normalizeDocCurrency,
  withDocCurrency,
  type DocCurrency,
} from "../lib/currency";

export type FactureStatus = "en_retard" | "a_encaisser" | "payee";

export type FactureType = "acompte" | "situation" | "solde" | "avoir";

export type Facture = {
  id: string;
  number: string;
  clientName: string;
  initials: string;
  amountTtc: number;
  status: FactureStatus;
  factureType: FactureType;
  typeLabel: string;
  devisNumber: string;
  /** Texte à droite sur la 2ᵉ ligne de la liste */
  dateLine: string;
};

export type FactureLine = {
  designation: string;
  quantity: number;
  unitPriceHt: number;
  /** Taux de TVA réel de la ligne (absent seulement sur d'anciennes données). */
  tvaRate?: number;
  unite?: string;
};

export type FactureHistoryKind =
  | "emise"
  | "envoyee"
  | "ouverte"
  | "relancee"
  | "payee";

export type FactureHistoryEntry = {
  kind: FactureHistoryKind;
  label: string;
  date: string;
};

export type FactureSituationLine = {
  lineId: string;
  designation: string;
  lineHt: number;
  cumulativePercent: number;
  tvaRate: number;
};

/** Données d’une facture de situation liée à un devis. */
export type FactureSituationData = {
  devisId: string;
  situationNumber: number;
  lines: readonly FactureSituationLine[];
  cumulativeHt: number;
  alreadyInvoicedHt: number;
  situationHt: number;
  situationTva: number;
  situationTtc: number;
};

export type FactureDetail = Facture & {
  statusHeader: string;
  issuedAt: string;
  dueAt: string;
  paidAt: string | null;
  chantierName: string | null;
  paymentMode: string;
  lines: readonly FactureLine[];
  totalHt: number;
  tva: number;
  alreadyPaid: number;
  remainingToPay: number;
  history: readonly FactureHistoryEntry[];
  sourceDevisId?: string;
  situation?: FactureSituationData;
  linkedAvoirId?: string;
  avoir?: FactureAvoirData;
  billingOptions?: DocumentBillingOptions;
  retenueGarantie?: FactureRetenueGarantieState;
  client?: DevisClientSnapshot;
  draftForm?: FactureDraftFormData;
  /** Taux appliqué aux lignes d'anciennes factures sans taux enregistré. */
  fallbackTvaRate?: number;
  /** Adresse du chantier enregistrée sur la facture. */
  adresseChantier?: string | null;
  /** Nature de l'opération (factures.nature) : prestation de services, livraison de biens ou mixte. */
  nature?: FactureNature;
  /** ISO 8601 — indicateur « nouveau ». */
  createdAt?: string;
  /** ISO 8601 — première ouverture de fiche. */
  seenAt?: string;
  /** AD-110 · Monnaie résolue (la sienne, sinon facture d'origine ou devis ; euro par défaut). */
  currency?: DocCurrency;
  /** AD-110 · Hors euro : TVA en euros figée à l'émission (lignes > meta.m.akno.fxEmission). */
  fxEmission?: FactureFxEmission;
};

export type FactureFxEmission = { currency: DocCurrency; rate: number; date: string; tvaEur: number; source: string };

function parseFxEmission(raw: unknown): FactureFxEmission | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  const rate = Number(o.rate);
  const tvaEur = Number(o.tvaEur);
  if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(tvaEur) || typeof o.date !== "string") return undefined;
  return { currency: normalizeDocCurrency(o.currency), rate, date: o.date, tvaEur, source: String(o.source ?? "") };
}

export type FactureRetenueGarantieState = {
  ratePercent: number;
  amount: number;
  releaseDateLabel: string;
  released: boolean;
  releaseFactureId?: string;
};

export type FactureAvoirData = {
  sourceFactureId: string;
  sourceFactureNumber: string;
  motif?: string;
  isTotal: boolean;
  totalHt: number;
  tva: number;
  totalTtc: number;
};

/** Libellé statut liste historique pour les avoirs. */
export const FACTURE_AVOIR_STATUS_LABEL = "Avoir";
export const FACTURE_AVOIR_STATUS_COLOR = "#8e8e93";

export const FACTURE_STATUS_LABEL: Record<FactureStatus, string> = {
  en_retard: "En retard",
  a_encaisser: "À encaisser",
  payee: "Payée",
};

export const FACTURE_STATUS_COLOR: Record<FactureStatus, string> = {
  en_retard: "#FF3B30",
  a_encaisser: "#FF9500",
  payee: "#34C759",
};

/** Autoliquidation ou franchise en base (293 B) : TVA à 0 sur tout le document. */
function factureZeroTva(billing: DocumentBillingOptions | undefined): boolean {
  return billing?.autoliquidationTva === true || CO.tvaNA === true;
}

/** Totaux exacts d'une facture (même calcul que la base et le PDF). */
function factureCalc(
  lines: readonly { quantity: number; unitPriceHt: number; tvaRate?: number }[],
  remise: { mode: FactureRemiseMode; value: number } | undefined,
  billing: DocumentBillingOptions | undefined,
  fallbackRate = 20,
) {
  return docTotals(
    lines.map((l) => ({ q: l.quantity, pu: l.unitPriceHt, tv: l.tvaRate ?? fallbackRate })),
    {
      remise,
      zeroTva: factureZeroTva(billing),
      retenuePct: billing?.retenueGarantieEnabled ? clampRetenueRatePercent(billing.retenueGarantieRatePercent) : 0,
    },
  );
}

const FACTURE_ISSUED_MONTH: Record<string, number> = {
  janv: 0,
  jan: 0,
  janvier: 0,
  "févr": 1,
  fev: 1,
  fév: 1,
  février: 1,
  mars: 2,
  mar: 2,
  avr: 3,
  avril: 3,
  mai: 4,
  juin: 5,
  juil: 6,
  juillet: 6,
  août: 7,
  aout: 7,
  sept: 8,
  septembre: 8,
  oct: 9,
  octobre: 9,
  nov: 10,
  novembre: 10,
  déc: 11,
  dec: 11,
  décembre: 11,
  decembre: 11,
};

function parseFactureIssuedAtMs(issuedAt: string): number {
  const m = issuedAt
    .trim()
    .match(/^(\d{1,2})\s+([a-zàâéèêëîïôùûüç.]+)\s*(\d{4})?$/i);
  if (!m) return 0;
  const day = Number.parseInt(m[1]!, 10);
  const monthKey = m[2]!.toLowerCase().replace(/\./g, "");
  const month = FACTURE_ISSUED_MONTH[monthKey];
  if (month === undefined) return 0;
  const year = m[3] ? Number.parseInt(m[3], 10) : new Date().getFullYear();
  const date = new Date(year, month, day);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

const FACTURE_SEEN_STORAGE_PREFIX = "akno.facture.seen.v1:";
let factureSeenUid = "";

function factureSeenAccountUid(): string {
  return factureSeenUid || peekSessionUserId();
}

function readFactureSeenLocal(): Record<string, string> {
  const uid = factureSeenAccountUid();
  if (!uid) return {};
  try {
    const raw = globalThis.localStorage?.getItem(FACTURE_SEEN_STORAGE_PREFIX + uid);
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

function factureSeenLocal(id: string): string | undefined {
  return readFactureSeenLocal()[id];
}

function saveFactureSeenLocal(id: string, seenAt: string): void {
  const uid = factureSeenAccountUid();
  if (!uid) return;
  try {
    const map = readFactureSeenLocal();
    map[id] = seenAt;
    globalThis.localStorage?.setItem(
      FACTURE_SEEN_STORAGE_PREFIX + uid,
      JSON.stringify(map),
    );
  } catch {
    /* ignore */
  }
}

type FactureRuntimePatch = {
  seenAt?: string;
  createdAt?: string;
};

const FACTURE_RUNTIME: Record<string, FactureRuntimePatch> = {};

export function getFactureDetail(id: string): FactureDetail | undefined {
  const base =
    USER_FACTURES.find((f) => f.id === id);
  const extra = USER_FACTURE_EXTRA[id];
  if (!base || !extra) return undefined;
  const patch = FACTURE_ORIGIN_PATCHES[id];
  const runtime = FACTURE_RUNTIME[id];
  const safeLines = Array.isArray(extra.lines) ? extra.lines : [];
  /* Totaux recalculés depuis les lignes (taux réels, remise, autoliquidation), jamais depuis un TTC arrondi. */
  const calc = factureCalc(
    safeLines,
    extra.draftForm?.remise,
    extra.draftForm?.billingOptions,
    extra.fallbackTvaRate ?? 20,
  );
  const totalHt = calc.ht;
  const tva = calc.tva;
  const client =
    extra.client ??
    (extra.sourceDevisId
      ? getDevisDetail(extra.sourceDevisId)?.client
      : undefined) ??
    clientSnapshotForName(base.clientName);

  return {
    ...base,
    ...extra,
    lines: safeLines,
    statusHeader: patch?.statusHeader ?? extra.statusHeader,
    remainingToPay: patch?.remainingToPay ?? extra.remainingToPay,
    linkedAvoirId:
      patch?.linkedAvoirId ??
      extra.linkedAvoirId ??
      (patch?.linkedAvoirIds ?? extra.linkedAvoirIds)?.at(-1),
    billingOptions: extra.draftForm?.billingOptions,
    retenueGarantie: extra.retenueGarantie,
    client,
    draftForm: extra.draftForm,
    nature: extra.draftForm?.nature ?? extra.nature ?? "services",
    totalHt,
    tva,
    createdAt: runtime?.createdAt ?? extra.createdAt,
    seenAt: runtime?.seenAt ?? extra.seenAt,
    currency: getFactureCurrency(id),
  };
}

export function factureEmissionSortMs(id: string): number {
  const detail = getFactureDetail(id);
  if (!detail?.issuedAt) return 0;
  return parseFactureIssuedAtMs(detail.issuedAt);
}

export function factureEmissionShortLabel(id: string): string {
  const detail = getFactureDetail(id);
  const base = USER_FACTURES.find((f) => f.id === id);
  if (detail?.issuedAt) {
    return String(detail.issuedAt)
      .replace(/\s+\d{4}$/, ".")
      .replace(/\s*\.\s*$/, ".")
      .trim();
  }
  if (!base) return "";
  const dateLine = dbText(base.dateLine, "—");
  if (base.status === "payee") {
    return dateLine.replace(/^payée le\s+/i, "").trim();
  }
  return dateLine;
}

export function getRecentFacturesAndAvoirs(limit = 5): readonly Facture[] {
  return [...getAllFactures()]
    .sort((a, b) => factureEmissionSortMs(b.id) - factureEmissionSortMs(a.id))
    .slice(0, limit);
}

export function isFactureUnread(id: string): boolean {
  const detail = getFactureDetail(id);
  if (!detail?.createdAt || detail.seenAt || factureSeenLocal(id)) return false;
  return isCreatedAfterUnreadBaseline(detail.createdAt);
}

/** Marque la facture comme vue à la première ouverture de fiche. */
export function markFactureSeen(id: string): boolean {
  const detail = getFactureDetail(id);
  if (!detail || detail.seenAt) return false;
  const seenAt = new Date().toISOString();
  FACTURE_RUNTIME[id] = { ...(FACTURE_RUNTIME[id] ?? {}), seenAt };
  if (USER_FACTURE_EXTRA[id]) {
    USER_FACTURE_EXTRA[id] = { ...USER_FACTURE_EXTRA[id]!, seenAt };
  }
  saveFactureSeenLocal(id, seenAt);
  return true;
}

export function seedMarkFactureSeen(id: string): void {
  if (factureSeenLocal(id) || getFactureDetail(id)?.seenAt) return;
  const seenAt = new Date().toISOString();
  FACTURE_RUNTIME[id] = { ...(FACTURE_RUNTIME[id] ?? {}), seenAt };
  if (USER_FACTURE_EXTRA[id]) {
    USER_FACTURE_EXTRA[id] = { ...USER_FACTURE_EXTRA[id]!, seenAt };
  }
  saveFactureSeenLocal(id, seenAt);
}

export function formatFactureAmountTtc(amount: number, currency?: string | null): string {
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? "−" : "";
  const digits = Math.abs(rounded).toString();
  const spaced = digits.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return withDocCurrency(`${sign}${spaced} €`, currency);
}

/** AD-110 · Monnaie d'une facture : la sienne, sinon celle de la facture d'origine (avoir) ou du devis. */
export function getFactureCurrency(id: string | undefined | null, depth = 0): DocCurrency {
  if (!id || depth > 3) return DEFAULT_DOC_CURRENCY;
  const extra = USER_FACTURE_EXTRA[id];
  if (!extra) return DEFAULT_DOC_CURRENCY;
  if (extra.draftForm?.currency) return normalizeDocCurrency(extra.draftForm.currency);
  if (extra.avoir?.sourceFactureId) return getFactureCurrency(extra.avoir.sourceFactureId, depth + 1);
  return getDevisCurrency(extra.sourceDevisId);
}

const USER_FACTURES: Facture[] = [];
const USER_FACTURE_EXTRA: Record<
  string,
  Omit<
    FactureDetail,
    keyof Facture | "totalHt" | "tva" | "lines" | "amountTtc"
  > & {
    lines: readonly FactureLine[];
    draftForm?: FactureDraftFormData;
    sourceDevisId?: string;
    situation?: FactureSituationData;
    linkedAvoirId?: string;
    linkedAvoirIds?: string[];
    avoir?: FactureAvoirData;
    retenueGarantie?: FactureRetenueGarantieState;
  }
> = {};

const FACTURE_ORIGIN_PATCHES: Record<
  string,
  {
    statusHeader?: string;
    remainingToPay?: number;
    linkedAvoirId?: string;
    linkedAvoirIds?: string[];
  }
> = {};

let userFactureSeq = 100;

export type FactureDocKind = FactureType | "simple";

export type FactureDraftLineInput = {
  designation: string;
  quantity: number;
  unitPriceHt: number;
  tvaRate: number;
  sectionId?: string;
};

export type FactureRemiseMode = "percent" | "euro";

export type FactureLineSectionInput = {
  id: string;
  title: string;
};

export type FactureDraftTotalsInput = {
  totalHtBrut: number;
  totalHtNet: number;
  tvaByRate: Partial<Record<"20" | "10" | "5.5", number>>;
  totalTtc: number;
};

export type FactureDraftMentions = {
  paymentConditions: string;
  latePenalties: string;
  clientNote: string;
};

export type FactureEditorLineStored = {
  id: string;
  sectionId: string;
  articleId: string | null;
  designation: string;
  quantity: number;
  unitPriceHt: number;
  tvaRate: number;
  unite: string;
};

export type FacturePaymentFormStored = {
  delayId: "reception" | "15" | "30" | "45" | "45fm" | "60";
  means: {
    virement: boolean;
    cheque: boolean;
    especes: boolean;
    carte: boolean;
  };
  earlyDiscount: boolean;
};

export type FacturePenaltiesFormStored = {
  latePenalties: boolean;
  indemnity40: boolean;
};

export type FactureDocPhotoStored = {
  id: string;
  dataUrl: string;
  caption: string;
  w: number;
  h: number;
};

export type FactureEditorSnapshot = {
  editorLines: FactureEditorLineStored[];
  paymentForm?: FacturePaymentFormStored;
  penaltiesForm?: FacturePenaltiesFormStored;
  docPhotos?: FactureDocPhotoStored[];
  clientNote?: string;
};

export type DevisInvoiceMode = "acompte" | "solde";

/** @deprecated utiliser DevisInvoiceMode */
export type DevisFactureConvertKind = "acompte30" | "solde100";

export type FactureNouveauDocSeed = {
  clientName: string;
  client?: DevisClientSnapshot;
  chantierName: string | null;
  subject: string;
  docKind: FactureDocKind;
  dueAtIso: string;
  sections: FactureLineSectionInput[];
  editorLines: FactureEditorLineStored[];
  remise: { mode: FactureRemiseMode; value: number };
  paymentForm?: FacturePaymentFormStored;
  penaltiesForm?: FacturePenaltiesFormStored;
  clientNote: string;
  docPhotos: FactureDocPhotoStored[];
  sourceDevisId?: string;
  sourceDevisNumber?: string;
  billingOptions?: DocumentBillingOptions;
  nature?: FactureNature;
  /** AD-110 · Monnaie reprise du devis (absente = euro). */
  currency?: DocCurrency;
};

export type FactureDraftFormData = {
  subject: string;
  sections: FactureLineSectionInput[];
  remise: { mode: FactureRemiseMode; value: number };
  totals: FactureDraftTotalsInput;
  mentions: FactureDraftMentions;
  docKind?: FactureDocKind;
  dueAt?: string;
  editorLines?: FactureEditorLineStored[];
  paymentForm?: FacturePaymentFormStored;
  penaltiesForm?: FacturePenaltiesFormStored;
  docPhotos?: FactureDocPhotoStored[];
  billingOptions?: DocumentBillingOptions;
  nature?: FactureNature;
  /** AD-110 · Monnaie, enregistrée dans lignes > meta.m.akno.draftForm (absente = euro). */
  currency?: DocCurrency;
};

export type AddFactureDraftInput = {
  clientName: string;
  client?: DevisClientSnapshot;
  chantierName?: string | null;
  subject?: string;
  docKind: FactureDocKind;
  dueAt: string;
  lines: FactureDraftLineInput[];
  sections?: FactureLineSectionInput[];
  remise?: { mode: FactureRemiseMode; value: number };
  totals?: FactureDraftTotalsInput;
  mentions?: FactureDraftMentions;
  editorSnapshot?: FactureEditorSnapshot;
  sourceDevisId?: string;
  sourceDevisNumber?: string;
  billingOptions?: DocumentBillingOptions;
  nature?: FactureNature;
  currency?: DocCurrency;
};

function factureTypeFromKind(kind: FactureDocKind): {
  factureType: FactureType;
  typeLabel: string;
} {
  switch (kind) {
    case "acompte":
      return { factureType: "acompte", typeLabel: "Acompte" };
    case "situation":
      return { factureType: "situation", typeLabel: "Situation" };
    case "solde":
      return { factureType: "solde", typeLabel: "Solde" };
    case "simple":
      return { factureType: "acompte", typeLabel: "Facture simple" };
    case "avoir":
      return { factureType: "avoir", typeLabel: "Avoir" };
  }
}

function initialsFromClientName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0]!.charAt(0)}${parts[parts.length - 1]!.charAt(0)}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

function factureAmountTtc(lines: FactureDraftLineInput[]): number {
  const ttc = lines.reduce((acc, l) => {
    const ht = l.quantity * l.unitPriceHt;
    return acc + ht * (1 + l.tvaRate / 100);
  }, 0);
  return Math.round(ttc * 100) / 100;
}

function formatFactureDateShort(d: Date): string {
  return fmtDate(d, "fr-FR", { day: "numeric", month: "short" })
    .replace(/\.$/, "");
}

function formatFactureDateLong(d: Date): string {
  return fmtDate(d, "fr-FR", {
      day: "numeric",
      month: "short",
      year: "numeric",
    })
    .replace(/\.$/, "");
}

function formatDueFromIso(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return formatFactureDateLong(d);
}

function buildFactureDraftForm(
  input: AddFactureDraftInput,
  subject: string,
): FactureDraftFormData | undefined {
  const emptyMentions: FactureDraftMentions = {
    paymentConditions: "",
    latePenalties: "",
    clientNote: "",
  };
  return {
    subject,
    sections: input.sections ?? [],
    remise: input.remise ?? { mode: "percent", value: 0 },
    totals: input.totals ?? {
      totalHtBrut: 0,
      totalHtNet: 0,
      tvaByRate: {},
      totalTtc: 0,
    },
    mentions: input.mentions ?? emptyMentions,
    docKind: input.docKind,
    dueAt: input.dueAt,
    editorLines: input.editorSnapshot?.editorLines,
    paymentForm: input.editorSnapshot?.paymentForm,
    penaltiesForm: input.editorSnapshot?.penaltiesForm,
    docPhotos: input.editorSnapshot?.docPhotos,
    billingOptions: input.billingOptions,
    ...(input.nature ? { nature: input.nature } : {}),
    ...(input.currency && input.currency !== DEFAULT_DOC_CURRENCY
      ? { currency: input.currency }
      : {}),
  };
}

type FactureDbRow = {
  id: string;
  artisan_id: string;
  devis_id: string | null;
  numero: string | null;
  type: string;
  statut: string;
  client_nom: string | null;
  client_email: string | null;
  client_telephone: string | null;
  client_adresse: string | null;
  objet: string | null;
  lignes: unknown;
  total_ht: number | null;
  total_tva: number | null;
  total_ttc: number | null;
  date_emission: string | null;
  date_echeance: string | null;
  delai_paiement_jours: number | null;
  created_at?: string;
  envoyee_le?: string | null;
  acompte_deduit?: number | string | null;
  retenue_garantie_pct?: number | string | null;
  autoliquidation?: boolean | null;
  avancement_pct?: number | string | null;
  facture_origine_id?: string | null;
  adresse_chantier?: string | null;
  client_pro?: boolean | null;
  client_siren?: string | null;
  mode_paiement?: string | null;
  payee_le?: string | null;
  nature?: string | null;
};

const FACTURE_DB_SELECT =
  "id, artisan_id, devis_id, numero, type, statut, client_nom, client_email, client_telephone, client_adresse, objet, lignes, total_ht, total_tva, total_ttc, date_emission, date_echeance, delai_paiement_jours, created_at, envoyee_le, payee_le, acompte_deduit, retenue_garantie_pct, autoliquidation, avancement_pct, facture_origine_id, adresse_chantier, client_pro, client_siren, mode_paiement, nature";

const factureStoreListeners = new Set<() => void>();
const facturePersistErrorListeners = new Set<(message: string) => void>();
let facturesLoadGen = 0;
let facturesLoadPromise: Promise<void> | null = null;
/** AD-56 · compte dont les factures ont été chargées au moins une fois (évite « Aucune facture » pendant le 1er chargement). */
let facturesLoadedUid = "";

export function isFacturesRemoteLoaded(userId: string): boolean {
  return Boolean(userId) && facturesLoadedUid === userId;
}

function notifyFactureStore() {
  factureStoreListeners.forEach((fn) => fn());
}

/* Devis facturés · transmet au store des devis les factures liées, pour afficher « Facturé » après
   rechargement et bloquer la suppression d'un devis lié à une facture émise. */
function syncDevisLinksFromFactures(): void {
  try {
    syncDevisFactureLinks(
      USER_FACTURES.map((f) => {
        const extra = USER_FACTURE_EXTRA[f.id];
        return {
          id: f.id,
          number: f.number,
          devisId: extra?.sourceDevisId ?? null,
          sourceDevisId: extra?.sourceDevisId,
          factureType: f.factureType,
          typeLabel: f.typeLabel,
          statusHeader: extra?.statusHeader ?? "",
          situationPercents: extra?.situation?.lines?.map((l) => l.cumulativePercent),
        };
      }),
    );
  } catch (err) {
    console.error("[factures] liens devis", err);
  }
}

export function formatFactureDisplayNumber(
  number: string | null | undefined,
): string {
  const n = String(number ?? "").trim();
  return n || "Brouillon";
}

function factureHasOfficialNumero(number: string | null | undefined): boolean {
  return String(number ?? "").trim().length > 0;
}

function removeLocalFacture(factureId: string): void {
  const idx = USER_FACTURES.findIndex((f) => f.id === factureId);
  if (idx >= 0) USER_FACTURES.splice(idx, 1);
  delete USER_FACTURE_EXTRA[factureId];
  delete FACTURE_RUNTIME[factureId];
}

function reportPersistError(message: string): void {
  console.error("[factures]", message);
  facturePersistErrorListeners.forEach((fn) => fn(message));
}

export function subscribeFacturePersistErrors(
  listener: (message: string) => void,
): () => void {
  facturePersistErrorListeners.add(listener);
  return () => {
    facturePersistErrorListeners.delete(listener);
  };
}

export function subscribeUserFactures(listener: () => void): () => void {
  factureStoreListeners.add(listener);
  return () => {
    factureStoreListeners.delete(listener);
  };
}

export function ensureFacturesLoaded(): Promise<void> {
  if (!facturesLoadPromise) {
    facturesLoadPromise = loadFacturesFromSupabase().finally(() => {
      facturesLoadPromise = null;
    });
  }
  return facturesLoadPromise;
}

function paymentDelayDays(
  delayId: FacturePaymentFormStored["delayId"] | undefined,
): number {
  switch (delayId) {
    case "reception":
      return 0;
    case "15":
      return 15;
    case "45":
    case "45fm":
      return 45;
    case "60":
      return 60;
    case "30":
      return 30;
    default:
      /* Pas de choix explicite sur la facture : délai des réglages (artisans.delai_paiement_jours). */
      return CO.delai > 0 || CO.delai === 0 ? CO.delai : 30;
  }
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Lignes de l'éditeur à enregistrer : celles de la facture elle-même (jamais celles du devis d'origine). */
function canonicalEditorLines(
  factureId: string,
  input?: AddFactureDraftInput,
): FactureEditorLineStored[] {
  if (input?.editorSnapshot?.editorLines?.length) return input.editorSnapshot.editorLines;
  if (input?.lines?.length) {
    return input.lines.map((l, index) => ({
      id: `line-${factureId}-${index}`,
      sectionId: l.sectionId ?? "sec-default",
      articleId: null,
      designation: l.designation,
      quantity: l.quantity,
      unitPriceHt: l.unitPriceHt,
      tvaRate: l.tvaRate ?? 20,
      unite: "u",
    }));
  }
  const extra = USER_FACTURE_EXTRA[factureId];
  if (extra?.draftForm?.editorLines?.length) return extra.draftForm.editorLines;
  return (extra?.lines ?? []).map((l, index) => ({
    id: `line-${factureId}-${index}`,
    sectionId: "sec-default",
    articleId: null,
    designation: l.designation,
    quantity: l.quantity,
    unitPriceHt: l.unitPriceHt,
    tvaRate: l.tvaRate ?? extra?.fallbackTvaRate ?? 20,
    unite: l.unite || "u",
  }));
}

function editorLinesToStoreLines(lines: readonly FactureEditorLineStored[]): FactureLine[] {
  return lines
    .filter((l) => l.quantity > 0 && l.designation.trim())
    .map((l) => ({
      designation: l.designation.trim(),
      quantity: l.quantity,
      unitPriceHt: l.unitPriceHt,
      tvaRate: l.tvaRate ?? 20,
      unite: (l.unite || "u").trim() || "u",
    }));
}

/** JSON `lignes` complet : titres de section, lignes (taux et unités réels), remise par taux, puis la fiche (meta). */
function buildFactureLignes(factureId: string): Record<string, unknown>[] {
  const extra = USER_FACTURE_EXTRA[factureId];
  const list = USER_FACTURES.find((f) => f.id === factureId);
  if (!extra) return [];
  const form = extra.draftForm;
  const editor = (form?.editorLines ?? canonicalEditorLines(factureId)).filter(
    (l) => l.quantity > 0 && l.designation.trim(),
  );
  const titles = new Map((form?.sections ?? []).map((s) => [s.id, s.title.trim()]));
  const out: Record<string, unknown>[] = [];
  let lastSection: string | null = null;
  for (const line of editor) {
    if (line.sectionId !== lastSection) {
      const title = titles.get(line.sectionId);
      if (title) out.push({ k: "sec", l: title.slice(0, 200) });
      lastSection = line.sectionId;
    }
    out.push({
      l: line.designation.trim().slice(0, 1200),
      q: Math.round(line.quantity * 1000) / 1000,
      u: (line.unite || "u").trim().slice(0, 12) || "u",
      pu: r2(line.unitPriceHt),
      tv: line.tvaRate ?? 20,
    });
  }
  for (const rem of remiseLinesFor(
    editor.map((l) => ({ q: l.quantity, pu: l.unitPriceHt, tv: l.tvaRate ?? 20 })),
    form?.remise,
  )) {
    out.push({ ...rem });
  }
  out.push({
    k: "meta",
    m: {
      akno: {
        v: 2,
        draftForm: form,
        typeLabel: list?.typeLabel,
        chantierName: extra.chantierName ?? null,
        sourceDevisId: extra.sourceDevisId,
        situation: extra.situation,
        avoir: extra.avoir,
        retenueGarantie: extra.retenueGarantie,
        client: extra.client,
      },
    },
  });
  return out;
}

/** Adresse du chantier à enregistrer : adresse du chantier lié, sinon adresse du client. */
function factureSiteAddress(factureId: string): string | null {
  const extra = USER_FACTURE_EXTRA[factureId];
  if (!extra) return null;
  if (extra.adresseChantier?.trim()) return extra.adresseChantier.trim();
  const clientAddr = extra.client ? formatClientSnapshotAddress(extra.client) : "";
  const addr = docSiteAddress({
    site: extra.chantierName ?? "",
    client: { name: extra.client?.name ?? "", addr: clientAddr },
  } as unknown as DDoc);
  return addr.trim() || null;
}

function dbTypeFromLocal(
  factureType: FactureType,
  typeLabel: string,
  docKind?: FactureDocKind,
): string {
  if (factureType === "avoir") return "avoir";
  if (docKind === "simple" || typeLabel === "Facture simple") return "facture";
  if (factureType === "acompte" && typeLabel === "Facture simple") {
    return "facture";
  }
  return factureType;
}

function localTypeFromDb(
  type: string,
  typeLabelHint?: string,
): { factureType: FactureType; typeLabel: string; docKind: FactureDocKind } {
  const t = type.trim().toLowerCase();
  if (t === "avoir") {
    return { factureType: "avoir", typeLabel: "Avoir", docKind: "avoir" };
  }
  if (t === "situation") {
    const label = typeLabelHint?.startsWith("Situation")
      ? typeLabelHint
      : "Situation";
    return { factureType: "situation", typeLabel: label, docKind: "situation" };
  }
  if (t === "solde") {
    return { factureType: "solde", typeLabel: "Solde", docKind: "solde" };
  }
  if (t === "acompte") {
    return {
      factureType: "acompte",
      typeLabel: typeLabelHint || "Acompte",
      docKind: "acompte",
    };
  }
  return {
    factureType: "acompte",
    typeLabel: typeLabelHint || "Facture simple",
    docKind: "simple",
  };
}

function dbStatutFromDetail(detail: FactureDetail): string {
  if (detail.status === "payee" || detail.paidAt) return "payee";
  if (detail.statusHeader === "Brouillon") return "brouillon";
  if (
    detail.statusHeader === "Envoyée" ||
    detail.history.some((h) => h.kind === "envoyee")
  ) {
    return "envoyee";
  }
  if (detail.statusHeader === "Annulée") return "annulee";
  return "emise";
}

function isoDateOnlyFromDb(raw: unknown): string | null {
  if (raw == null || raw === "") return null;
  if (typeof raw === "string") {
    const s = raw.trim();
    return s.length >= 10 ? s.slice(0, 10) : s || null;
  }
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }
  return null;
}

function parseIsoDateOnly(raw: string | null | undefined): Date | null {
  const iso = isoDateOnlyFromDb(raw);
  if (!iso) return null;
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function dbText(raw: unknown, fallback = ""): string {
  if (raw == null) return fallback;
  const s = String(raw).trim();
  return s || fallback;
}

function normalizeFactureStatus(status: unknown): FactureStatus {
  if (status === "en_retard" || status === "payee" || status === "a_encaisser") {
    return status;
  }
  return "a_encaisser";
}

export function sanitizeFactureListItem(f: Facture): Facture {
  const clientName = dbText(f.clientName, "Client");
  return {
    ...f,
    number: factureHasOfficialNumero(f.number) ? dbText(f.number) : "",
    clientName,
    initials: initialsFromClientName(clientName),
    amountTtc: roundMoney(Number(f.amountTtc) || 0),
    status: normalizeFactureStatus(f.status),
    typeLabel: dbText(f.typeLabel, "Facture"),
    devisNumber: dbText(f.devisNumber, "—"),
    dateLine: dbText(f.dateLine, "—"),
  };
}

function overdueDays(isoDue: unknown): number {
  const due = parseIsoDateOnly(
    typeof isoDue === "string" ? isoDue : isoDateOnlyFromDb(isoDue),
  );
  if (!due) return 0;
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const diff = Math.ceil((today.getTime() - due.getTime()) / 86400000);
  return Math.max(0, diff);
}

function uiStatusFromDbRow(row: FactureDbRow): {
  status: FactureStatus;
  statusHeader: string;
  dateLine: string;
  paidAt: string | null;
} {
  const statut = String(row.statut || "").toLowerCase();
  /* Un avoir ne se paie pas et n'est jamais « en retard ». */
  if (String(row.type || "").toLowerCase() === "avoir") {
    const at = parseIsoDateOnly(isoDateOnlyFromDb(row.date_emission)) ?? parseIsoDateOnly(isoDateOnlyFromDb(row.created_at)) ?? new Date();
    return {
      status: "a_encaisser",
      statusHeader: row.numero ? FACTURE_AVOIR_STATUS_LABEL : "Brouillon",
      dateLine: formatFactureDateShort(at),
      paidAt: null,
    };
  }
  if (statut === "payee" || row.payee_le) {
    const paid = parseIsoDateOnly(row.payee_le) ?? new Date();
    const label = formatFactureDateLong(paid);
    return {
      status: "payee",
      statusHeader: "Payée",
      dateLine: `payée le ${label}`,
      paidAt: label,
    };
  }
  if (statut === "annulee") {
    return {
      status: "a_encaisser",
      statusHeader: "Annulée",
      dateLine: "—",
      paidAt: null,
    };
  }
  const due = row.date_echeance;
  const overdue = overdueDays(due);
  if (overdue > 0 && statut !== "brouillon") {
    const dueLabel = due
      ? formatFactureDateShort(parseIsoDateOnly(due) ?? new Date())
      : "—";
    return {
      status: "en_retard",
      statusHeader: `En retard de ${overdue} j`,
      dateLine: dueLabel,
      paidAt: null,
    };
  }
  if (statut === "brouillon") {
    return {
      status: "a_encaisser",
      statusHeader: "Brouillon",
      dateLine: due
        ? formatFactureDateShort(parseIsoDateOnly(due) ?? new Date())
        : formatFactureDateShort(new Date()),
      paidAt: null,
    };
  }
  if (statut === "envoyee") {
    return {
      status: "a_encaisser",
      statusHeader: "Envoyée",
      dateLine: due
        ? formatFactureDateShort(parseIsoDateOnly(due) ?? new Date())
        : "—",
      paidAt: null,
    };
  }
  return {
    status: "a_encaisser",
    statusHeader: "Émise",
    dateLine: due
      ? formatFactureDateShort(parseIsoDateOnly(due) ?? new Date())
      : formatFactureDateShort(new Date()),
    paidAt: null,
  };
}

function clientFromDbRow(row: FactureDbRow): DevisClientSnapshot {
  const name = row.client_nom?.trim() || "Client";
  const fromName = clientSnapshotForName(name);
  const adresse = row.client_adresse?.trim();
  return {
    contactId: fromName?.contactId ?? `db-${row.id}`,
    name,
    email: row.client_email?.trim() || fromName?.email,
    phone: row.client_telephone?.trim() || fromName?.phone,
    address: adresse || fromName?.address,
    postalCode: fromName?.postalCode,
    city: fromName?.city,
    ...clientProFromRow(row, fromName),
  };
}

/** Client pro / SIREN : les colonnes de la facture font foi, sinon la fiche client. */
function clientProFromRow(
  row: FactureDbRow,
  fromName?: DevisClientSnapshot,
): { pro?: true; siren?: string } {
  const pro = row.client_pro === true || (row.client_pro == null && fromName?.pro === true);
  if (!pro) return {};
  const siren = cleanSiren(row.client_siren) || cleanSiren(fromName?.siren);
  return { pro: true, ...(siren ? { siren } : {}) };
}

type ParsedFactureLignes = {
  lines: FactureLine[];
  editorLines: FactureEditorLineStored[];
  sections: FactureLineSectionInput[];
  remiseEuro: number;
  akno: Record<string, unknown> | null;
  allRated: boolean;
};

/** Relit le JSON `lignes` : sections, lignes (taux et unités), remise (lignes « rem ») et fiche (meta). */
function parseFactureLignes(id: string, lignes: unknown): ParsedFactureLignes {
  const out: ParsedFactureLignes = { lines: [], editorLines: [], sections: [], remiseEuro: 0, akno: null, allRated: true };
  if (!Array.isArray(lignes)) return out;
  let sectionId = "sec-default";
  let secIndex = 0;
  for (const item of lignes) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    if (o.k === "meta") {
      const m = o.m as Record<string, unknown> | undefined;
      if (m && typeof m.akno === "object" && m.akno) out.akno = m.akno as Record<string, unknown>;
      continue;
    }
    if (o.k === "sec") {
      sectionId = `sec-db-${id}-${secIndex++}`;
      out.sections.push({ id: sectionId, title: String(o.l ?? "") });
      continue;
    }
    const quantity = Number(o.q ?? o.quantite);
    const unitPriceHt = Number(o.pu ?? o.prix_ht);
    if (o.k === "rem") {
      if (Number.isFinite(quantity) && Number.isFinite(unitPriceHt)) out.remiseEuro = r2(out.remiseEuro - quantity * unitPriceHt);
      continue;
    }
    const designation = String(o.l ?? o.designation ?? "").trim();
    if (!designation || !Number.isFinite(quantity) || quantity <= 0) continue;
    if (!Number.isFinite(unitPriceHt)) continue;
    const tvRaw = Number(o.tv ?? o.tva);
    const hasRate = o.tv !== undefined && o.tv !== null && Number.isFinite(tvRaw);
    if (!hasRate) out.allRated = false;
    const unite = String(o.u ?? "u").trim() || "u";
    const line: FactureLine = { designation, quantity, unitPriceHt: roundMoney(unitPriceHt), unite, ...(hasRate ? { tvaRate: tvRaw } : {}) };
    out.lines.push(line);
    out.editorLines.push({
      id: `line-db-${id}-${out.editorLines.length}`,
      sectionId,
      articleId: null,
      designation,
      quantity,
      unitPriceHt: line.unitPriceHt,
      tvaRate: hasRate ? tvRaw : 20,
      unite,
    });
  }
  return out;
}

function billingFromDbRow(row: FactureDbRow, stored?: DocumentBillingOptions): DocumentBillingOptions | undefined {
  const pct = Number(row.retenue_garantie_pct) || 0;
  const autoliq = row.autoliquidation === true;
  if (!autoliq && !(pct > 0) && !stored) return undefined;
  return {
    retenueGarantieEnabled: pct > 0,
    retenueGarantieRatePercent: pct > 0 ? pct : stored?.retenueGarantieRatePercent ?? 5,
    autoliquidationTva: autoliq,
  };
}

function applyDbRowToLocal(row: FactureDbRow): void {
  const id = dbText(row.id);
  if (!id) {
    console.warn("[factures] ligne ignorée : id manquant");
    return;
  }
  const isAvoir = dbText(row.type) === "avoir";
  const { status, statusHeader, dateLine, paidAt } = uiStatusFromDbRow(row);
  const devisNumber =
    (row.devis_id ? getDevisDetail(String(row.devis_id))?.number : undefined) ??
    "—";
  const parsed = parseFactureLignes(id, row.lignes);
  const akno = parsed.akno ?? {};
  const storedForm = (akno.draftForm as FactureDraftFormData | undefined) ?? undefined;
  const typeBits = localTypeFromDb(dbText(row.type, "facture"), typeof akno.typeLabel === "string" ? akno.typeLabel : undefined);
  const amountTtc = roundMoney(Number(row.total_ttc) || 0);
  const clientName = dbText(row.client_nom, "Client");
  const lines = parsed.lines;
  /* Anciennes factures sans taux par ligne : taux déduit des totaux enregistrés (au centime). */
  const totalHtDb = Number(row.total_ht) || 0;
  const fallbackTvaRate =
    parsed.allRated || !(Math.abs(totalHtDb) > 0.004)
      ? 20
      : Math.round(((Number(row.total_tva) || 0) / totalHtDb) * 1000) / 10;
  const issued =
    parseIsoDateOnly(isoDateOnlyFromDb(row.date_emission)) ??
    parseIsoDateOnly(isoDateOnlyFromDb(row.created_at));
  const dueIso = isoDateOnlyFromDb(row.date_echeance);

  const listIdx = USER_FACTURES.findIndex((f) => f.id === id);
  const listItem: Facture = sanitizeFactureListItem({
    id,
    number: typeof row.numero === "string" ? row.numero.trim() : "",
    clientName,
    initials: initialsFromClientName(clientName),
    amountTtc,
    status,
    factureType: typeBits.factureType,
    typeLabel: typeBits.typeLabel,
    devisNumber: dbText(devisNumber, "—"),
    dateLine: dbText(dateLine, "—"),
  });
  if (listIdx >= 0) USER_FACTURES[listIdx] = listItem;
  else USER_FACTURES.push(listItem);

  const history: FactureHistoryEntry[] = [];
  const envoyeeIso = isoDateOnlyFromDb(row.envoyee_le);
  if (envoyeeIso) {
    history.push({
      kind: "envoyee",
      label: "Envoyée",
      date: formatFactureHistoryStamp(
        parseIsoDateOnly(envoyeeIso) ?? new Date(),
      ),
    });
  }
  if (statusHeader === "Émise" || statusHeader === "Envoyée" || (isAvoir && row.numero)) {
    history.push({
      kind: "emise",
      label: isAvoir ? "Émis" : "Émise",
      date: formatFactureHistoryStamp(issued ?? new Date()),
    });
  }

  const billingOptions = billingFromDbRow(row, storedForm?.billingOptions);
  const editorLines =
    storedForm?.editorLines?.length && parsed.allRated ? storedForm.editorLines : parsed.editorLines.map((l) => ({
      ...l,
      tvaRate: parsed.allRated ? l.tvaRate : fallbackTvaRate,
    }));
  const sections =
    storedForm?.sections?.length
      ? storedForm.sections
      : parsed.sections.length
        ? [{ id: "sec-default", title: "" }, ...parsed.sections]
        : [{ id: "sec-default", title: "" }];
  const remise =
    storedForm?.remise ??
    (parsed.remiseEuro > 0.004 ? { mode: "euro" as const, value: parsed.remiseEuro } : { mode: "percent" as const, value: 0 });
  const calc = factureCalc(lines, remise, billingOptions, fallbackTvaRate);
  const tvaByRate: FactureDraftTotalsInput["tvaByRate"] = {};
  for (const rate of calc.rates) {
    if (rate.r === 0) continue;
    tvaByRate[String(rate.r) as "20" | "10" | "5.5"] = rate.tva;
  }

  const storedAvoir = akno.avoir as FactureAvoirData | undefined;
  const avoir: FactureAvoirData | undefined = isAvoir
    ? {
        sourceFactureId: row.facture_origine_id ?? storedAvoir?.sourceFactureId ?? "",
        sourceFactureNumber: storedAvoir?.sourceFactureNumber ?? "",
        motif: storedAvoir?.motif,
        isTotal: storedAvoir?.isTotal ?? false,
        totalHt: roundMoney(Number(row.total_ht) || 0),
        tva: roundMoney(Number(row.total_tva) || 0),
        totalTtc: amountTtc,
      }
    : undefined;

  const retenueRate = billingOptions?.retenueGarantieEnabled ? billingOptions.retenueGarantieRatePercent : 0;
  const storedRetenue = akno.retenueGarantie as FactureRetenueGarantieState | undefined;
  const retenueAmount = retenueRate > 0 ? computeRetenueGarantieAmount(amountTtc, retenueRate) : 0;
  const acompteDeduit = roundMoney(Number(row.acompte_deduit) || 0);
  const due = roundMoney(Math.max(0, amountTtc - acompteDeduit - retenueAmount));

  USER_FACTURE_EXTRA[id] = {
    statusHeader,
    issuedAt: issued ? formatFactureDateLong(issued) : formatFactureDateLong(new Date()),
    createdAt: row.created_at ?? new Date().toISOString(),
    seenAt: factureSeenLocal(id),
    dueAt: dueIso ? formatDueFromIso(dueIso) : "—",
    paidAt,
    chantierName: typeof akno.chantierName === "string" ? akno.chantierName : null,
    paymentMode: row.mode_paiement?.trim() || "—",
    alreadyPaid: status === "payee" ? due : 0,
    remainingToPay: status === "payee" || isAvoir || statusHeader === "Annulée" ? 0 : due,
    lines,
    history,
    sourceDevisId: row.devis_id ?? (typeof akno.sourceDevisId === "string" ? akno.sourceDevisId : undefined),
    fxEmission: parseFxEmission(akno.fxEmission),
    client: (() => {
      const stored = akno.client as DevisClientSnapshot | undefined;
      if (!stored) return clientFromDbRow(row);
      const { pro: _p, siren: _s, ...plain } = stored;
      return { ...plain, ...clientProFromRow(row) };
    })(),
    fallbackTvaRate,
    adresseChantier: row.adresse_chantier ?? null,
    nature: normalizeFactureNature(row.nature),
    ...(akno.situation ? { situation: akno.situation as FactureSituationData } : {}),
    ...(avoir ? { avoir } : {}),
    ...(retenueRate > 0
      ? {
          retenueGarantie: {
            ratePercent: retenueRate,
            amount: retenueAmount,
            releaseDateLabel: storedRetenue?.releaseDateLabel ?? "à définir",
            released: storedRetenue?.released ?? false,
            ...(storedRetenue?.releaseFactureId ? { releaseFactureId: storedRetenue.releaseFactureId } : {}),
          },
        }
      : {}),
    draftForm: {
      ...(storedForm ?? {}),
      subject: storedForm?.subject ?? (row.objet?.trim() || lines[0]?.designation || "Facture"),
      sections,
      remise,
      totals: {
        totalHtBrut: calc.brut,
        totalHtNet: calc.ht,
        tvaByRate,
        totalTtc: calc.ttc,
      },
      mentions: storedForm?.mentions ?? { paymentConditions: "", latePenalties: "", clientNote: "" },
      docKind: storedForm?.docKind ?? typeBits.docKind,
      dueAt: dueIso ?? storedForm?.dueAt,
      editorLines,
      billingOptions,
      /* La base fait foi (champ figé à l'émission par factures_guard et inclus dans l'empreinte). */
      nature: normalizeFactureNature(row.nature ?? storedForm?.nature),
    },
  };
}

/** Relie chaque avoir à sa facture d'origine (numéro, reste à payer, statut « Annulée » si tout est crédité). */
function relinkAvoirsAfterLoad(): void {
  const credited: Record<string, { total: number; ids: string[] }> = {};
  for (const f of USER_FACTURES) {
    const extra = USER_FACTURE_EXTRA[f.id];
    const src = extra?.avoir?.sourceFactureId;
    if (f.factureType !== "avoir" || !src) continue;
    const origin = USER_FACTURES.find((x) => x.id === src);
    if (origin && extra?.avoir && !extra.avoir.sourceFactureNumber) {
      extra.avoir = { ...extra.avoir, sourceFactureNumber: origin.number };
    }
    if (!f.number) continue; // seul un avoir émis réduit le reste à payer
    const c = (credited[src] ??= { total: 0, ids: [] });
    c.total = roundMoney(c.total + Math.abs(Number(f.amountTtc) || 0));
    c.ids.push(f.id);
  }
  for (const [srcId, c] of Object.entries(credited)) {
    const extra = USER_FACTURE_EXTRA[srcId];
    const list = USER_FACTURES.find((x) => x.id === srcId);
    if (!extra || !list) continue;
    const baseDue = roundMoney(Math.abs(list.amountTtc) - (extra.retenueGarantie?.amount ?? 0));
    const remaining = roundMoney(Math.max(0, baseDue - c.total));
    const total = c.total >= Math.abs(list.amountTtc) - 0.004;
    USER_FACTURE_EXTRA[srcId] = {
      ...extra,
      linkedAvoirIds: c.ids,
      linkedAvoirId: c.ids.at(-1),
      remainingToPay: list.status === "payee" ? 0 : total ? 0 : remaining,
      statusHeader: total && list.status !== "payee" ? "Annulée" : extra.statusHeader,
    };
  }
}

async function loadFacturesFromSupabase(): Promise<void> {
  const gen = ++facturesLoadGen;
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const uid = session?.user?.id;
  if (!uid) {
    if (gen !== facturesLoadGen) return;
    USER_FACTURES.length = 0;
    for (const key of Object.keys(USER_FACTURE_EXTRA)) {
      delete USER_FACTURE_EXTRA[key];
    }
    notifyFactureStore();
    syncDevisLinksFromFactures();
    return;
  }
  const { data, error } = await supabase
    .from("factures")
    .select(FACTURE_DB_SELECT)
    .eq("artisan_id", uid)
    .order("created_at", { ascending: false });
  if (gen !== facturesLoadGen) return;
  if (error) {
    console.error("[factures] chargement Supabase:", error.message);
    facturesLoadedUid = uid;
    notifyFactureStore();
    return;
  }
  factureSeenUid = uid;
  USER_FACTURES.length = 0;
  for (const key of Object.keys(USER_FACTURE_EXTRA)) {
    delete USER_FACTURE_EXTRA[key];
  }
  for (const row of (data || []) as FactureDbRow[]) {
    try {
      applyDbRowToLocal(row);
    } catch (err) {
      console.error(
        "[factures] mapping ignoré",
        (row as { id?: string }).id ?? "?",
        err,
      );
    }
  }
  relinkAvoirsAfterLoad();
  seedNumerotationFromExisting(USER_FACTURES.map((f) => f.number));
  facturesLoadedUid = uid;
  notifyFactureStore();
  syncDevisLinksFromFactures();
}

function buildSupabasePayload(
  factureId: string,
  input?: AddFactureDraftInput,
): Record<string, unknown> | null {
  const listItem = USER_FACTURES.find((f) => f.id === factureId);
  const extra = USER_FACTURE_EXTRA[factureId];
  if (!listItem || !extra) return null;
  const detail = getFactureDetail(factureId);
  if (!detail) return null;

  const subject =
    input?.subject?.trim() ||
    extra.draftForm?.subject?.trim() ||
    detail.lines[0]?.designation ||
    "Facture";
  const clientLabel = input?.clientName ?? detail.clientName;
  const client: DevisClientSnapshot =
    input?.client ??
    extra.client ??
    clientSnapshotForName(clientLabel) ?? {
      contactId: `local-${factureId}`,
      name: clientLabel,
    };
  const docKind = input?.docKind ?? extra.draftForm?.docKind ?? detail.factureType;
  const dueIso = input?.dueAt ?? extra.draftForm?.dueAt ?? defaultDueIsoFallback();
  const delayId = input?.editorSnapshot?.paymentForm?.delayId ??
    extra.draftForm?.paymentForm?.delayId;
  const billing = extra.draftForm?.billingOptions;
  /* Totaux exacts recalculés depuis les lignes enregistrées (mêmes règles que le serveur à l'émission). */
  const calc = factureCalc(detail.lines, extra.draftForm?.remise, billing, extra.fallbackTvaRate ?? 20);

  return {
    devis_id: input?.sourceDevisId ?? extra.sourceDevisId ?? null,
    numero: null,
    type: dbTypeFromLocal(detail.factureType, listItem.typeLabel, docKind),
    statut: "brouillon",
    client_nom: client.name || detail.clientName,
    client_email: (client.email ?? "").trim() || null,
    client_telephone: client.phone?.trim() || null,
    client_adresse: formatClientSnapshotAddress(client) || null,
    client_pro: client.pro === true,
    client_siren: client.pro === true && cleanSiren(client.siren) ? cleanSiren(client.siren) : null,
    adresse_chantier: factureSiteAddress(factureId),
    objet: subject,
    lignes: buildFactureLignes(factureId),
    total_ht: calc.ht,
    total_tva: calc.tva,
    total_ttc: calc.ttc,
    autoliquidation: billing?.autoliquidationTva === true,
    retenue_garantie_pct: billing?.retenueGarantieEnabled
      ? clampRetenueRatePercent(billing.retenueGarantieRatePercent)
      : 0,
    facture_origine_id: extra.avoir?.sourceFactureId ?? null,
    date_emission: null,
    date_echeance: dueIso?.slice(0, 10) ?? null,
    delai_paiement_jours: detail.factureType === "avoir" ? 0 : paymentDelayDays(delayId),
    tva_sur_debits: CO.tvaDebits === true && !CO.tvaNA,
    nature: input?.nature ?? extra.draftForm?.nature ?? extra.nature ?? "services",
  };
}

/* Enregistrements en file par facture : un « update » ne part jamais avant l'« insert » de la même facture. */
const PERSIST_CHAIN: Record<string, Promise<boolean>> = {};

/** Attend que la dernière modification de la facture soit écrite en base (avant émission / envoi).
    Renvoie false si ce dernier enregistrement a échoué. */
export function flushFacturePersist(factureId: string): Promise<boolean> {
  return PERSIST_CHAIN[factureId] ?? Promise.resolve(true);
}

async function persistFactureToSupabase(
  factureId: string,
  mode: "insert" | "update",
  input?: AddFactureDraftInput,
): Promise<boolean> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const uid = session?.user?.id;
  if (!uid) {
    reportPersistError("Non connecté : impossible d'enregistrer la facture.");
    if (mode === "insert") removeLocalFacture(factureId);
    return false;
  }
  const listItem = USER_FACTURES.find((f) => f.id === factureId);
  /* Une facture émise est figée en base (trigger factures_guard) : on ne la réécrit jamais depuis l'app. */
  if (mode === "update" && factureHasOfficialNumero(listItem?.number)) return true;
  const payload = buildSupabasePayload(factureId, input);
  if (!payload) return false;
  if (mode === "insert") {
    const { error } = await supabase.from("factures").insert({
      id: factureId,
      artisan_id: uid,
      ...payload,
    });
    if (error) {
      reportPersistError(
        error.message || "Impossible d'enregistrer la facture en base.",
      );
      removeLocalFacture(factureId);
      notifyFactureStore();
      return false;
    }
    return true;
  }
  const { error } = await supabase
    .from("factures")
    .update(payload)
    .eq("id", factureId)
    .eq("artisan_id", uid)
    .is("numero", null);
  if (error) {
    reportPersistError(error.message || "Mise à jour facture refusée.");
    return false;
  }
  return true;
}

/** Avant émission : reprend le réglage « client pro » + SIREN de la fiche client (modifiable depuis la création du brouillon),
    l'enregistre sur le brouillon, puis renvoie le message à afficher à l'artisan si le SIREN manque ou est incomplet. */
export async function checkFactureClientPro(factureId: string): Promise<string | null> {
  const detail = getFactureDetail(factureId);
  const extra = USER_FACTURE_EXTRA[factureId];
  if (!detail || !extra) return null;
  if (!factureHasOfficialNumero(detail.number)) {
    const current =
      (detail.client?.contactId ? getClientSnapshotByContactId(detail.client.contactId) : undefined) ??
      clientSnapshotForName(detail.clientName);
    const base = extra.client ?? detail.client;
    if (current && base) {
      const pro = current.pro === true;
      const siren = pro ? cleanSiren(current.siren) : "";
      if ((base.pro === true) !== pro || cleanSiren(base.siren) !== siren) {
        const { pro: _p, siren: _s, ...plain } = base;
        USER_FACTURE_EXTRA[factureId] = {
          ...extra,
          client: { ...plain, ...(pro ? { pro: true as const } : {}), ...(siren ? { siren } : {}) },
        };
        notifyFactureStore();
        await queuePersistFacture(factureId, "update");
      }
    }
  }
  const client = USER_FACTURE_EXTRA[factureId]?.client ?? detail.client;
  return clientProProblem(client?.pro, client?.siren);
}

export async function refreshFactureFromSupabase(
  factureId: string,
): Promise<void> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const uid = session?.user?.id;
  if (!uid) return;
  const { data, error } = await supabase
    .from("factures")
    .select(FACTURE_DB_SELECT)
    .eq("id", factureId)
    .eq("artisan_id", uid)
    .maybeSingle();
  if (error) {
    reportPersistError(error.message);
    return;
  }
  if (data) {
    applyDbRowToLocal(data as FactureDbRow);
    relinkAvoirsAfterLoad();
    notifyFactureStore();
    syncDevisLinksFromFactures();
  }
}

export type FacturePaymentMode = "Virement" | "Chèque" | "Espèces" | "Carte bancaire";

/** Encaissement : statut « payée » + date + mode de règlement côté serveur, puis resynchronisation. */
export async function markFacturePaid(
  factureId: string,
  mode: FacturePaymentMode,
): Promise<string | null> {
  const detail = getFactureDetail(factureId);
  if (!detail) return "Facture introuvable.";
  if (!factureHasOfficialNumero(detail.number)) {
    return "Envoie d'abord la facture : elle reçoit son numéro à l'envoi.";
  }
  if (detail.factureType === "avoir") return "Un avoir ne se marque pas comme payé.";
  if (detail.statusHeader === "Annulée") return "Cette facture est annulée par un avoir.";
  const res = await api("/api/devis", {
    action: "facture_paid",
    facture_id: factureId,
    mode,
  });
  if (!res.ok) {
    if (res.status === 402) return "Le suivi des paiements n'est pas inclus dans ton offre.";
    return "Paiement non enregistré. Vérifie ta connexion et réessaie.";
  }
  await refreshFactureFromSupabase(factureId);
  const extra = USER_FACTURE_EXTRA[factureId];
  if (extra) USER_FACTURE_EXTRA[factureId] = { ...extra, paymentMode: mode };
  notifyFactureStore();
  return null;
}

function queuePersistFacture(
  factureId: string,
  mode: "insert" | "update" = "update",
  input?: AddFactureDraftInput,
): Promise<boolean> {
  const prev = PERSIST_CHAIN[factureId] ?? Promise.resolve(true);
  const next = prev
    .catch(() => false)
    .then(() => persistFactureToSupabase(factureId, mode, input))
    .then((r) => {
      notifyFactureStore();
      return r;
    })
    .catch(() => false);
  PERSIST_CHAIN[factureId] = next;
  return next;
}

export function markFactureSentLocally(factureId: string, email: string): void {
  const extra = USER_FACTURE_EXTRA[factureId];
  const list = USER_FACTURES.find((f) => f.id === factureId);
  if (!extra || !list) return;
  const stamp = formatFactureHistoryStamp(new Date());
  USER_FACTURE_EXTRA[factureId] = {
    ...extra,
    statusHeader: "Envoyée",
    history: [
      ...extra.history.filter((h) => h.kind !== "envoyee"),
      { kind: "envoyee", label: "Envoyée", date: stamp },
    ],
    client: {
      ...(extra.client ??
        clientSnapshotForName(list.clientName) ?? {
          contactId: `local-${factureId}`,
          name: list.clientName,
        }),
      email,
    },
  };
  notifyFactureStore();
}

export function getFactureNouveauDocSeed(
  id: string,
): FactureNouveauDocSeed | undefined {
  const detail = getFactureDetail(id);
  const extra = USER_FACTURE_EXTRA[id];
  if (!detail || !extra) return undefined;
  const form = extra.draftForm;
  const sections =
    form?.sections && form.sections.length > 0
      ? [...form.sections]
      : [{ id: "sec-default", title: "" as const }];
  const defaultSectionId = sections[0]?.id ?? "sec-default";
  let editorLines = form?.editorLines;
  if (!editorLines?.length) {
    editorLines = detail.lines.map((l, index) => ({
      id: `line-seed-${id}-${index}`,
      sectionId: defaultSectionId,
      articleId: null,
      designation: l.designation,
      quantity: l.quantity,
      unitPriceHt: l.unitPriceHt,
      tvaRate: l.tvaRate ?? detail.fallbackTvaRate ?? 20,
      unite: l.unite || "u",
    }));
  }

  let docKind: FactureDocKind = form?.docKind ?? detail.factureType;
  if (detail.typeLabel === "Facture simple") docKind = "simple";

  let dueAtIso = form?.dueAt ?? "";
  if (!dueAtIso && detail.dueAt) {
    const m = detail.dueAt.match(/(\d{1,2})\s+(\w+)\.?\s+(\d{4})/);
    dueAtIso = m ? new Date(`${m[3]}-${m[2]}-${m[1]}T12:00:00`).toISOString().slice(0, 10) : defaultDueIsoFallback();
  }
  if (!dueAtIso) dueAtIso = defaultDueIsoFallback();

  return {
    clientName: detail.clientName,
    client: detail.client,
    chantierName: detail.chantierName,
    subject:
      form?.subject ??
      detail.lines[0]?.designation ??
      detail.typeLabel ??
      "Facture",
    docKind,
    dueAtIso,
    sections,
    editorLines,
    remise: form?.remise ?? { mode: "percent", value: 0 },
    paymentForm: form?.paymentForm,
    penaltiesForm: form?.penaltiesForm,
    clientNote:
      typeof form?.mentions?.clientNote === "string"
        ? form.mentions.clientNote
        : "",
    docPhotos: Array.isArray(form?.docPhotos) ? [...form.docPhotos] : [],
    sourceDevisId: detail.sourceDevisId,
    billingOptions: form?.billingOptions ?? detail.billingOptions,
    nature: detail.nature,
    currency: getFactureCurrency(id),
  };
}

/** Échéance par défaut = aujourd'hui + délai de paiement des réglages (artisans.delai_paiement_jours). */
function defaultDueIsoFallback(): string {
  const d = new Date();
  d.setDate(d.getDate() + (Number.isFinite(CO.delai) && CO.delai >= 0 ? CO.delai : 30));
  return d.toISOString().slice(0, 10);
}

type FactureRemiseStored = { mode: FactureRemiseMode; value: number };

function computeStoredLinesTtc(
  lines: readonly FactureEditorLineStored[],
  remise: FactureRemiseStored,
): { totalHtNet: number; totalTva: number; totalTtc: number } {
  const totalHtBrut = lines.reduce(
    (acc, l) => acc + l.quantity * l.unitPriceHt,
    0,
  );
  let remiseAmount = 0;
  if (remise.mode === "percent") {
    remiseAmount = (totalHtBrut * remise.value) / 100;
  } else {
    remiseAmount = remise.value;
  }
  remiseAmount = Math.min(Math.max(0, remiseAmount), totalHtBrut);
  const totalHtNet = totalHtBrut - remiseAmount;

  let totalTva = 0;
  for (const line of lines) {
    const ht = line.quantity * line.unitPriceHt;
    const share = totalHtBrut > 0 ? ht / totalHtBrut : 0;
    const htNet = ht - remiseAmount * share;
    totalTva += htNet * (line.tvaRate / 100);
  }

  return { totalHtNet, totalTva, totalTtc: totalHtNet + totalTva };
}

function roundCents(value: number): number {
  return Math.round(value * 100) / 100;
}

function billingOptionsFromDevisId(
  devisId: string | undefined,
): DocumentBillingOptions | undefined {
  if (!devisId) return undefined;
  const devis = getDevisDetail(devisId);
  return devis?.draftForm?.billingOptions;
}

function applyRetenueGarantieToFactureExtra(
  id: string,
  totalTtc: number,
  billingOptions: DocumentBillingOptions | undefined,
): void {
  if (!billingOptions?.retenueGarantieEnabled) return;
  const rate = clampRetenueRatePercent(
    billingOptions.retenueGarantieRatePercent,
  );
  const amount = computeRetenueGarantieAmount(totalTtc, rate);
  const extra = USER_FACTURE_EXTRA[id];
  if (!extra) return;
  USER_FACTURE_EXTRA[id] = {
    ...extra,
    remainingToPay: roundCents(Math.max(0, totalTtc - amount)),
    retenueGarantie: {
      ratePercent: rate,
      amount,
      releaseDateLabel: "à définir",
      released: false,
    },
  };
}

export type DevisLineBillingBase = {
  lineId: string;
  designation: string;
  quantity: number;
  unitPriceHt: number;
  tvaRate: number;
  htNet: number;
};

export function getDevisLineBillingBases(
  devisId: string,
): DevisLineBillingBase[] | undefined {
  const devis = getDevisDetail(devisId);
  let seed = getDevisNouveauDocSeed(devisId);
  if (!seed?.editorLines.length) {
    if (!devis?.lines.length) return undefined;
    seed = {
      clientName: devis.clientName,
      chantierName: devis.chantierName,
      subject: devis.subject,
      validityDays: 30,
      sections: [{ id: "sec-default", title: "" }],
      editorLines: devis.lines.map((line, index) => ({
        id: `line-${devisId}-${index}`,
        sectionId: "sec-default",
        articleId: null,
        designation: line.designation,
        quantity: line.quantity,
        unitPriceHt: line.unitPriceHt,
        tvaRate: 20,
        unite: "u",
      })),
      remise: { mode: "percent", value: 0 },
      acomptePercent: 0,
      clientNote: "",
      docPhotos: [],
    };
  }
  if (!seed?.editorLines.length) return undefined;
  const totalHtBrut = seed.editorLines.reduce(
    (acc, l) => acc + l.quantity * l.unitPriceHt,
    0,
  );
  let remiseAmount = 0;
  if (seed.remise.mode === "percent") {
    remiseAmount = (totalHtBrut * seed.remise.value) / 100;
  } else {
    remiseAmount = seed.remise.value;
  }
  remiseAmount = Math.min(Math.max(0, remiseAmount), totalHtBrut);
  return seed.editorLines.map((line) => {
    const ht = line.quantity * line.unitPriceHt;
    const share = totalHtBrut > 0 ? ht / totalHtBrut : 0;
    const htNet = ht - remiseAmount * share;
    return {
      lineId: line.id,
      designation: line.designation,
      quantity: line.quantity,
      unitPriceHt: line.unitPriceHt,
      tvaRate: line.tvaRate,
      htNet: roundCents(htNet),
    };
  });
}

function factureMatchesDevis(
  facture: Facture,
  devisId: string,
  devisNumber: string,
  extraSourceDevisId?: string,
): boolean {
  return extraSourceDevisId === devisId || facture.devisNumber === devisNumber;
}

function readSituationMeta(
  factureId: string,
): FactureSituationData | undefined {
  const extra = USER_FACTURE_EXTRA[factureId];
  return extra?.situation;
}

export function getSituationCountForDevis(devisId: string): number {
  const devis = getDevisDetail(devisId);
  if (!devis) return 0;
  return getAllFactures().filter((f) => {
    if (f.factureType !== "situation") return false;
    const extra = USER_FACTURE_EXTRA[f.id];
    return factureMatchesDevis(
      f,
      devisId,
      devis.number,
      extra?.sourceDevisId,
    );
  }).length;
}

export function getLastSituationPercentsByLine(
  devisId: string,
): Record<string, number> {
  const devis = getDevisDetail(devisId);
  if (!devis) return {};
  const situations = getAllFactures()
    .filter((f) => {
      if (f.factureType !== "situation") return false;
      const extra = USER_FACTURE_EXTRA[f.id];
      return factureMatchesDevis(
        f,
        devisId,
        devis.number,
        extra?.sourceDevisId,
      );
    })
    .map((f) => ({
      number:
        readSituationMeta(f.id)?.situationNumber ??
        Number.parseInt(f.typeLabel.replace(/\D/g, ""), 10) ??
        0,
      data: readSituationMeta(f.id),
    }));
  situations.sort((a, b) => a.number - b.number);
  const last = situations.at(-1)?.data;
  if (!last) return {};
  const out: Record<string, number> = {};
  for (const line of last.lines) {
    out[line.lineId] = line.cumulativePercent;
  }
  return out;
}

export function sumSituationFactureTtcForDevis(devisId: string): number {
  const devis = getDevisDetail(devisId);
  if (!devis) return 0;
  return getAllFactures()
    .filter((f) => {
      if (f.factureType !== "situation") return false;
      const extra = USER_FACTURE_EXTRA[f.id];
      return factureMatchesDevis(
        f,
        devisId,
        devis.number,
        extra?.sourceDevisId,
      );
    })
    .reduce((sum, f) => sum + f.amountTtc, 0);
}

export function sumAlreadyInvoicedHtForDevis(devisId: string): number {
  const devis = getDevisDetail(devisId);
  if (!devis) return 0;
  let sum = 0;
  for (const f of getAllFactures()) {
    const extra = USER_FACTURE_EXTRA[f.id];
    if (!factureMatchesDevis(f, devisId, devis.number, extra?.sourceDevisId)) {
      continue;
    }
    if (f.factureType === "acompte" || f.factureType === "solde") {
      const detail = getFactureDetail(f.id);
      if (detail) sum += detail.totalHt;
      continue;
    }
    if (f.factureType === "situation") {
      const situation = readSituationMeta(f.id);
      if (situation) sum += situation.situationHt;
      else {
        const detail = getFactureDetail(f.id);
        if (detail) sum += detail.totalHt;
      }
    }
  }
  return roundCents(sum);
}

export function sumAlreadyInvoicedTtcForDevis(devisId: string): number {
  return roundCents(
    sumAcompteFactureTtcForDevis(devisId) +
      sumSituationFactureTtcForDevis(devisId),
  );
}

function tvaByRateFromLines(
  lines: readonly FactureDraftLineInput[],
): Partial<Record<"20" | "10" | "5.5", number>> {
  const out: Partial<Record<"20" | "10" | "5.5", number>> = {};
  for (const line of lines) {
    const ht = line.quantity * line.unitPriceHt;
    const tva = roundCents(ht * (line.tvaRate / 100));
    const key = (line.tvaRate === 10
      ? "10"
      : line.tvaRate === 5.5
        ? "5.5"
        : "20") as "20" | "10" | "5.5";
    out[key] = roundCents((out[key] ?? 0) + tva);
  }
  return out;
}

export type SituationInvoicePreview = {
  situationNumber: number;
  lines: FactureSituationLine[];
  cumulativeHt: number;
  alreadyInvoicedHt: number;
  situationHt: number;
  situationTva: number;
  situationTtc: number;
  billLines: FactureDraftLineInput[];
  totals: FactureDraftTotalsInput;
  fullyBilled: boolean;
  invalid: boolean;
};

export function previewSituationInvoice(
  devisId: string,
  percentsByLineId: Record<string, number>,
): SituationInvoicePreview | null {
  const bases = getDevisLineBillingBases(devisId);
  if (!bases?.length) return null;

  const prevPercents = getLastSituationPercentsByLine(devisId);
  const invalid = bases.some(
    (b) => (percentsByLineId[b.lineId] ?? 0) > 100.001,
  );

  let cumulativeHt = 0;
  const lines: FactureSituationLine[] = [];
  const billLines: FactureDraftLineInput[] = [];
  let situationTva = 0;

  for (const base of bases) {
    const pct = Math.min(
      100,
      Math.max(0, percentsByLineId[base.lineId] ?? 0),
    );
    cumulativeHt += base.htNet * (pct / 100);
    lines.push({
      lineId: base.lineId,
      designation: base.designation,
      lineHt: base.htNet,
      cumulativePercent: pct,
      tvaRate: base.tvaRate,
    });

    const prevPct = Math.min(
      100,
      Math.max(0, prevPercents[base.lineId] ?? 0),
    );
    const deltaPct = Math.max(0, pct - prevPct);
    const lineSituationHt = roundCents(base.htNet * (deltaPct / 100));
    if (lineSituationHt <= 0) continue;
    const lineTva = roundCents(lineSituationHt * (base.tvaRate / 100));
    situationTva += lineTva;
    billLines.push({
      designation: base.designation,
      quantity: 1,
      unitPriceHt: lineSituationHt,
      tvaRate: base.tvaRate,
      sectionId: "sec-default",
    });
  }

  cumulativeHt = roundCents(cumulativeHt);
  const situationHt = roundCents(
    billLines.reduce((acc, l) => acc + l.quantity * l.unitPriceHt, 0),
  );
  situationTva = roundCents(
    billLines.reduce(
      (acc, l) =>
        acc + roundCents(l.quantity * l.unitPriceHt * (l.tvaRate / 100)),
      0,
    ),
  );
  const situationTtc = roundCents(situationHt + situationTva);
  const alreadyInvoicedHt = sumAlreadyInvoicedHtForDevis(devisId);
  const fullyBilled = bases.every(
    (b) => (percentsByLineId[b.lineId] ?? 0) >= 99.999,
  );

  return {
    situationNumber: getSituationCountForDevis(devisId) + 1,
    lines,
    cumulativeHt,
    alreadyInvoicedHt,
    situationHt,
    situationTva,
    situationTtc,
    billLines,
    totals: {
      totalHtBrut: situationHt,
      totalHtNet: situationHt,
      tvaByRate: tvaByRateFromLines(billLines),
      totalTtc: situationTtc,
    },
    fullyBilled,
    invalid,
  };
}

export function createSituationFactureFromDevis(
  devisId: string,
  percentsByLineId: Record<string, number>,
): string | undefined {
  const preview = previewSituationInvoice(devisId, percentsByLineId);
  if (!preview || preview.invalid || preview.situationHt <= 0) return undefined;

  const devis = getDevisDetail(devisId);
  const seed = getDevisNouveauDocSeed(devisId);
  if (!devis || !seed) return undefined;

  const billingOptions =
    seed.billingOptions ?? devis.draftForm?.billingOptions;

  const id = addFactureDraft({
    clientName: devis.clientName,
    client: devis.client,
    chantierName: devis.chantierName,
    subject: devis.subject,
    docKind: "situation",
    dueAt: defaultDueIsoFallback(),
    lines: preview.billLines,
    sections: seed.sections,
    remise: { mode: "percent", value: 0 },
    totals: preview.totals,
    sourceDevisId: devisId,
    sourceDevisNumber: devis.number,
    billingOptions,
    currency: seed.currency,
    /* Les lignes enregistrées sont celles de la situation (jamais tout le devis). */
    editorSnapshot: {
      editorLines: preview.billLines.map((l, index) => ({
        id: `line-situation-${Date.now()}-${index}`,
        sectionId: "sec-default",
        articleId: null,
        designation: l.designation,
        quantity: l.quantity,
        unitPriceHt: l.unitPriceHt,
        tvaRate: l.tvaRate,
        unite: "forfait",
      })),
      paymentForm: seed.paymentForm,
      docPhotos: seed.docPhotos,
      clientNote: seed.clientNote,
    },
    mentions: {
      paymentConditions: "",
      latePenalties: "",
      clientNote: seed.clientNote,
    },
  });

  const listItem = USER_FACTURES.find((f) => f.id === id);
  if (listItem) {
    listItem.typeLabel = `Situation n°${preview.situationNumber}`;
  }

  const extra = USER_FACTURE_EXTRA[id];
  if (extra) {
    USER_FACTURE_EXTRA[id] = {
      ...extra,
      statusHeader: "Émise",
      sourceDevisId: devisId,
      situation: {
        devisId,
        situationNumber: preview.situationNumber,
        lines: preview.lines,
        cumulativeHt: preview.cumulativeHt,
        alreadyInvoicedHt: preview.alreadyInvoicedHt,
        situationHt: preview.situationHt,
        situationTva: preview.situationTva,
        situationTtc: preview.situationTtc,
      },
      history: [
        {
          kind: "emise",
          label: "Émise",
          date: formatFactureHistoryStamp(new Date()),
        },
      ],
    };
  }

  applyRetenueGarantieToFactureExtra(
    id,
    getFactureDetail(id)?.amountTtc ?? preview.situationTtc,
    billingOptions,
  );

  const created = getFactureDetail(id);
  if (created?.number) {
    recordDevisFactureCreated(devisId, created.number);
  }
  if (preview.fullyBilled) {
    markDevisInvoiced(devisId, id);
  }

  queuePersistFacture(id, "update");
  notifyFactureStore();
  return id;
}

function scaleEditorLines(
  lines: readonly FactureEditorLineStored[],
  factor: number,
): FactureEditorLineStored[] {
  if (factor === 1) return lines.map((l) => ({ ...l }));
  return lines.map((l) => ({
    ...l,
    unitPriceHt: Math.round(l.unitPriceHt * factor * 100) / 100,
  }));
}

export function sumAcompteFactureTtcForDevis(devisId: string): number {
  const devis = getDevisDetail(devisId);
  if (!devis) return 0;
  return getAllFactures()
    .filter(
      (f) => f.devisNumber === devis.number && f.factureType === "acompte",
    )
    .reduce((sum, f) => sum + f.amountTtc, 0);
}

export function getFactureSeedFromDevis(
  devisId: string,
  mode: DevisInvoiceMode,
  acomptePercent = 30,
): FactureNouveauDocSeed | undefined {
  const devis = getDevisDetail(devisId);
  const devisForm = getDevisNouveauDocSeed(devisId);
  if (!devis || !devisForm) return undefined;

  const sections =
    devisForm.sections.length > 0
      ? devisForm.sections
      : [{ id: "sec-default", title: "" }];
  const remise = devisForm.remise;
  const baseLines = devisForm.editorLines;
  const fullTotals = computeStoredLinesTtc(baseLines, remise);
  const billingOptions = devisForm.billingOptions;
  /* Autoliquidation ou « TVA non applicable, art. 293 B » : lignes à 0 %. */
  const tvaZero = billingOptions?.autoliquidationTva === true || CO.tvaNA;
  const defaultTvaRate = tvaZero ? 0 : 20;

  const base = {
    clientName: devis.clientName,
    client: devis.client,
    chantierName: devis.chantierName,
    subject: devis.subject,
    dueAtIso: defaultDueIsoFallback(),
    paymentForm: devisForm.paymentForm,
    penaltiesForm: undefined as FacturePenaltiesFormStored | undefined,
    clientNote: devisForm.clientNote,
    docPhotos: devisForm.docPhotos,
    sourceDevisId: devisId,
    sourceDevisNumber: devis.number,
    billingOptions,
    currency: devisForm.currency,
  };

  if (mode === "solde") {
    /* Facture de solde « à la BTP » : toutes les lignes du devis, puis une ligne de déduction par
       facture d'acompte (même taux de TVA). Les situations et les remises globales gardent l'ancien calcul. */
    const acomptes = getAllFactures().filter((f) => {
      if (f.factureType !== "acompte") return false;
      const extra = USER_FACTURE_EXTRA[f.id];
      if (extra?.statusHeader === "Annulée" || extra?.statusHeader === "Brouillon") return false;
      return factureMatchesDevis(f, devisId, devis.number, extra?.sourceDevisId);
    });
    const hasSituation = sumSituationFactureTtcForDevis(devisId) > 0.004;
    if (acomptes.length > 0 && !hasSituation) {
      const sectionId = sections[sections.length - 1]?.id ?? "sec-default";
      const deductions: FactureEditorLineStored[] = [];
      for (const f of acomptes) {
        const detail = getFactureDetail(f.id);
        if (!detail) continue;
        const label = `Déduction de l'acompte${f.number ? ` (facture ${f.number})` : ""}`;
        const src = detail.draftForm?.editorLines;
        const parts =
          src && src.length > 0
            ? src.map((l) => ({ ht: r2(l.quantity * l.unitPriceHt), rate: tvaZero ? 0 : l.tvaRate }))
            : detail.lines.map((l) => ({
                ht: r2(l.quantity * l.unitPriceHt),
                rate: tvaZero ? 0 : (l.tvaRate ?? detail.fallbackTvaRate ?? defaultTvaRate),
              }));
        parts.forEach((part, i) => {
          if (!(part.ht > 0.004)) return;
          deductions.push({
            id: `line-deduction-${f.id}-${i}`,
            sectionId,
            articleId: null,
            designation: label,
            quantity: 1,
            unitPriceHt: -roundCents(part.ht),
            tvaRate: part.rate,
            unite: "forfait",
          });
        });
      }
      if (deductions.length > 0) {
        return {
          ...base,
          docKind: "solde",
          sections,
          editorLines: [...baseLines.map((l) => ({ ...l })), ...deductions],
          remise,
        };
      }
    }

    const invoicedTtc = sumAlreadyInvoicedTtcForDevis(devisId);
    const targetTtc = Math.max(0, devis.amountTtc - invoicedTtc);
    const referenceTtc =
      fullTotals.totalTtc > 0.004 ? fullTotals.totalTtc : devis.amountTtc;
    const factor =
      referenceTtc > 0.004 ? targetTtc / referenceTtc : 1;
    const editorLines =
      factor >= 0.999 && factor <= 1.001
        ? baseLines.map((l) => ({ ...l }))
        : scaleEditorLines(baseLines, factor);

    return {
      ...base,
      docKind: "solde",
      sections,
      editorLines,
      remise,
    };
  }

  /* Acompte : une ligne par taux de TVA du devis (après remise), au centime, avec le vrai taux. */
  const pct = Math.min(100, Math.max(0, acomptePercent));
  const devisTotals = docTotals(
    baseLines.map((l) => ({ q: l.quantity, pu: l.unitPriceHt, tv: tvaZero ? 0 : l.tvaRate })),
    { remise, zeroTva: tvaZero },
  );
  const parts = devisTotals.rates.filter((r) => r.base > 0.004);
  const designation = `Acompte ${String(pct).replace(".", ",")} % sur devis ${devis.number}`;
  const stamp = Date.now();

  return {
    ...base,
    docKind: "acompte",
    sections: [{ id: "sec-default", title: "" }],
    editorLines: parts.map((part, i) => ({
      id: `line-invoice-${stamp}-${i}`,
      sectionId: "sec-default",
      articleId: null,
      designation:
        parts.length > 1
          ? `${designation} — part TVA ${String(part.r).replace(".", ",")} %`
          : designation,
      quantity: 1,
      unitPriceHt: r2((part.base * pct) / 100),
      tvaRate: tvaZero ? 0 : part.r,
      unite: "forfait",
    })),
    remise: { mode: "percent", value: 0 },
  };
}

export function canReleaseRetenueGarantie(factureId: string): boolean {
  const detail = getFactureDetail(factureId);
  if (!detail?.retenueGarantie) return false;
  return (
    !detail.retenueGarantie.released && detail.retenueGarantie.amount > 0.004
  );
}

export function createRetenueGarantieReleaseFacture(
  factureId: string,
): string | undefined {
  const source = getFactureDetail(factureId);
  if (!source?.retenueGarantie || source.retenueGarantie.released) {
    return undefined;
  }
  const ttc = source.retenueGarantie.amount;
  if (ttc <= 0.004) return undefined;
  const autoliq = source.billingOptions?.autoliquidationTva === true;
  const effectiveRate =
    autoliq || source.totalHt <= 0.004
      ? 0
      : roundCents((source.tva / source.totalHt) * 100);
  const unitPriceHt = roundCents(ttc / (1 + effectiveRate / 100));
  const tvaAmount = roundCents(ttc - unitPriceHt);
  const tvaByRate: FactureDraftTotalsInput["tvaByRate"] =
    effectiveRate === 0
      ? {}
      : effectiveRate === 10
        ? { "10": tvaAmount }
        : effectiveRate === 5.5
          ? { "5.5": tvaAmount }
          : { "20": tvaAmount };
  const id = addFactureDraft({
    clientName: source.clientName,
    client: source.client,
    chantierName: source.chantierName,
    subject:
      source.lines[0]?.designation ?? "Libération retenue de garantie",
    docKind: "simple",
    dueAt: defaultDueIsoFallback(),
    lines: [
      {
        designation: `Libération retenue de garantie – facture ${source.number}`,
        quantity: 1,
        unitPriceHt,
        tvaRate: effectiveRate,
      },
    ],
    sections: [{ id: "sec-default", title: "" }],
    remise: { mode: "percent", value: 0 },
    totals: {
      totalHtBrut: unitPriceHt,
      totalHtNet: unitPriceHt,
      tvaByRate,
      totalTtc: roundCents(ttc),
    },
    sourceDevisId: source.sourceDevisId,
    sourceDevisNumber: source.devisNumber,
    billingOptions: source.billingOptions
      ? { ...source.billingOptions, retenueGarantieEnabled: false }
      : undefined,
    currency: getFactureCurrency(source.id),
  });

  const listItem = USER_FACTURES.find((f) => f.id === id);
  if (listItem) {
    listItem.typeLabel = "Libération retenue";
    listItem.amountTtc = roundCents(ttc);
  }

  const extra = USER_FACTURE_EXTRA[id];
  if (extra) {
    USER_FACTURE_EXTRA[id] = {
      ...extra,
      statusHeader: "Émise",
      history: [
        {
          kind: "emise",
          label: "Émise",
          date: formatFactureHistoryStamp(new Date()),
        },
      ],
    };
  }

  const sourceExtra = USER_FACTURE_EXTRA[factureId];
  if (sourceExtra?.retenueGarantie) {
    USER_FACTURE_EXTRA[factureId] = {
      ...sourceExtra,
      retenueGarantie: {
        ...sourceExtra.retenueGarantie,
        released: true,
        releaseFactureId: id,
      },
    };
  }

  queuePersistFacture(id, "update");
  notifyFactureStore();
  return id;
}

/** Montant TTC déjà crédité par des avoirs (brouillons compris) sur une facture. */
function creditedTtcForFacture(factureId: string): number {
  let sum = 0;
  for (const f of USER_FACTURES) {
    if (f.factureType !== "avoir") continue;
    if (USER_FACTURE_EXTRA[f.id]?.avoir?.sourceFactureId !== factureId) continue;
    sum += Math.abs(Number(f.amountTtc) || 0);
  }
  return roundMoney(sum);
}

/** Reste qu'un avoir peut encore créditer (TTC de la facture − avoirs déjà faits). */
export function creditableTtcForFacture(factureId: string): number {
  const base = USER_FACTURES.find((f) => f.id === factureId);
  if (!base) return 0;
  return roundMoney(Math.max(0, Math.abs(Number(base.amountTtc) || 0) - creditedTtcForFacture(factureId)));
}

export function canCreateAvoirFromFacture(factureId: string): boolean {
  const detail = getFactureDetail(factureId);
  if (!detail) return false;
  if (detail.factureType === "avoir") return false;
  if (detail.statusHeader === "Annulée") return false;
  if (!factureHasOfficialNumero(detail.number)) return false;
  return creditableTtcForFacture(factureId) > 0.004;
}

export type AvoirBillableLine = {
  key: string;
  designation: string;
  quantity: number;
  maxUnitPriceHt: number;
  tvaRate: number;
};

/** Lignes créditables : HT net de remise, au vrai taux, réduites au reste non encore crédité. */
export function getAvoirBillableLinesForFacture(
  factureId: string,
): AvoirBillableLine[] {
  const detail = getFactureDetail(factureId);
  if (!detail) return [];
  const zero = factureZeroTva(detail.billingOptions);
  const positive = detail.lines.filter((l) => r2(l.quantity * l.unitPriceHt) > 0);
  const posBrut = r2(positive.reduce((a, l) => a + r2(l.quantity * l.unitPriceHt), 0));
  const remise = detail.draftForm?.remise
    ? docTotals(
        detail.lines.map((l) => ({ q: l.quantity, pu: l.unitPriceHt, tv: l.tvaRate ?? 20 })),
        { remise: detail.draftForm.remise },
      ).remise
    : 0;
  const netRatio = posBrut > 0 ? Math.max(0, (posBrut - remise) / posBrut) : 1;
  const items = positive.map((l, index) => {
    const rate = zero ? 0 : (l.tvaRate ?? detail.fallbackTvaRate ?? 20);
    const net = r2(r2(l.quantity * l.unitPriceHt) * netRatio);
    return { key: `line-${index}`, designation: l.designation, quantity: l.quantity, net, rate };
  });
  const posTtc = items.reduce((a, x) => a + x.net * (1 + x.rate / 100), 0);
  const left = creditableTtcForFacture(factureId);
  const factor = posTtc > 0.004 ? Math.min(1, left / posTtc) : 0;
  return items.map((x) => ({
    key: x.key,
    designation: x.designation,
    quantity: x.quantity,
    maxUnitPriceHt: r2(x.net * factor),
    tvaRate: x.rate,
  }));
}

export type PartialAvoirLineSelection = {
  key: string;
  enabled: boolean;
  amountHt: number;
};

export type AvoirPreview = {
  lines: FactureLine[];
  totalHt: number;
  tva: number;
  totalTtc: number;
  invalid: boolean;
};

function buildAvoirFromPositiveAmounts(
  items: { designation: string; quantity: number; amountHt: number; tvaRate: number }[],
): AvoirPreview {
  const lines: FactureLine[] = [];
  for (const item of items) {
    const ht = roundCents(item.amountHt);
    if (ht <= 0) continue;
    /* Une ligne par poste, quantité 1 : le montant crédité est exact quelle que soit la quantité d'origine. */
    const q = item.quantity;
    const qLabel = Number.isInteger(q) ? String(q) : String(q).replace(".", ",");
    lines.push({
      designation: q !== 1 ? `${item.designation} (quantité facturée ${qLabel})` : item.designation,
      quantity: 1,
      unitPriceHt: -ht,
      tvaRate: item.tvaRate,
      unite: "forfait",
    });
  }
  if (lines.length === 0) {
    return { lines: [], totalHt: 0, tva: 0, totalTtc: 0, invalid: true };
  }
  const t = docTotals(lines.map((l) => ({ q: l.quantity, pu: l.unitPriceHt, tv: l.tvaRate ?? 20 })));
  return { lines, totalHt: t.ht, tva: t.tva, totalTtc: t.ttc, invalid: false };
}

export function previewPartialAvoir(
  factureId: string,
  selection: PartialAvoirLineSelection[],
): AvoirPreview | null {
  const billable = getAvoirBillableLinesForFacture(factureId);
  if (!billable.length) return null;
  const byKey = new Map(selection.map((s) => [s.key, s]));
  let invalid = false;
  const items = billable
    .map((line) => {
      const pick = byKey.get(line.key);
      if (!pick?.enabled) return null;
      const amountHt = roundCents(pick.amountHt);
      if (amountHt <= 0 || amountHt > line.maxUnitPriceHt + 0.001) {
        invalid = true;
      }
      return {
        designation: line.designation,
        quantity: line.quantity,
        amountHt: Math.min(line.maxUnitPriceHt, Math.max(0, amountHt)),
        tvaRate: line.tvaRate,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x != null && x.amountHt > 0);
  const preview = buildAvoirFromPositiveAmounts(items);
  const overCredit = Math.abs(preview.totalTtc) > creditableTtcForFacture(factureId) + 0.01;
  return { ...preview, invalid: preview.invalid || invalid || overCredit };
}

function patchSourceFactureAfterAvoir(
  sourceFactureId: string,
  avoirId: string,
  isTotal: boolean,
  avoirTtc: number,
): void {
  const source = getFactureDetail(sourceFactureId);
  if (!source) return;
  const avoirAbs = Math.abs(avoirTtc);
  const prevIds =
    USER_FACTURE_EXTRA[sourceFactureId]?.linkedAvoirIds ??
    FACTURE_ORIGIN_PATCHES[sourceFactureId]?.linkedAvoirIds ??
    [];
  const linkedAvoirIds = [...prevIds, avoirId];
  const fullyCredited = isTotal || creditableTtcForFacture(sourceFactureId) <= 0.004;
  const patch = {
    linkedAvoirIds,
    linkedAvoirId: avoirId,
    remainingToPay: fullyCredited
      ? 0
      : Math.max(0, roundCents(source.remainingToPay - avoirAbs)),
    statusHeader: fullyCredited ? "Annulée" : source.statusHeader,
  };
  if (USER_FACTURE_EXTRA[sourceFactureId]) {
    USER_FACTURE_EXTRA[sourceFactureId] = {
      ...USER_FACTURE_EXTRA[sourceFactureId],
      ...patch,
    };
  } else {
    FACTURE_ORIGIN_PATCHES[sourceFactureId] = {
      ...FACTURE_ORIGIN_PATCHES[sourceFactureId],
      ...patch,
    };
  }
}

function addAvoirRecord(
  source: FactureDetail,
  preview: AvoirPreview,
  isTotal: boolean,
  motif?: string,
): string {
  const now = new Date();
  const id = crypto.randomUUID();

  USER_FACTURES.push({
    id,
    number: "",
    clientName: source.clientName,
    initials: source.initials,
    amountTtc: preview.totalTtc,
    status: "a_encaisser",
    factureType: "avoir",
    typeLabel: "Avoir",
    devisNumber: source.devisNumber,
    dateLine: formatFactureDateShort(now),
  });

  const createdAt = now.toISOString();
  FACTURE_RUNTIME[id] = { createdAt };
  const editorLines: FactureEditorLineStored[] = preview.lines.map((l, index) => ({
    id: `line-avoir-${id}-${index}`,
    sectionId: "sec-default",
    articleId: null,
    designation: l.designation,
    quantity: l.quantity,
    unitPriceHt: l.unitPriceHt,
    tvaRate: l.tvaRate ?? 20,
    unite: l.unite || "forfait",
  }));

  USER_FACTURE_EXTRA[id] = {
    statusHeader: FACTURE_AVOIR_STATUS_LABEL,
    issuedAt: formatFactureDateLong(now),
    createdAt,
    dueAt: "—",
    paidAt: null,
    chantierName: source.chantierName,
    paymentMode: "—",
    alreadyPaid: 0,
    remainingToPay: 0,
    lines: preview.lines,
    history: [
      {
        kind: "emise",
        label: "Émis",
        date: formatFactureHistoryStamp(now),
      },
    ],
    sourceDevisId: source.sourceDevisId,
    client: source.client,
    adresseChantier: source.adresseChantier ?? null,
    draftForm: {
      subject: `Avoir sur facture ${source.number}`,
      sections: [{ id: "sec-default", title: "" }],
      remise: { mode: "percent", value: 0 },
      totals: { totalHtBrut: preview.totalHt, totalHtNet: preview.totalHt, tvaByRate: {}, totalTtc: preview.totalTtc },
      mentions: { paymentConditions: "", latePenalties: "", clientNote: motif?.trim() || "" },
      docKind: "avoir",
      editorLines,
      billingOptions: source.billingOptions,
      nature: source.nature,
      ...(getFactureCurrency(source.id) !== DEFAULT_DOC_CURRENCY
        ? { currency: getFactureCurrency(source.id) }
        : {}),
    },
    avoir: {
      sourceFactureId: source.id,
      sourceFactureNumber: source.number,
      motif: motif?.trim() || undefined,
      isTotal,
      totalHt: preview.totalHt,
      tva: preview.tva,
      totalTtc: preview.totalTtc,
    },
  };

  patchSourceFactureAfterAvoir(
    source.id,
    id,
    isTotal,
    preview.totalTtc,
  );
  /* L'avoir est enregistré (lié à sa facture), puis émis : le serveur lui donne son numéro A-…,
     annule la facture d'origine si tout est crédité et arrête ses relances. La facture d'origine,
     déjà émise, n'est jamais réécrite depuis l'app. */
  void queuePersistFacture(id, "insert").then(async (saved) => {
    if (!saved) return;
    const fxFallback = lastKnownFxRates();
    const res = await api("/api/devis", { action: "facture_emit", facture_id: id, ...(fxFallback ? { fx_fallback: fxFallback } : {}) });
    if (!res.ok) {
      reportPersistError(
        (res as { error?: string }).error || "L'avoir est enregistré mais n'a pas pu être émis. Réessaie depuis sa fiche.",
      );
    }
    await refreshFactureFromSupabase(id);
    await refreshFactureFromSupabase(source.id);
  });
  notifyFactureStore();
  return id;
}

export function createTotalAvoirFromFacture(
  sourceFactureId: string,
  motif?: string,
): string | undefined {
  if (!canCreateAvoirFromFacture(sourceFactureId)) return undefined;
  const source = getFactureDetail(sourceFactureId);
  if (!source) return undefined;
  const billable = getAvoirBillableLinesForFacture(sourceFactureId);
  const items = billable.map((line) => ({
    designation: line.designation,
    quantity: line.quantity,
    amountHt: line.maxUnitPriceHt,
    tvaRate: line.tvaRate,
  }));
  /* Avoir total = exactement le reste à créditer : ajustement au centime sur la dernière ligne si l'arrondi de TVA décale. */
  const left = creditableTtcForFacture(sourceFactureId);
  let preview = buildAvoirFromPositiveAmounts(items);
  for (let i = 0; i < 12 && items.length > 0 && !preview.invalid; i += 1) {
    const diff = roundCents(Math.abs(preview.totalTtc) - left);
    if (diff === 0) break;
    const last = items[items.length - 1]!;
    const step = diff > 0 ? -0.01 : 0.01;
    const nextHt = roundCents(last.amountHt + step);
    if (nextHt <= 0) break;
    const candidate = buildAvoirFromPositiveAmounts([...items.slice(0, -1), { ...last, amountHt: nextHt }]);
    /* On ne dépasse jamais le reste : un centime de moins vaut mieux qu'un centime de trop. */
    if (diff < 0 && Math.abs(candidate.totalTtc) > left + 0.004) break;
    items[items.length - 1] = { ...last, amountHt: nextHt };
    preview = candidate;
  }
  if (preview.invalid || preview.totalTtc >= 0) return undefined;
  if (Math.abs(preview.totalTtc) > left + 0.004) return undefined;
  const isTotal = creditedTtcForFacture(sourceFactureId) <= 0.004;
  return addAvoirRecord(source, preview, isTotal, motif);
}

export function createPartialAvoirFromFacture(
  sourceFactureId: string,
  selection: PartialAvoirLineSelection[],
  motif?: string,
): string | undefined {
  if (!canCreateAvoirFromFacture(sourceFactureId)) return undefined;
  const source = getFactureDetail(sourceFactureId);
  if (!source) return undefined;
  const preview = previewPartialAvoir(sourceFactureId, selection);
  if (!preview || preview.invalid || preview.totalTtc >= 0) return undefined;
  return addAvoirRecord(source, preview, false, motif);
}

export function factureDeletionBlockedReason(id: string): string | null {
  const detail = getFactureDetail(id);
  if (!detail) return null;
  if (detail.factureType === "avoir") {
    return "Un avoir ne peut pas être supprimé.";
  }
  if (detail.statusHeader !== "Brouillon") {
    return "Une facture émise ne peut pas être supprimée. Crée un avoir pour l'annuler.";
  }
  return null;
}

/** Supprime un brouillon en base puis localement. Renvoie false (avec message d'erreur) si la base refuse. */
export async function deleteFacture(id: string): Promise<boolean> {
  const blocked = factureDeletionBlockedReason(id);
  if (blocked) {
    reportPersistError(blocked);
    return false;
  }
  if (USER_FACTURES.findIndex((f) => f.id === id) < 0) return false;
  /* Attend un éventuel enregistrement en cours pour ne pas recréer la ligne après suppression. */
  await flushFacturePersist(id);
  const { data, error } = await supabase
    .from("factures")
    .delete()
    .eq("id", id)
    .eq("statut", "brouillon")
    .is("numero", null)
    .select("id");
  if (error) {
    reportPersistError(`Suppression impossible : ${error.message}`);
    return false;
  }
  if (!data || data.length === 0) {
    const { data: still } = await supabase.from("factures").select("id").eq("id", id).maybeSingle();
    if (still) {
      reportPersistError("Suppression refusée : cette facture n'est plus un brouillon.");
      await refreshFactureFromSupabase(id);
      return false;
    }
  }
  const userIdx = USER_FACTURES.findIndex((f) => f.id === id);
  if (userIdx >= 0) USER_FACTURES.splice(userIdx, 1);
  delete USER_FACTURE_EXTRA[id];
  delete FACTURE_RUNTIME[id];
  notifyFactureStore();
  syncDevisLinksFromFactures();
  return true;
}

export function getAllFactures(): Facture[] {
  return USER_FACTURES.map(sanitizeFactureListItem);
}

function isFactureEmiseNonPayeeForEncaissement(facture: Facture): boolean {
  if (facture.status === "payee") return false;
  /* Un avoir ne s'encaisse pas. */
  if (facture.factureType === "avoir") return false;
  if (!String(facture.number ?? "").trim()) return false;
  const header = USER_FACTURE_EXTRA[facture.id]?.statusHeader;
  if (header === "Brouillon" || header === "Annulée") return false;
  return true;
}

/** Somme des total_ttc des factures émises non payées (bandeau Facturation). */
export function sumFacturesEmisesNonPayeesTtc(): number {
  return getAllFactures().reduce((acc, facture) => {
    if (!isFactureEmiseNonPayeeForEncaissement(facture)) return acc;
    const ttc = USER_FACTURE_EXTRA[facture.id]?.remainingToPay ?? (Number(facture.amountTtc) || 0);
    return roundMoney(acc + ttc);
  }, 0);
}

/** AD-110 · Même somme, séparée par monnaie (jamais d'addition entre monnaies). */
function sumByCurrency(factures: readonly Facture[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of factures) {
    const ttc = USER_FACTURE_EXTRA[f.id]?.remainingToPay ?? (Number(f.amountTtc) || 0);
    const c = getFactureCurrency(f.id);
    out[c] = roundMoney((out[c] ?? 0) + ttc);
  }
  return out;
}

/** Bandeau « À encaisser » : « 1 200 € », ou « 1 200 € + 300 CHF » si plusieurs monnaies. */
export function formatFacturesEmisesNonPayeesTtc(): string {
  return formatCurrencyTotals(
    sumByCurrency(getAllFactures().filter(isFactureEmiseNonPayeeForEncaissement)),
    (n) => formatFactureAmountTtc(n),
  );
}

export function resolveFactureClientContactId(
  detail: FactureDetail,
): string | undefined {
  return (
    detail.client?.contactId ??
    resolveContactIdByName(detail.clientName) ??
    (detail.sourceDevisId
      ? getDevisDetail(detail.sourceDevisId)?.client?.contactId
      : undefined)
  );
}

export type ClientFactureListItem = {
  id: string;
  number: string;
  label: string;
  amountTtc: number;
  status: FactureStatus;
};

export function listFacturesForClientContact(
  contactId: string,
): ClientFactureListItem[] {
  const needle = contactId.trim();
  return getAllFactures()
    .map((f) => ({ base: f, detail: getFactureDetail(f.id) }))
    .filter(
      ({ detail }) =>
        detail && resolveFactureClientContactId(detail) === needle,
    )
    .map(({ base, detail }) => ({
      id: base.id,
      number: base.number,
      label: base.typeLabel,
      amountTtc: base.amountTtc,
      status: base.status,
    }))
    .sort((a, b) =>
      formatFactureDisplayNumber(b.number).localeCompare(
        formatFactureDisplayNumber(a.number),
        "fr",
      ),
    );
}

export function sumClientUnpaidTtc(contactId: string): number {
  const needle = contactId.trim();
  /* AD-95 · même règle que le bandeau « À encaisser » : ni brouillons, ni factures annulées, ni avoirs. */
  return getAllFactures()
    .filter(isFactureEmiseNonPayeeForEncaissement)
    .filter((f) => {
      const detail = getFactureDetail(f.id);
      return detail && resolveFactureClientContactId(detail) === needle;
    })
    .reduce(
      (acc, f) =>
        roundMoney(acc + (USER_FACTURE_EXTRA[f.id]?.remainingToPay ?? f.amountTtc)),
      0,
    );
}

/** AD-110 · Impayés d'un client, séparés par monnaie : « 1 200 € + 300 CHF ». */
export function formatClientUnpaidTtc(contactId: string): string {
  const needle = contactId.trim();
  return formatCurrencyTotals(
    sumByCurrency(
      getAllFactures()
        .filter(isFactureEmiseNonPayeeForEncaissement)
        .filter((f) => {
          const detail = getFactureDetail(f.id);
          return detail && resolveFactureClientContactId(detail) === needle;
        }),
    ),
    (n) => formatFactureAmountTtc(n),
  );
}

function formatFactureHistoryStamp(d: Date): string {
  const date = fmtDate(d, "fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const time = fmtTime(d, "fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${date} · ${time}`;
}

export function createFactureFromDevis(
  devisId: string,
  mode: DevisInvoiceMode,
  acomptePercent = 30,
): string | undefined {
  const devis = getDevisDetail(devisId);
  if (!devis) return undefined;
  if (
    mode === "solde" &&
    devis.status === "facture" &&
    devis.linkedFactureId
  ) {
    return devis.linkedFactureId;
  }

  const seed = getFactureSeedFromDevis(devisId, mode, acomptePercent);
  if (!seed) return undefined;

  const lines: FactureDraftLineInput[] = seed.editorLines.map((l) => ({
    designation: l.designation,
    quantity: l.quantity,
    unitPriceHt: l.unitPriceHt,
    tvaRate: l.tvaRate,
    sectionId: l.sectionId,
  }));
  const billingOptions = seed.billingOptions ?? billingOptionsFromDevisId(seed.sourceDevisId);

  const id = addFactureDraft({
    clientName: seed.clientName,
    client: seed.client,
    chantierName: seed.chantierName,
    subject: seed.subject,
    docKind: seed.docKind,
    dueAt: seed.dueAtIso,
    lines,
    sections: seed.sections,
    remise: seed.remise,
    sourceDevisId: seed.sourceDevisId,
    sourceDevisNumber: seed.sourceDevisNumber,
    billingOptions,
    currency: seed.currency,
    editorSnapshot: {
      editorLines: seed.editorLines,
      paymentForm: seed.paymentForm,
      penaltiesForm: seed.penaltiesForm,
      docPhotos: seed.docPhotos,
      clientNote: seed.clientNote,
    },
    mentions: {
      paymentConditions: "",
      latePenalties: "",
      clientNote: seed.clientNote,
    },
  });

  const created = getFactureDetail(id);
  if (seed.sourceDevisId && created?.number) {
    recordDevisFactureCreated(seed.sourceDevisId, created.number);
  }
  if (mode === "solde" && seed.sourceDevisId) {
    markDevisInvoiced(seed.sourceDevisId, id);
  }

  const extra = USER_FACTURE_EXTRA[id];
  if (extra) {
    USER_FACTURE_EXTRA[id] = {
      ...extra,
      statusHeader: "Émise",
      sourceDevisId: seed.sourceDevisId,
      history: [
        {
          kind: "emise",
          label: "Émise",
          date: formatFactureHistoryStamp(new Date()),
        },
      ],
    };
  }

  applyRetenueGarantieToFactureExtra(id, getFactureDetail(id)?.amountTtc ?? 0, billingOptions);

  queuePersistFacture(id, "update");
  notifyFactureStore();
  return id;
}

/** Lignes, totaux et montant de la facture recalculés au centime depuis les lignes de l'éditeur. */
function syncFactureAmounts(id: string, input: AddFactureDraftInput): number {
  const extra = USER_FACTURE_EXTRA[id];
  const list = USER_FACTURES.find((f) => f.id === id);
  if (!extra || !list) return 0;
  const editor = canonicalEditorLines(id, input);
  const lines = editorLinesToStoreLines(editor);
  const form = extra.draftForm;
  const calc = factureCalc(lines, form?.remise, form?.billingOptions ?? input.billingOptions);
  const tvaByRate: FactureDraftTotalsInput["tvaByRate"] = {};
  for (const rate of calc.rates) {
    if (rate.r === 0) continue;
    tvaByRate[String(rate.r) as "20" | "10" | "5.5"] = rate.tva;
  }
  if (form) {
    extra.draftForm = {
      ...form,
      editorLines: editor,
      billingOptions: form.billingOptions ?? input.billingOptions,
      totals: { totalHtBrut: calc.brut, totalHtNet: calc.ht, tvaByRate, totalTtc: calc.ttc },
    };
  }
  extra.lines = lines;
  extra.remainingToPay = r2(calc.ttc - calc.retenue);
  list.amountTtc = calc.ttc;
  return calc.ttc;
}

export function addFactureDraft(input: AddFactureDraftInput): string {
  const now = new Date();
  const id = crypto.randomUUID();
  const { factureType, typeLabel } = factureTypeFromKind(input.docKind);
  const amountTtc = input.totals?.totalTtc ?? factureAmountTtc(input.lines);
  const subject =
    input.subject?.trim() ||
    input.lines[0]?.designation.trim() ||
    "Nouvelle facture";

  const draftForm = buildFactureDraftForm(input, subject);
  const storeLines: FactureLine[] = input.lines.map((l) => ({
    designation: l.designation,
    quantity: l.quantity,
    unitPriceHt: l.unitPriceHt,
  }));

  USER_FACTURES.push({
    id,
    number: "",
    clientName: input.clientName,
    initials: initialsFromClientName(input.clientName),
    amountTtc,
    status: "a_encaisser",
    factureType,
    typeLabel,
    devisNumber: input.sourceDevisNumber?.trim() || "—",
    dateLine: formatFactureDateShort(now),
  });

  const createdAt = now.toISOString();
  FACTURE_RUNTIME[id] = { createdAt };

  USER_FACTURE_EXTRA[id] = {
    statusHeader: "Brouillon",
    issuedAt: formatFactureDateLong(now),
    createdAt,
    dueAt: formatDueFromIso(input.dueAt),
    paidAt: null,
    chantierName: input.chantierName ?? null,
    paymentMode: "—",
    alreadyPaid: 0,
    remainingToPay: amountTtc,
    lines: storeLines,
    history: [],
    client:
      input.client ??
      (input.sourceDevisId
        ? getDevisDetail(input.sourceDevisId)?.client
        : undefined) ??
      clientSnapshotForName(input.clientName),
    ...(draftForm ? { draftForm } : {}),
  };
  const exactTtc = syncFactureAmounts(id, input);

  applyRetenueGarantieToFactureExtra(
    id,
    exactTtc,
    input.billingOptions ?? draftForm?.billingOptions,
  );

  queuePersistFacture(id, "insert", input);
  notifyFactureStore();
  return id;
}

export function updateFactureFromDraft(
  id: string,
  input: AddFactureDraftInput,
): boolean {
  const detail = getFactureDetail(id);
  if (!detail || detail.statusHeader !== "Brouillon") return false;
  const userIdx = USER_FACTURES.findIndex((f) => f.id === id);
  if (userIdx < 0) return false;
  const extra = USER_FACTURE_EXTRA[id];
  if (!extra) return false;

  const subject =
    input.subject?.trim() ||
    input.lines[0]?.designation.trim() ||
    "Facture";
  const draftForm = buildFactureDraftForm(input, subject);
  const { factureType, typeLabel } = factureTypeFromKind(input.docKind);
  const amountTtc = input.totals?.totalTtc ?? factureAmountTtc(input.lines);
  const storeLines: FactureLine[] = input.lines.map((l) => ({
    designation: l.designation,
    quantity: l.quantity,
    unitPriceHt: l.unitPriceHt,
  }));

  USER_FACTURES[userIdx] = {
    ...USER_FACTURES[userIdx]!,
    clientName: input.clientName,
    initials: initialsFromClientName(input.clientName),
    amountTtc,
    factureType,
    typeLabel,
    devisNumber: input.sourceDevisNumber?.trim() || USER_FACTURES[userIdx]!.devisNumber,
  };

  USER_FACTURE_EXTRA[id] = {
    ...extra,
    dueAt: formatDueFromIso(input.dueAt),
    chantierName: input.chantierName ?? null,
    lines: storeLines,
    remainingToPay: amountTtc,
    client:
      input.client ??
      clientSnapshotForName(input.clientName),
    sourceDevisId: input.sourceDevisId ?? extra.sourceDevisId,
    ...(draftForm ? { draftForm } : {}),
  };
  const exactTtc = syncFactureAmounts(id, input);

  applyRetenueGarantieToFactureExtra(
    id,
    exactTtc,
    input.billingOptions ?? draftForm?.billingOptions,
  );

  queuePersistFacture(id, "update", input);
  notifyFactureStore();
  return true;
}

export function getUserFactures(): readonly Facture[] {
  return USER_FACTURES;
}

export function listFactureNumbers(): string[] {
  return getAllFactures().map((f) => f.number);
}

seedNumerotationFromExisting(listFactureNumbers());