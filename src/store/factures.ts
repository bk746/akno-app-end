import {
  allocateNextDocumentNumber,
  seedNumerotationFromExisting,
} from "../lib/numerotation";
import {
  clientSnapshotForName,
  computeRetenueGarantieAmount,
  clampRetenueRatePercent,
  resolveContactIdByName,
  resolveDocumentClientContactId,
  type DevisClientSnapshot,
  type DocumentBillingOptions,
  getDevisDetail,
  getDevisNouveauDocSeed,
  markDevisInvoiced,
  recordDevisFactureCreated,
} from "./devis";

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
  /** ISO 8601 — indicateur « nouveau ». */
  createdAt?: string;
  /** ISO 8601 — première ouverture de fiche. */
  seenAt?: string;
};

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

/** Données de démo — 8 factures F-2026-030 à 037. */
export const DEMO_FACTURES: readonly Facture[] = [
  {
    id: "f-037",
    number: "F-2026-037",
    clientName: "Émilie Morel",
    initials: "EM",
    amountTtc: 1_446,
    status: "a_encaisser",
    factureType: "acompte",
    typeLabel: "Acompte 30 %",
    devisNumber: "D-2026-047",
    dateLine: "5 déc.",
  },
  {
    id: "f-036",
    number: "F-2026-036",
    clientName: "SARL Alpes Chauffage",
    initials: "AC",
    amountTtc: 5_580,
    status: "payee",
    factureType: "acompte",
    typeLabel: "Acompte 30 %",
    devisNumber: "D-2026-046",
    dateLine: "payée le 26 nov.",
  },
  {
    id: "f-035",
    number: "F-2026-035",
    clientName: "Lucien Girard",
    initials: "LG",
    amountTtc: 702,
    status: "a_encaisser",
    factureType: "acompte",
    typeLabel: "Acompte 30 %",
    devisNumber: "D-2026-045",
    dateLine: "10 déc.",
  },
  {
    id: "f-034",
    number: "F-2026-034",
    clientName: "Mairie d'Annecy-le-Vieux",
    initials: "MA",
    amountTtc: 4_320,
    status: "a_encaisser",
    factureType: "situation",
    typeLabel: "Situation n°1",
    devisNumber: "D-2026-044",
    dateLine: "8 déc.",
  },
  {
    id: "f-033",
    number: "F-2026-033",
    clientName: "Hôtel du Lac",
    initials: "HL",
    amountTtc: 2_826,
    status: "payee",
    factureType: "situation",
    typeLabel: "Situation n°1",
    devisNumber: "D-2026-040",
    dateLine: "payée le 18 nov.",
  },
  {
    id: "f-032",
    number: "F-2026-032",
    clientName: "Caroline Perrier",
    initials: "CP",
    amountTtc: 2_154,
    status: "en_retard",
    factureType: "acompte",
    typeLabel: "Acompte 30 %",
    devisNumber: "D-2026-043",
    dateLine: "15 nov.",
  },
  {
    id: "f-031",
    number: "F-2026-031",
    clientName: "Résidence Les Érables",
    initials: "RE",
    amountTtc: 645,
    status: "en_retard",
    factureType: "solde",
    typeLabel: "Solde",
    devisNumber: "D-2026-042",
    dateLine: "12 nov.",
  },
  {
    id: "f-030",
    number: "F-2026-030",
    clientName: "Thomas Barnier",
    initials: "TB",
    amountTtc: 380,
    status: "payee",
    factureType: "solde",
    typeLabel: "Solde",
    devisNumber: "D-2026-041",
    dateLine: "payée le 10 nov.",
  },
] as const;

const FACTURE_EXTRA: Record<
  string,
  Omit<
    FactureDetail,
    keyof Facture | "totalHt" | "tva" | "lines" | "amountTtc"
  > & {
    lines: readonly FactureLine[];
    draftForm?: FactureDraftFormData;
    linkedAvoirIds?: string[];
  }
