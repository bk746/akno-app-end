import { formatFactureAmountTtc } from "./factures";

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

/** 6 relances — alignées sur factures / devis existants. */
export const DEMO_RELANCES: readonly Relance[] = [
  {
    id: "r-601",
    clientName: "Caroline Perrier",
    initials: "CP",
    amountTtc: 2_154,
    bucket: "aujourdhui",
    docKind: "impaye",
    documentNumber: "F-2026-032",
    relanceIndex: 2,
    relanceTotal: 3,
    rightLine: "Auj.",
    rightAccentBlue: true,
  },
  {
    id: "r-602",
    clientName: "Résidence Les Érables",
    initials: "RE",
    amountTtc: 645,
    bucket: "aujourdhui",
    docKind: "impaye",
    documentNumber: "F-2026-031",
    relanceIndex: 3,
    relanceTotal: 3,
    rightLine: "Auj.",
    rightAccentBlue: true,
  },
  {
    id: "r-603",
    clientName: "Lucien Girard",
    initials: "LG",
    amountTtc: 702,
    bucket: "programmee",
    docKind: "impaye",
    documentNumber: "F-2026-035",
    relanceIndex: 1,
    relanceTotal: 2,
    rightLine: "8 déc.",
  },
  {
    id: "r-604",
    clientName: "SARL Alpes Chauffage",
    initials: "AC",
    amountTtc: 18_600,
    bucket: "programmee",
    docKind: "devis",
    documentNumber: "D-2026-046",
    relanceIndex: 1,
    relanceTotal: 3,
    rightLine: "12 déc.",
  },
  {
    id: "r-605",
    clientName: "Hôtel du Lac",
    initials: "HL",
    amountTtc: 2_826,
    bucket: "envoyee",
    docKind: "impaye",
    documentNumber: "F-2026-033",
    relanceIndex: 2,
    relanceTotal: 2,
    rightLine: "24 nov.",
  },
  {
    id: "r-606",
    clientName: "Mairie d'Annecy-le-Vieux",
    initials: "MA",
    amountTtc: 4_320,
    bucket: "envoyee",
    docKind: "devis",
    documentNumber: "D-2026-044",
    relanceIndex: 1,
    relanceTotal: 2,
    rightLine: "20 nov.",
  },
] as const;

const RELANCE_EXTRA: Record<
  string,
  Omit<RelanceDetail, keyof Relance>
> = {
  "r-601": {
    statusHeader: "Prévue aujourd'hui",
    linkedLabel: "Facture F-2026-032",
    channelLabel: "SMS",
    nextRelanceLabel: "Relance 3/3 · 8 déc.",
    messagePreview:
      "Bonjour Caroline, sauf erreur la facture F-2026-032 de 2 154 € reste impayée depuis le 15 nov. Merci de régulariser ou de nous indiquer un délai.",
    sentHistory: [
      { label: "Relance 1/3", date: "22 nov. 2026 · 09:14" },
    ],
  },
  "r-602": {
    statusHeader: "Prévue aujourd'hui",
    linkedLabel: "Facture F-2026-031",
    channelLabel: "E-mail",
    nextRelanceLabel: "Série terminée après envoi",
    messagePreview:
      "Madame, Monsieur, nous n'avons pas encore reçu le règlement du solde (645 €) pour la résidence Les Érables. Dernier rappel avant mise en demeure.",
    sentHistory: [
      { label: "Relance 1/3", date: "18 nov. 2026 · 16:02" },
      { label: "Relance 2/3", date: "26 nov. 2026 · 10:45" },
    ],
  },
  "r-603": {
    statusHeader: "Programmée",
    linkedLabel: "Facture F-2026-035",
    channelLabel: "E-mail",
    nextRelanceLabel: "8 déc. 2026 · Relance 2/2",
    messagePreview:
      "Bonjour Lucien, la facture F-2026-035 (702 €) arrive à échéance. N'hésitez pas à nous contacter pour toute question.",
    sentHistory: [],
  },
  "r-604": {
    statusHeader: "Programmée",
    linkedLabel: "Devis D-2026-046",
    channelLabel: "SMS",
    nextRelanceLabel: "Relance 2/3 · 19 déc.",
    messagePreview:
      "Bonjour, votre devis D-2026-046 (pompe à chaleur) est toujours en attente de validation. Répondez à ce SMS pour planifier un rappel.",
    sentHistory: [],
  },
  "r-605": {
    statusHeader: "Envoyée",
    linkedLabel: "Facture F-2026-033",
    channelLabel: "E-mail",
    nextRelanceLabel: "Aucune (série terminée)",
    messagePreview:
      "Rappel : facture F-2026-033 — situation n°1, montant 2 826 €. Merci pour votre retour.",
    sentHistory: [
      { label: "Relance 1/2", date: "15 nov. 2026 · 11:30" },
      { label: "Relance 2/2", date: "24 nov. 2026 · 08:52" },
    ],
  },
  "r-606": {
    statusHeader: "Envoyée",
    linkedLabel: "Devis D-2026-044",
    channelLabel: "E-mail",
    nextRelanceLabel: "Relance 2/2 · 28 nov.",
    messagePreview:
      "Bonjour, nous vous relançons concernant le devis D-2026-044 (éclairage parkings). Restons disponibles pour préciser le planning.",
    sentHistory: [
      { label: "Relance 1/2", date: "20 nov. 2026 · 14:18" },
    ],
  },
};

export function getRelanceById(id: string): Relance | undefined {
  return DEMO_RELANCES.find((r) => r.id === id);
}

export function getRelanceDetail(id: string): RelanceDetail | undefined {
  const base = getRelanceById(id);
  if (!base) return undefined;
  const extra = RELANCE_EXTRA[id];
  if (!extra) return undefined;
  return { ...base, ...extra };
}