> = {
  "f-037": {
    statusHeader: "À encaisser",
    issuedAt: "28 nov. 2026",
    dueAt: "5 déc. 2026",
    paidAt: null,
    chantierName: "Rénovation SDB · Morel",
    paymentMode: "Virement",
    alreadyPaid: 0,
    remainingToPay: 1_446,
    lines: [
      {
        designation: "Acompte sur rénovation salle de bain",
        quantity: 1,
        unitPriceHt: 1_205,
      },
    ],
    history: [
      { kind: "emise", label: "Émise", date: "28 nov. 2026 · 10:02" },
      { kind: "envoyee", label: "Envoyée", date: "28 nov. 2026 · 10:15" },
    ],
  },
  "f-036": {
    statusHeader: "Payée",
    issuedAt: "25 nov. 2026",
    dueAt: "5 déc. 2026",
    paidAt: "26 nov. 2026",
    chantierName: "PAC air/eau · Cavalli",
    paymentMode: "Virement",
    alreadyPaid: 5_580,
    remainingToPay: 0,
    lines: [
      {
        designation: "Acompte pose pompe à chaleur",
        quantity: 1,
        unitPriceHt: 4_650,
      },
    ],
    history: [
      { kind: "emise", label: "Émise", date: "25 nov. 2026 · 09:40" },
      { kind: "envoyee", label: "Envoyée", date: "25 nov. 2026 · 11:00" },
      { kind: "ouverte", label: "Ouverte", date: "25 nov. 2026 · 15:22" },
      { kind: "payee", label: "Payée", date: "26 nov. 2026 · 08:55" },
    ],
  },
  "f-035": {
    statusHeader: "À encaisser",
    issuedAt: "26 nov. 2026",
    dueAt: "10 déc. 2026",
    paidAt: null,
    chantierName: null,
    paymentMode: "Chèque",
    alreadyPaid: 0,
    remainingToPay: 702,
    lines: [
      {
        designation: "Acompte mise aux normes tableau",
        quantity: 1,
        unitPriceHt: 585,
      },
    ],
    history: [
      { kind: "emise", label: "Émise", date: "26 nov. 2026 · 14:10" },
      { kind: "envoyee", label: "Envoyée", date: "26 nov. 2026 · 14:25" },
      { kind: "ouverte", label: "Ouverte", date: "27 nov. 2026 · 07:18" },
    ],
  },
  "f-034": {
    statusHeader: "À encaisser",
    issuedAt: "24 nov. 2026",
    dueAt: "8 déc. 2026",
    paidAt: null,
    chantierName: "Éclairage Fier · Annecy-le-Vieux",
    paymentMode: "Virement",
    alreadyPaid: 2_160,
    remainingToPay: 4_320,
    lines: [
      {
        designation: "Situation n°1 — fourniture projecteurs",
        quantity: 12,
        unitPriceHt: 210,
      },
      {
        designation: "Pose préparatoire mâts",
        quantity: 1,
        unitPriceHt: 1_680,
      },
    ],
    history: [
      { kind: "emise", label: "Émise", date: "24 nov. 2026 · 16:00" },
      { kind: "envoyee", label: "Envoyée", date: "24 nov. 2026 · 16:12" },
    ],
  },
  "f-033": {
    statusHeader: "Payée",
    issuedAt: "12 nov. 2026",
    dueAt: "26 nov. 2026",
    paidAt: "18 nov. 2026",
    chantierName: "Sanitaires RDC · Hôtel du Lac",
    paymentMode: "Virement",
    alreadyPaid: 2_826,
    remainingToPay: 0,
    lines: [
      {
        designation: "Situation n°1 — plomberie sanitaires",
        quantity: 1,
        unitPriceHt: 2_355,
      },
    ],
    history: [
      { kind: "emise", label: "Émise", date: "12 nov. 2026 · 11:30" },
      { kind: "envoyee", label: "Envoyée", date: "12 nov. 2026 · 11:45" },
      { kind: "ouverte", label: "Ouverte", date: "13 nov. 2026 · 09:05" },
      { kind: "payee", label: "Payée", date: "18 nov. 2026 · 16:40" },
    ],
  },
  "f-032": {
    statusHeader: "En retard de 15 j",
    issuedAt: "28 oct. 2026",
    dueAt: "15 nov. 2026",
    paidAt: null,
    chantierName: "Terrasse bois · Perrier",
    paymentMode: "Virement",
    alreadyPaid: 0,
    remainingToPay: 2_154,
    lines: [
      {
        designation: "Acompte extension terrasse",
        quantity: 1,
        unitPriceHt: 1_795,
      },
    ],
    history: [
      { kind: "emise", label: "Émise", date: "28 oct. 2026 · 09:00" },
      { kind: "envoyee", label: "Envoyée", date: "28 oct. 2026 · 09:20" },
      { kind: "relancee", label: "Relancée", date: "20 nov. 2026 · 10:00" },
    ],
  },
  "f-031": {
    statusHeader: "En retard de 12 j",
    issuedAt: "20 oct. 2026",
    dueAt: "12 nov. 2026",
    paidAt: null,
    chantierName: null,
    paymentMode: "Prélèvement",
    alreadyPaid: 322,
    remainingToPay: 323,
    lines: [
      {
        designation: "Solde contrat entretien VMC",
        quantity: 1,
        unitPriceHt: 537,
      },
    ],
    history: [
      { kind: "emise", label: "Émise", date: "20 oct. 2026 · 14:30" },
      { kind: "envoyee", label: "Envoyée", date: "20 oct. 2026 · 14:45" },
      { kind: "ouverte", label: "Ouverte", date: "22 oct. 2026 · 11:10" },
      { kind: "relancee", label: "Relancée", date: "25 nov. 2026 · 09:15" },
    ],
  },
  "f-030": {
    statusHeader: "Payée",
    issuedAt: "8 nov. 2026",
    dueAt: "22 nov. 2026",
    paidAt: "10 nov. 2026",
    chantierName: null,
    paymentMode: "Carte bancaire",
    alreadyPaid: 380,
    remainingToPay: 0,
    lines: [
      {
        designation: "Solde dépannage fuite corniche",
        quantity: 1,
        unitPriceHt: 317,
      },
    ],
    history: [
      { kind: "emise", label: "Émise", date: "8 nov. 2026 · 08:05" },
      { kind: "envoyee", label: "Envoyée", date: "8 nov. 2026 · 08:20" },
      { kind: "payee", label: "Payée", date: "10 nov. 2026 · 17:30" },
    ],
  },
};

function sumLinesHt(lines: readonly FactureLine[]): number {
  return lines.reduce((acc, l) => acc + l.quantity * l.unitPriceHt, 0);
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

const FACTURE_NEW_MAX_AGE_MS = 24 * 60 * 60 * 1000;

type FactureRuntimePatch = {
  seenAt?: string;
  createdAt?: string;
};

const FACTURE_RUNTIME: Record<string, FactureRuntimePatch> = {};

export function getFactureDetail(id: string): FactureDetail | undefined {
  const base =
    DEMO_FACTURES.find((f) => f.id === id) ??
    USER_FACTURES.find((f) => f.id === id);
  const extra = FACTURE_EXTRA[id] ?? USER_FACTURE_EXTRA[id];
  if (!base || !extra) return undefined;
  const patch = FACTURE_ORIGIN_PATCHES[id];
  const runtime = FACTURE_RUNTIME[id];
  const totalHt = sumLinesHt(extra.lines);
  const tva = base.amountTtc - totalHt;
  const client =
    extra.client ??
    (extra.sourceDevisId
      ? getDevisDetail(extra.sourceDevisId)?.client
      : undefined) ??
    clientSnapshotForName(base.clientName);

  return {
    ...base,
    ...extra,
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
    totalHt,
    tva,
    createdAt: runtime?.createdAt ?? extra.createdAt,
    seenAt: runtime?.seenAt ?? extra.seenAt,
  };
}

export function factureEmissionSortMs(id: string): number {
  const detail = getFactureDetail(id);
  if (!detail?.issuedAt) return 0;
  return parseFactureIssuedAtMs(detail.issuedAt);
}

export function factureEmissionShortLabel(id: string): string {
  const detail = getFactureDetail(id);
  const base = getAllFactures().find((f) => f.id === id);
  if (detail?.issuedAt) {
    return detail.issuedAt
      .replace(/\s+\d{4}$/, ".")
      .replace(/\s*\.\s*$/, ".")
      .trim();
  }
  if (!base) return "";
  if (base.status === "payee") {
    return base.dateLine.replace(/^payée le\s+/i, "").trim();
  }
  return base.dateLine.trim();
}

export function getRecentFacturesAndAvoirs(limit = 5): readonly Facture[] {
  return [...getAllFactures()]
    .sort((a, b) => factureEmissionSortMs(b.id) - factureEmissionSortMs(a.id))
    .slice(0, limit);
}

export function isFactureUnread(id: string, nowMs = Date.now()): boolean {
  const detail = getFactureDetail(id);
  if (!detail?.createdAt || detail.seenAt) return false;
  const created = Date.parse(detail.createdAt);
  if (Number.isNaN(created)) return false;
  return nowMs - created < FACTURE_NEW_MAX_AGE_MS;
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
  return true;
}

export function formatFactureAmountTtc(amount: number): string {
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? "−" : "";
  const digits = Math.abs(rounded).toString();
  const spaced = digits.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${sign}${spaced} €`;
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
  delayId: "reception" | "15" | "30" | "45fm" | "60";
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
  return Math.round(ttc);
}

function formatFactureDateShort(d: Date): string {
  return d
    .toLocaleDateString("fr-FR", { day: "numeric", month: "short" })
    .replace(/\.$/, "");
}

function formatFactureDateLong(d: Date): string {
  return d
    .toLocaleDateString("fr-FR", {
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
  if (!input.totals) return undefined;
  const emptyMentions: FactureDraftMentions = {
    paymentConditions: "",
    latePenalties: "",
    clientNote: "",
  };
  return {
    subject,
    sections: input.sections ?? [],
    remise: input.remise ?? { mode: "percent", value: 0 },
    totals: input.totals,
    mentions: input.mentions ?? emptyMentions,
    docKind: input.docKind,
    dueAt: input.dueAt,
    editorLines: input.editorSnapshot?.editorLines,
    paymentForm: input.editorSnapshot?.paymentForm,
    penaltiesForm: input.editorSnapshot?.penaltiesForm,
    docPhotos: input.editorSnapshot?.docPhotos,
    billingOptions: input.billingOptions,
  };
}

export function getFactureNouveauDocSeed(
  id: string,
): FactureNouveauDocSeed | undefined {
  const detail = getFactureDetail(id);
  const extra = FACTURE_EXTRA[id] ?? USER_FACTURE_EXTRA[id];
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
      tvaRate:
        detail.totalHt > 0.004
          ? Math.round((detail.tva / detail.totalHt) * 1000) / 10
          : 20,
      unite: "u",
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
  };
}

function defaultDueIsoFallback(): string {
  const d = new Date();
  d.setDate(d.getDate() + 30);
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
  const extra = FACTURE_EXTRA[factureId] ?? USER_FACTURE_EXTRA[factureId];
  return extra?.situation;
}

export function getSituationCountForDevis(devisId: string): number {
  const devis = getDevisDetail(devisId);
  if (!devis) return 0;
  return getAllFactures().filter((f) => {
    if (f.factureType !== "situation") return false;
    const extra = FACTURE_EXTRA[f.id] ?? USER_FACTURE_EXTRA[f.id];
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
      const extra = FACTURE_EXTRA[f.id] ?? USER_FACTURE_EXTRA[f.id];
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
      const extra = FACTURE_EXTRA[f.id] ?? USER_FACTURE_EXTRA[f.id];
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
    const extra = FACTURE_EXTRA[f.id] ?? USER_FACTURE_EXTRA[f.id];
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
      totalTtc: Math.round(situationTtc),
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
    editorSnapshot:
      seed.docPhotos.length > 0
        ? {
            editorLines: seed.editorLines,
            paymentForm: seed.paymentForm,
            docPhotos: seed.docPhotos,
            clientNote: seed.clientNote,
          }
        : undefined,
    mentions: {
      paymentConditions: "",
      latePenalties: "",
      clientNote: seed.clientNote,
    },
  });

  const listItem = USER_FACTURES.find((f) => f.id === id);
  if (listItem) {
    listItem.typeLabel = `Situation n°${preview.situationNumber}`;
    listItem.amountTtc = preview.totals.totalTtc;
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
    preview.totals.totalTtc,
    billingOptions,
  );

  const created = getFactureDetail(id);
  if (created?.number) {
    recordDevisFactureCreated(devisId, created.number);
  }
  if (preview.fullyBilled) {
    markDevisInvoiced(devisId, id);
  }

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
  const defaultTvaRate = billingOptions?.autoliquidationTva ? 0 : 20;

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
  };

  if (mode === "solde") {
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

  const pct = Math.min(100, Math.max(0, acomptePercent));
  const targetTtc = Math.round((devis.amountTtc * pct) / 100);
  const shareHt =
    fullTotals.totalTtc > 0
      ? (targetTtc * fullTotals.totalHtNet) / fullTotals.totalTtc
      : targetTtc / 1.2;
  const unitPriceHt = Math.round(shareHt * 100) / 100;
  const designation = `Acompte ${pct} % sur devis ${devis.number}`;

  return {
    ...base,
    docKind: "acompte",
    sections: [{ id: "sec-default", title: "" }],
    editorLines: [
      {
        id: `line-invoice-${Date.now()}`,
        sectionId: "sec-default",
        articleId: null,
        designation,
        quantity: 1,
        unitPriceHt,
        tvaRate: defaultTvaRate,
        unite: "u",
      },
    ],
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

  return id;
}

export function canCreateAvoirFromFacture(factureId: string): boolean {
  const detail = getFactureDetail(factureId);
  if (!detail) return false;
  if (detail.factureType === "avoir") return false;
  if (detail.statusHeader === "Annulée") return false;
  return true;
}

export type AvoirBillableLine = {
  key: string;
  designation: string;
  quantity: number;
  maxUnitPriceHt: number;
  tvaRate: number;
};

export function getAvoirBillableLinesForFacture(
  factureId: string,
): AvoirBillableLine[] {
  const detail = getFactureDetail(factureId);
  const extra = FACTURE_EXTRA[factureId] ?? USER_FACTURE_EXTRA[factureId];
  if (!detail) return [];
  const editorLines = extra?.draftForm?.editorLines;
  if (editorLines?.length) {
    return editorLines.map((line, index) => ({
      key: line.id || `line-${index}`,
      designation: line.designation,
      quantity: line.quantity,
      maxUnitPriceHt: roundCents(line.quantity * line.unitPriceHt),
      tvaRate: line.tvaRate,
    }));
  }
  const defaultTva =
    detail.totalHt > 0.004
      ? roundCents((detail.tva / detail.totalHt) * 100)
      : 20;
  return detail.lines.map((line, index) => ({
    key: `line-${index}`,
    designation: line.designation,
    quantity: line.quantity,
    maxUnitPriceHt: roundCents(line.quantity * line.unitPriceHt),
    tvaRate: defaultTva,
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
  if (items.length === 0) {
    return { lines: [], totalHt: 0, tva: 0, totalTtc: 0, invalid: true };
  }
  let posHt = 0;
  let posTva = 0;
  const lines: FactureLine[] = [];
  for (const item of items) {
    const ht = roundCents(item.amountHt);
    if (ht <= 0) continue;
    const tva = roundCents(ht * (item.tvaRate / 100));
    posHt += ht;
    posTva += tva;
    lines.push({
      designation: item.designation,
      quantity: item.quantity,
      unitPriceHt: roundCents(-ht / Math.max(item.quantity, 1)),
    });
  }
  if (lines.length === 0) {
    return { lines: [], totalHt: 0, tva: 0, totalTtc: 0, invalid: true };
  }
  posHt = roundCents(posHt);
  posTva = roundCents(posTva);
  const posTtc = roundCents(posHt + posTva);
  return {
    lines,
    totalHt: roundCents(-posHt),
    tva: roundCents(-posTva),
    totalTtc: roundCents(-posTtc),
    invalid: false,
  };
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
  return { ...preview, invalid: preview.invalid || invalid };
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
  const patch = {
    linkedAvoirIds,
    linkedAvoirId: avoirId,
    remainingToPay: isTotal
      ? 0
      : Math.max(0, roundCents(source.remainingToPay - avoirAbs)),
    statusHeader: isTotal ? "Annulée" : source.statusHeader,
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
  userFactureSeq += 1;
  const id = `f-user-${userFactureSeq}`;
  const number = allocateNextDocumentNumber("avoir", now.getFullYear());

  USER_FACTURES.push({
    id,
    number,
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
  const preview = buildAvoirFromPositiveAmounts(items);
  if (preview.invalid || preview.totalTtc >= 0) return undefined;
  return addAvoirRecord(source, preview, true, motif);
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

export function deleteFacture(id: string): boolean {
  if (factureDeletionBlockedReason(id)) return false;
  const userIdx = USER_FACTURES.findIndex((f) => f.id === id);
  if (userIdx < 0) return false;
  USER_FACTURES.splice(userIdx, 1);
  delete USER_FACTURE_EXTRA[id];
  return true;
}

export function getAllFactures(): Facture[] {
  return [...DEMO_FACTURES, ...USER_FACTURES];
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
    .sort((a, b) => b.number.localeCompare(a.number, "fr"));
}

export function sumClientUnpaidTtc(contactId: string): number {
  const needle = contactId.trim();
  return getAllFactures()
    .filter((f) => f.status !== "payee")
    .filter((f) => {
      const detail = getFactureDetail(f.id);
      return detail && resolveFactureClientContactId(detail) === needle;
    })
    .reduce((acc, f) => acc + f.amountTtc, 0);
}

function formatFactureHistoryStamp(d: Date): string {
  const date = d.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const time = d.toLocaleTimeString("fr-FR", {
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
  const computed = computeStoredLinesTtc(seed.editorLines, seed.remise);
  const totalHtBrut = seed.editorLines.reduce(
    (acc, l) => acc + l.quantity * l.unitPriceHt,
    0,
  );
  const soldeTargetTtc =
    mode === "solde"
      ? Math.max(0, devis.amountTtc - sumAlreadyInvoicedTtcForDevis(devisId))
      : computed.totalTtc;
  const totalTtc =
    mode === "solde" ? Math.round(soldeTargetTtc) : computed.totalTtc;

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
    totals: {
      totalHtBrut,
      totalHtNet: computed.totalHtNet,
      tvaByRate: { 20: computed.totalTva },
      totalTtc,
    },
    sourceDevisId: seed.sourceDevisId,
    sourceDevisNumber: seed.sourceDevisNumber,
    billingOptions,
    editorSnapshot:
      seed.docPhotos.length > 0
        ? {
            editorLines: seed.editorLines,
            paymentForm: seed.paymentForm,
            penaltiesForm: seed.penaltiesForm,
            docPhotos: seed.docPhotos,
            clientNote: seed.clientNote,
          }
        : undefined,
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

  applyRetenueGarantieToFactureExtra(id, totalTtc, billingOptions);

  return id;
}

export function addFactureDraft(input: AddFactureDraftInput): string {
  const now = new Date();
  userFactureSeq += 1;
  const id = `f-user-${userFactureSeq}`;
  const number = allocateNextDocumentNumber("facture", now.getFullYear());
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
    number,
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

  applyRetenueGarantieToFactureExtra(
    id,
    amountTtc,
    input.billingOptions ?? draftForm?.billingOptions,
  );

  return id;
}

export function getUserFactures(): readonly Facture[] {
  return USER_FACTURES;
}

export function listFactureNumbers(): string[] {
  return getAllFactures().map((f) => f.number);
}

seedNumerotationFromExisting(listFactureNumbers());