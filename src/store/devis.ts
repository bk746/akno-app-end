import {
  allocateNextDocumentNumber,
  seedNumerotationFromExisting,
} from "../lib/numerotation";
import { clientFromRow } from "../components/ClientFiche/demo";
import { getAuthUser, supabase } from "../lib/supabase";

const AKNO_USER_CONTACTS_KEY = "akno-user-contacts";
const AKNO_CLIENT_PROFILES_KEY = "akno.client.profiles.v1";

const DEMO_CONTACT_ROWS: { id: string; name: string }[] = [
  { id: "1", name: "Amélie Renard" },
  { id: "2", name: "Bruno Cavalli" },
  { id: "3", name: "Chloé Martin" },
  { id: "4", name: "Claire Dubois" },
  { id: "5", name: "David Nguyen" },
  { id: "6", name: "Éléonore Vasseur" },
  { id: "7", name: "Fatima El Amrani" },
  { id: "8", name: "Guillaume Perret" },
  { id: "9", name: "Hélène Girard" },
  { id: "10", name: "Inès Fontaine" },
  { id: "11", name: "Isabelle Roche" },
  { id: "12", name: "Jacques Mercier" },
  { id: "13", name: "Julien Morel" },
  { id: "14", name: "Karim Haddad" },
  { id: "15", name: "Léa Bonnet" },
  { id: "16", name: "Marc Legrand" },
  { id: "17", name: "Paul Garnier" },
  { id: "18", name: "Sarah Martin" },
  { id: "19", name: "Sophie Bernard" },
  { id: "20", name: "Thomas Petit" },
];

export type DevisClientSnapshot = {
  contactId: string;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  postalCode?: string;
  city?: string;
};

function readUserContactRows(): { id: string; name: string }[] {
  try {
    const raw = localStorage.getItem(AKNO_USER_CONTACTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { id: string; name: string }[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readStoredClientProfiles(): Record<string, DevisClientSnapshot> {
  try {
    const raw = localStorage.getItem(AKNO_CLIENT_PROFILES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, DevisClientSnapshot>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeStoredClientProfiles(
  profiles: Record<string, DevisClientSnapshot>,
): void {
  localStorage.setItem(AKNO_CLIENT_PROFILES_KEY, JSON.stringify(profiles));
}

export function registerUserClientProfile(snapshot: DevisClientSnapshot): void {
  const profiles = readStoredClientProfiles();
  profiles[snapshot.contactId] = snapshot;
  writeStoredClientProfiles(profiles);
}

function parseFrenchAddress(full: string): {
  address?: string;
  postalCode?: string;
  city?: string;
} {
  const t = full.trim();
  if (!t) return {};
  const m = /^(.+?),\s*(\d{5})\s+(.+)$/.exec(t);
  if (m) {
    return { address: m[1], postalCode: m[2], city: m[3] };
  }
  return { address: t };
}

export function resolveContactIdByName(name: string): string | undefined {
  const needle = name.trim();
  if (!needle) return undefined;
  const row = [...DEMO_CONTACT_ROWS, ...readUserContactRows()].find(
    (c) => c.name === needle,
  );
  return row?.id;
}

export function getClientSnapshotByContactId(
  contactId: string,
): DevisClientSnapshot | undefined {
  const id = contactId.trim();
  if (!id) return undefined;
  const stored = readStoredClientProfiles()[id];
  if (stored) return { ...stored };

  const row = [...DEMO_CONTACT_ROWS, ...readUserContactRows()].find(
    (c) => c.id === id,
  );
  if (!row) return undefined;
  const profile = clientFromRow({ name: row.name });
  const parsed = parseFrenchAddress(profile.address ?? "");
  return {
    contactId: id,
    name: row.name,
    phone: profile.phone?.trim() || undefined,
    email: profile.email?.trim() || undefined,
    address: parsed.address,
    postalCode: parsed.postalCode,
    city: parsed.city,
  };
}

export function clientSnapshotForName(name: string): DevisClientSnapshot | undefined {
  const contactId = resolveContactIdByName(name);
  if (!contactId) return undefined;
  return getClientSnapshotByContactId(contactId);
}

export function formatClientSnapshotAddress(
  client: DevisClientSnapshot | undefined,
): string {
  if (!client) return "";
  const line2 = [client.postalCode, client.city].filter(Boolean).join(" ");
  return [client.address, line2].filter(Boolean).join(", ");
}

const CLIENT_NOTES_STORAGE_KEY = "akno.client.notes.v1";

export function getClientNotes(contactId: string): string {
  try {
    const raw = localStorage.getItem(CLIENT_NOTES_STORAGE_KEY);
    if (!raw) return "";
    const parsed = JSON.parse(raw) as Record<string, string>;
    return typeof parsed[contactId] === "string" ? parsed[contactId]! : "";
  } catch {
    return "";
  }
}

export function setClientNotes(contactId: string, notes: string): void {
  try {
    const raw = localStorage.getItem(CLIENT_NOTES_STORAGE_KEY);
    const parsed =
      raw && typeof JSON.parse(raw) === "object"
        ? (JSON.parse(raw) as Record<string, string>)
        : {};
    parsed[contactId] = notes;
    localStorage.setItem(CLIENT_NOTES_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
  }
}

export function resolveDocumentClientContactId(
  client: DevisClientSnapshot | undefined,
  clientName: string,
): string | undefined {
  const id = client?.contactId?.trim();
  if (id) return id;
  return resolveContactIdByName(clientName);
}

export type ClientDevisListItem = {
  id: string;
  number: string;
  subject: string;
  amountTtc: number;
  status: DevisStatus;
};

export function listDevisForClientContact(
  contactId: string,
): ClientDevisListItem[] {
  const needle = contactId.trim();
  return getAllDevis()
    .map((d) => ({ base: d, detail: getDevisDetail(d.id) }))
    .filter(
      ({ detail }) =>
        detail &&
        resolveDocumentClientContactId(detail.client, detail.clientName) ===
          needle,
    )
    .map(({ base, detail }) => ({
      id: base.id,
      number: base.number,
      subject: detail!.subject,
      amountTtc: base.amountTtc,
      status: detail!.status,
    }))
    .sort((a, b) => b.number.localeCompare(a.number, "fr"));
}

export function createBlankDevisForClient(contactId: string): string | undefined {
  const snap = getClientSnapshotByContactId(contactId);
  if (!snap) return undefined;
  return addDevisDraft({
    clientName: snap.name,
    client: snap,
    chantierName: null,
    subject: "",
    validityDays: 30,
    lines: [
      {
        designation: "Prestation",
        quantity: 1,
        unitPriceHt: 0,
        tvaRate: 20,
      },
    ],
    totals: {
      totalHtBrut: 0,
      totalHtNet: 0,
      tvaByRate: {},
      totalTtc: 0,
      acompteAmount: 0,
      netAPayer: 0,
    },
  });
}

export type ClientReceptionCall = {
  name: string;
  motif: string;
  time: string;
  duration?: string;
};

const RECEPTION_CALLS_DEMO: ClientReceptionCall[] = [
  {
    name: "Isabelle Roche",
    motif: "Panne électrique",
    time: "09:12",
    duration: "2 min",
  },
  { name: "Julien Morel", motif: "Fuite sous évier", time: "10:40", duration: "3 min" },
  { name: "Karim Haddad", motif: "WC bouché", time: "11:50", duration: "4 min" },
  {
    name: "Thomas Petit",
    motif: "Devis salle de bain",
    time: "08:42",
    duration: "3 min",
  },
  {
    name: "Claire Dubois",
    motif: "RDV confirmé",
    time: "08:15",
    duration: "2 min",
  },
  {
    name: "Marc Legrand",
    motif: "Question facture",
    time: "Hier",
    duration: "5 min",
  },
  {
    name: "Sarah Martin",
    motif: "Urgence fuite",
    time: "Hier",
    duration: "6 min",
  },
  {
    name: "Paul Garnier",
    motif: "Renseignement",
    time: "Lun.",
    duration: "2 min",
  },
  {
    name: "Léa Bonnet",
    motif: "Demande de devis",
    time: "Lun.",
    duration: "4 min",
  },
  {
    name: "Inès Fontaine",
    motif: "Entretien chaudière",
    time: "Hier",
    duration: "3 min",
  },
  {
    name: "Sophie Bernard",
    motif: "Radiateur froid",
    time: "08:05",
    duration: "2 min",
  },
];

export function listReceptionCallsForClient(
  clientName: string,
): ClientReceptionCall[] {
  const needle = clientName.trim();
  if (!needle) return [];
  return RECEPTION_CALLS_DEMO.filter(
    (c) => c.name.localeCompare(needle, "fr", { sensitivity: "base" }) === 0,
  );
}

export function listAllContactRows(): { id: string; name: string }[] {
  return [...DEMO_CONTACT_ROWS, ...readUserContactRows()];
}

export type DevisStatus =
  | "brouillon"
  | "en_attente"
  | "signe"
  | "facture"
  | "refuse"
  | "expire";

export type DevisSection = "recent" | "older";

export type Devis = {
  id: string;
  number: string;
  clientName: string;
  initials: string;
  subject: string;
  amountTtc: number;
  status: DevisStatus;
  dateShort: string;
  section: DevisSection;
};

export type DevisLine = {
  designation: string;
  quantity: number;
  unitPriceHt: number;
};

export type DevisHistoryKind =
  | "envoye"
  | "ouvert"
  | "relance"
  | "signe"
  | "facture";

export type DevisHistoryEntry = {
  kind: DevisHistoryKind;
  label: string;
  date: string;
};

export type DevisOnSiteSignature = {
  nom: string;
  signedAt: string;
  pngDataUrl: string;
};

export type DevisEditorLineStored = {
  id: string;
  sectionId: string;
  articleId: string | null;
  designation: string;
  quantity: number;
  unitPriceHt: number;
  tvaRate: number;
  unite: string;
};

export type DevisPaymentFormStored = {
  delayId: "reception" | "15" | "30" | "45fm" | "60";
  means: {
    virement: boolean;
    cheque: boolean;
    especes: boolean;
    carte: boolean;
  };
  earlyDiscount: boolean;
};

export type DevisMentionsFormStored = {
  bonPourAccord: boolean;
  devisGratuit: boolean;
  validiteRappel: boolean;
  decennale: boolean;
  decennaleInsurer: string;
  decennalePolicy: string;
};

export type DevisDocPhotoStored = {
  id: string;
  dataUrl: string;
  caption: string;
  w: number;
  h: number;
};

export type DevisEditorSnapshot = {
  editorLines: DevisEditorLineStored[];
  paymentForm?: DevisPaymentFormStored;
  devisMentionsForm?: DevisMentionsFormStored;
  docPhotos?: DevisDocPhotoStored[];
  clientNote?: string;
};

export const AUTO_LIQUIDATION_LEGAL_MENTION =
  "Autoliquidation – TVA due par le preneur, art. 283-2 nonies du CGI";

export type DocumentBillingOptions = {
  retenueGarantieEnabled: boolean;
  retenueGarantieRatePercent: number;
  autoliquidationTva: boolean;
};

export function defaultBillingOptions(): DocumentBillingOptions {
  return {
    retenueGarantieEnabled: false,
    retenueGarantieRatePercent: 5,
    autoliquidationTva: false,
  };
}

export function clampRetenueRatePercent(rate: number): number {
  return Math.min(5, Math.max(0, rate));
}

export function computeRetenueGarantieAmount(
  totalTtc: number,
  ratePercent: number,
): number {
  const rate = clampRetenueRatePercent(ratePercent);
  return Math.round(((totalTtc * rate) / 100) * 100) / 100;
}

export type DocumentTotalsBreakdown = {
  displayTva: number;
  totalTtc: number;
  retenueAmount: number;
  netAPayer: number;
  showAutoliquidation: boolean;
  showRetenue: boolean;
  retenueRatePercent: number;
};

export function documentTotalsBreakdown(params: {
  totalHt: number;
  tva: number;
  totalTtc: number;
  billingOptions?: DocumentBillingOptions;
  acompteAmount?: number;
}): DocumentTotalsBreakdown {
  const opts = params.billingOptions;
  const showAutoliquidation = opts?.autoliquidationTva === true;
  const showRetenue = opts?.retenueGarantieEnabled === true;
  const retenueRatePercent = showRetenue
    ? clampRetenueRatePercent(opts!.retenueGarantieRatePercent)
    : 0;
  const displayTva = showAutoliquidation ? 0 : params.tva;
  const totalTtc = params.totalTtc;
  const retenueAmount = showRetenue
    ? computeRetenueGarantieAmount(totalTtc, retenueRatePercent)
    : 0;
  const afterRetenue = totalTtc - retenueAmount;
  const netAPayer =
    params.acompteAmount != null && params.acompteAmount > 0
      ? Math.round((afterRetenue - params.acompteAmount) * 100) / 100
      : Math.round(afterRetenue * 100) / 100;
  return {
    displayTva,
    totalTtc,
    retenueAmount,
    netAPayer,
    showAutoliquidation,
    showRetenue,
    retenueRatePercent,
  };
}

export type DevisNouveauDocSeed = {
  clientName: string;
  client?: DevisClientSnapshot;
  chantierName: string | null;
  subject: string;
  validityDays: number;
  sections: DevisLineSectionInput[];
  editorLines: DevisEditorLineStored[];
  remise: { mode: DevisRemiseMode; value: number };
  acomptePercent: number;
  paymentForm?: DevisPaymentFormStored;
  devisMentionsForm?: DevisMentionsFormStored;
  clientNote: string;
  docPhotos: DevisDocPhotoStored[];
  billingOptions?: DocumentBillingOptions;
};

export type DevisDetail = Devis & {
  issuedAt: string;
  validUntil: string;
  chantierName: string | null;
  lines: readonly DevisLine[];
  totalHt: number;
  tva: number;
  history: readonly DevisHistoryEntry[];
  onSiteSignature?: DevisOnSiteSignature;
  draftForm?: DevisDraftFormData;
  client?: DevisClientSnapshot;
  linkedFactureId?: string;
  /** ISO 8601 — date de création (indicateur « nouveau »). */
  createdAt?: string;
  /** ISO 8601 — première ouverture de la fiche. */
  seenAt?: string;
};

export const DEVIS_STATUS_LABEL: Record<DevisStatus, string> = {
  brouillon: "Brouillon",
  en_attente: "En attente",
  signe: "Signé",
  facture: "Facturé",
  refuse: "Refusé",
  expire: "Expiré",
};

export const DEVIS_STATUS_COLOR: Record<DevisStatus, string> = {
  brouillon: "#8E8E93",
  en_attente: "#FF9500",
  signe: "#34C759",
  facture: "#007AFF",
  refuse: "#FF3B30",
  expire: "#8E8E93",
};

/** Données de démo — lecture seule (8 devis, 5 en attente). */
export const DEMO_DEVIS: readonly Devis[] = [
  {
    id: "d-047",
    number: "D-2026-047",
    clientName: "Émilie Morel",
    initials: "EM",
    subject: "Rénovation salle de bain",
    amountTtc: 5_508,
    status: "en_attente",
    dateShort: "28 nov.",
    section: "recent",
  },
  {
    id: "d-046",
    number: "D-2026-046",
    clientName: "SARL Alpes Chauffage",
    initials: "AC",
    subject: "Pose pompe à chaleur air/eau",
    amountTtc: 18_036,
    status: "en_attente",
    dateShort: "27 nov.",
    section: "recent",
  },
  {
    id: "d-045",
    number: "D-2026-045",
    clientName: "Lucien Girard",
    initials: "LG",
    subject: "Mise aux normes tableau électrique",
    amountTtc: 1_038,
    status: "signe",
    dateShort: "25 nov.",
    section: "recent",
  },
  {
    id: "d-044",
    number: "D-2026-044",
    clientName: "Mairie d'Annecy-le-Vieux",
    initials: "MA",
    subject: "Éclairage parkings Fier",
    amountTtc: 14_508,
    status: "en_attente",
    dateShort: "22 nov.",
    section: "older",
  },
  {
    id: "d-043",
    number: "D-2026-043",
    clientName: "Caroline Perrier",
    initials: "CP",
    subject: "Extension terrasse bois",
    amountTtc: 4_253,
    status: "refuse",
    dateShort: "18 nov.",
    section: "older",
  },
  {
    id: "d-042",
    number: "D-2026-042",
    clientName: "Résidence Les Érables",
    initials: "RE",
    subject: "Contrat entretien VMC",
    amountTtc: 1_380,
    status: "en_attente",
    dateShort: "14 nov.",
    section: "older",
  },
  {
    id: "d-041",
    number: "D-2026-041",
    clientName: "Thomas Barnier",
    initials: "TB",
    subject: "Dépannage fuite corniche",
    amountTtc: 378,
    status: "expire",
    dateShort: "8 nov.",
    section: "older",
  },
  {
    id: "d-040",
    number: "D-2026-040",
    clientName: "Hôtel du Lac",
    initials: "HL",
    subject: "Réfection sanitaires RDC",
    amountTtc: 9_419,
    status: "en_attente",
    dateShort: "5 nov.",
    section: "older",
  },
] as const;

const DEVIS_EXTRA: Record<
  string,
  Omit<
    DevisDetail,
    keyof Devis | "totalHt" | "tva" | "lines" | "amountTtc"
  > & {
    lines: readonly DevisLine[];
    onSiteSignature?: DevisOnSiteSignature;
    draftForm?: DevisDraftFormData;
  }
> = {
  "d-047": {
    issuedAt: "28 nov. 2026",
    validUntil: "28 déc. 2026",
    chantierName: "Rénovation SDB · Morel",
    lines: [
      {
        designation: "Dépose ancien carrelage et évacuation",
        quantity: 1,
        unitPriceHt: 680,
      },
      {
        designation: "Pose faïence murale",
        quantity: 18,
        unitPriceHt: 95,
      },
      {
        designation: "Raccordements plomberie",
        quantity: 1,
        unitPriceHt: 1_420,
      },
      {
        designation: "Main-d'œuvre coordination",
        quantity: 12,
        unitPriceHt: 65,
      },
    ],
    history: [
      { kind: "envoye", label: "Envoyé", date: "28 nov. 2026 · 09:14" },
      { kind: "ouvert", label: "Ouvert", date: "28 nov. 2026 · 11:02" },
      { kind: "relance", label: "Relancé", date: "29 nov. 2026 · 16:40" },
    ],
  },
  "d-046": {
    issuedAt: "27 nov. 2026",
    validUntil: "27 févr. 2026",
    chantierName: "PAC air/eau · Cavalli",
    lines: [
      {
        designation: "Pompe à chaleur Atlantic 8 kW",
        quantity: 1,
        unitPriceHt: 9_800,
      },
      {
        designation: "Hydraulique et régulation",
        quantity: 1,
        unitPriceHt: 2_950,
      },
      {
        designation: "Pose et mise en service",
        quantity: 24,
        unitPriceHt: 95,
      },
    ],
    history: [
      { kind: "envoye", label: "Envoyé", date: "27 nov. 2026 · 14:20" },
      { kind: "ouvert", label: "Ouvert", date: "27 nov. 2026 · 17:55" },
    ],
  },
  "d-045": {
    issuedAt: "25 nov. 2026",
    validUntil: "25 déc. 2026",
    chantierName: null,
    lines: [
      {
        designation: "Remplacement disjoncteur différentiel",
        quantity: 2,
        unitPriceHt: 185,
      },
      {
        designation: "Étiquetage et PV de conformité",
        quantity: 1,
        unitPriceHt: 420,
      },
      {
        designation: "Déplacement",
        quantity: 1,
        unitPriceHt: 75,
      },
    ],
    history: [
      { kind: "envoye", label: "Envoyé", date: "25 nov. 2026 · 08:30" },
      { kind: "ouvert", label: "Ouvert", date: "25 nov. 2026 · 10:12" },
      { kind: "signe", label: "Signé", date: "26 nov. 2026 · 09:05" },
    ],
  },
  "d-044": {
    issuedAt: "22 nov. 2026",
    validUntil: "22 janv. 2027",
    chantierName: "Éclairage Fier · Annecy-le-Vieux",
    lines: [
      {
        designation: "Projecteurs LED 150 W",
        quantity: 24,
        unitPriceHt: 210,
      },
      {
        designation: "Installation sur mâts existants",
        quantity: 1,
        unitPriceHt: 4_200,
      },
      {
        designation: "Câblage et armoire",
        quantity: 1,
        unitPriceHt: 2_850,
      },
    ],
    history: [
      { kind: "envoye", label: "Envoyé", date: "22 nov. 2026 · 11:00" },
      { kind: "relance", label: "Relancé", date: "27 nov. 2026 · 09:30" },
    ],
  },
  "d-043": {
    issuedAt: "18 nov. 2026",
    validUntil: "18 déc. 2026",
    chantierName: "Terrasse bois · Perrier",
    lines: [
      {
        designation: "Structure lambourdes traitées",
        quantity: 28,
        unitPriceHt: 42,
      },
      {
        designation: "Lames pin classe 4",
        quantity: 32,
        unitPriceHt: 38,
      },
      {
        designation: "Pose et finitions",
        quantity: 16,
        unitPriceHt: 72,
      },
    ],
    history: [
      { kind: "envoye", label: "Envoyé", date: "18 nov. 2026 · 15:45" },
      { kind: "ouvert", label: "Ouvert", date: "19 nov. 2026 · 08:20" },
    ],
  },
  "d-042": {
    issuedAt: "14 nov. 2026",
    validUntil: "14 févr. 2027",
    chantierName: null,
    lines: [
      {
        designation: "Contrat entretien VMC (annuel)",
        quantity: 1,
        unitPriceHt: 890,
      },
      {
        designation: "Remplacement filtres",
        quantity: 12,
        unitPriceHt: 18,
      },
    ],
    history: [
      { kind: "envoye", label: "Envoyé", date: "14 nov. 2026 · 10:00" },
    ],
  },
  "d-041": {
    issuedAt: "8 nov. 2026",
    validUntil: "8 déc. 2026",
    chantierName: null,
    lines: [
      {
        designation: "Recherche de fuite et colmatage",
        quantity: 1,
        unitPriceHt: 220,
      },
      {
        designation: "Déplacement urgence",
        quantity: 1,
        unitPriceHt: 95,
      },
    ],
    history: [
      { kind: "envoye", label: "Envoyé", date: "8 nov. 2026 · 07:50" },
    ],
  },
  "d-040": {
    issuedAt: "5 nov. 2026",
    validUntil: "5 janv. 2027",
    chantierName: "Sanitaires RDC · Hôtel du Lac",
    lines: [
      {
        designation: "WC suspendus Geberit",
        quantity: 6,
        unitPriceHt: 474.15,
      },
      {
        designation: "Robinetterie et accessoires",
        quantity: 1,
        unitPriceHt: 1_445.04,
      },
      {
        designation: "Plomberie et carrelage",
        quantity: 1,
        unitPriceHt: 3_559.07,
      },
    ],
    history: [
      { kind: "envoye", label: "Envoyé", date: "5 nov. 2026 · 16:10" },
      { kind: "ouvert", label: "Ouvert", date: "6 nov. 2026 · 09:25" },
      { kind: "relance", label: "Relancé", date: "20 nov. 2026 · 14:00" },
    ],
  },
};

function sumLinesHt(lines: readonly DevisLine[]): number {
  return lines.reduce((acc, l) => acc + l.quantity * l.unitPriceHt, 0);
}

function formatDevisHistoryStamp(d: Date): string {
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

type DevisRuntimePatch = {
  status?: DevisStatus;
  onSiteSignature?: DevisOnSiteSignature;
  history?: readonly DevisHistoryEntry[];
  draftForm?: DevisDraftFormData;
  client?: DevisClientSnapshot;
  clientName?: string;
  subject?: string;
  amountTtc?: number;
  lines?: readonly DevisLine[];
  chantierName?: string | null;
  validUntil?: string;
  linkedFactureId?: string;
  createdAt?: string;
  seenAt?: string;
};

const DEVIS_NEW_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const DEVIS_RUNTIME: Record<string, DevisRuntimePatch> = {};
const DEVIS_DELETED = new Set<string>();

export function getDevisDetail(id: string): DevisDetail | undefined {
  if (DEVIS_DELETED.has(id)) return undefined;
  const base = USER_DEVIS.find((d) => d.id === id);
  const extra = USER_DEVIS_EXTRA[id];
  if (!base || !extra) return undefined;
  const patch = DEVIS_RUNTIME[id];
  const totalHt = sumLinesHt(extra.lines);
  const tva = Math.max(0, base.amountTtc - totalHt);
  const history = patch?.history ?? extra.history;
  const status = patch?.status ?? base.status;
  const onSiteSignature =
    patch?.onSiteSignature ?? extra.onSiteSignature;
  const lines = patch?.lines ?? extra.lines;
  const draftForm = patch?.draftForm ?? extra.draftForm;
  const clientName = patch?.clientName ?? base.clientName;
  const client =
    patch?.client ??
    extra.client ??
    clientSnapshotForName(clientName);
  const subject = patch?.subject ?? base.subject;
  const amountTtc = patch?.amountTtc ?? base.amountTtc;
  const chantierName = patch?.chantierName ?? extra.chantierName;
  const validUntil = patch?.validUntil ?? extra.validUntil;
  const totalHtPatched = sumLinesHt(lines);
  const tvaPatched = Math.max(0, amountTtc - totalHtPatched);
  return {
    ...base,
    ...extra,
    clientName,
    subject,
    amountTtc,
    status,
    history,
    onSiteSignature,
    lines,
    draftForm,
    client,
    chantierName,
    validUntil,
    totalHt: totalHtPatched,
    tva: tvaPatched,
    linkedFactureId: patch?.linkedFactureId,
    createdAt: patch?.createdAt ?? extra.createdAt,
    seenAt: patch?.seenAt ?? extra.seenAt,
  };
}

export function isDevisUnread(id: string, nowMs = Date.now()): boolean {
  const detail = getDevisDetail(id);
  if (!detail?.createdAt || detail.seenAt) return false;
  const created = Date.parse(detail.createdAt);
  if (Number.isNaN(created)) return false;
  return nowMs - created < DEVIS_NEW_MAX_AGE_MS;
}

/** Marque le devis comme vu à la première ouverture de fiche. */
export function markDevisSeen(id: string): boolean {
  const detail = getDevisDetail(id);
  if (!detail || detail.seenAt) return false;
  const seenAt = new Date().toISOString();
  DEVIS_RUNTIME[id] = { ...(DEVIS_RUNTIME[id] ?? {}), seenAt };
  if (USER_DEVIS_EXTRA[id]) {
    USER_DEVIS_EXTRA[id] = { ...USER_DEVIS_EXTRA[id]!, seenAt };
  }
  return true;
}

export function signDevisOnSite(
  id: string,
  input: { nom: string; pngDataUrl: string },
): boolean {
  const base = USER_DEVIS.find((d) => d.id === id);
  const extra = USER_DEVIS_EXTRA[id];
  if (!base || !extra) return false;

  const signedAt = new Date().toISOString();
  const onSiteSignature: DevisOnSiteSignature = {
    nom: input.nom.trim(),
    signedAt,
    pngDataUrl: input.pngDataUrl,
  };
  const entry: DevisHistoryEntry = {
    kind: "signe",
    label: "Signé sur place",
    date: formatDevisHistoryStamp(new Date(signedAt)),
  };

  const userIdx = USER_DEVIS.findIndex((d) => d.id === id);
  if (userIdx >= 0) {
    USER_DEVIS[userIdx] = { ...USER_DEVIS[userIdx]!, status: "signe" };
    const prev = USER_DEVIS_EXTRA[id];
    if (prev) {
      USER_DEVIS_EXTRA[id] = {
        ...prev,
        onSiteSignature,
        history: [...prev.history, entry],
      };
    }
    void supabase
      .from("devis")
      .update({ statut: mapAppStatutToDb("signe") })
      .eq("id", id);
    notifyDevisStoreListeners();
    return true;
  }
  return false;
}

/** Résout la signature sur place pour l’aperçu / PDF à partir d’un DDoc. */
export function resolveOnSiteSignForDDoc(d: {
  num: number;
  client: { name: string };
}): { nom: string; at: string; png: string } | null {
  const numStr = String(d.num);
  const candidates = USER_DEVIS.filter(
    (dev) =>
      dev.clientName === d.client.name &&
      (dev.number === numStr ||
        dev.number.endsWith(`-${numStr}`) ||
        dev.number.endsWith(numStr)),
  );
  for (const c of candidates) {
    const detail = getDevisDetail(c.id);
    if (detail?.onSiteSignature) {
      const s = detail.onSiteSignature;
      return { nom: s.nom, at: s.signedAt, png: s.pngDataUrl };
    }
  }
  return null;
}

export function formatDevisAmountTtc(amount: number): string {
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? "−" : "";
  const digits = Math.abs(rounded).toString();
  const spaced = digits.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${sign}${spaced} €`;
}

export function devisBySection(section: DevisSection): Devis[] {
  return getAllDevis().filter((d) => d.section === section);
}

export function countDevisEnAttente(): number {
  return getAllDevis().filter((d) => d.status === "en_attente").length;
}

type DevisDbRow = {
  id: string;
  numero: string;
  client_nom: string;
  client_email: string | null;
  client_telephone: string | null;
  client_adresse: string | null;
  objet: string;
  lignes: unknown;
  total_ht: number | string | null;
  tva_taux: number | string | null;
  total_ttc: number | string | null;
  statut: string | null;
  created_at?: string | null;
};

const devisStoreListeners = new Set<() => void>();
const persistPromises = new Map<string, Promise<boolean>>();
let devisRemoteLoaded = false;
let lastDevisPersistError =
  "Impossible d'enregistrer le devis. Vérifiez votre connexion et réessayez.";

export type DevisPersistResult =
  | { ok: true }
  | { ok: false; error: string };

function humanizeDevisPersistError(error: {
  message?: string;
  code?: string;
}): string {
  const code = error.code ?? "";
  if (code === "42501") {
    return "Vous n'avez pas la permission d'enregistrer ce devis. Reconnectez-vous.";
  }
  if (code === "23505") {
    return "Ce numéro de devis existe déjà. Fermez la feuille et réessayez.";
  }
  if (code === "23514") {
    return "Le devis n'a pas pu être enregistré (données refusées par la base).";
  }
  const msg = error.message?.trim();
  if (msg) return msg;
  return lastDevisPersistError;
}

function removeLocalDevis(id: string): void {
  const idx = USER_DEVIS.findIndex((d) => d.id === id);
  if (idx >= 0) USER_DEVIS.splice(idx, 1);
  delete USER_DEVIS_EXTRA[id];
  delete DEVIS_RUNTIME[id];
  notifyDevisStoreListeners();
}

function notifyDevisStoreListeners(): void {
  devisStoreListeners.forEach((fn) => fn());
}

export function subscribeDevisStore(listener: () => void): () => void {
  devisStoreListeners.add(listener);
  return () => {
    devisStoreListeners.delete(listener);
  };
}

export function isDevisRemoteLoaded(): boolean {
  return devisRemoteLoaded;
}

function mapDbStatutToApp(raw: string | null | undefined): DevisStatus {
  const s = String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
  if (s === "env" || s === "envoye" || s === "sans_reponse") return "en_attente";
  if (s === "val" || s === "accepte") return "signe";
  if (s === "ref" || s === "refuse") return "refuse";
  if (s === "perdu") return "expire";
  if (s === "att") return "en_attente";
  return "brouillon";
}

function mapAppStatutToDb(status: DevisStatus): string {
  switch (status) {
    case "en_attente":
      return "att";
    case "signe":
      return "val";
    case "facture":
      return "val";
    case "refuse":
      return "ref";
    case "expire":
      return "perdu";
    default:
      return "brouillon";
  }
}

async function resolveArtisanId(): Promise<string | null> {
  const user = await getAuthUser();
  return user?.id ?? null;
}

function num(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function primaryTvaRate(input: AddDevisDraftInput): number {
  const rates = input.totals?.tvaByRate;
  if (rates) {
    const keys = Object.keys(rates).filter(
      (k) => num(rates[k as keyof typeof rates]) > 0,
    );
    if (keys.length === 1) return Number(keys[0]);
  }
  const first = input.lines[0];
  return first && Number.isFinite(first.tvaRate) ? first.tvaRate : 20;
}

function editorLinesFromInput(input: AddDevisDraftInput): DevisEditorLineStored[] {
  const fromSnap = input.editorSnapshot?.editorLines;
  if (fromSnap?.length) return fromSnap;
  const sectionId = input.sections?.[0]?.id ?? "sec-default";
  return input.lines.map((l, index) => ({
    id: `line-draft-${index}`,
    sectionId,
    articleId: null,
    designation: l.designation,
    quantity: l.quantity,
    unitPriceHt: l.unitPriceHt,
    tvaRate: l.tvaRate,
    unite: "u",
  }));
}

function buildLignesJsonb(
  input: AddDevisDraftInput,
  merged: ReturnType<typeof mergeDevisDraftInput>,
  extra?: { history?: readonly DevisHistoryEntry[] },
): unknown[] {
  const out: unknown[] = [];
  const editorLines = editorLinesFromInput(input);
  const sectionTitles = new Map(
    (input.sections ?? []).map((s) => [s.id, s.title.trim()]),
  );
  let lastSectionId: string | null = null;
  for (const line of editorLines) {
    if (line.sectionId !== lastSectionId) {
      const title = sectionTitles.get(line.sectionId);
      if (title) out.push({ k: "sec", l: title });
      lastSectionId = line.sectionId;
    }
    const designation = line.designation.trim();
    if (!designation) continue;
    out.push({
      l: designation.slice(0, 1200),
      q: line.quantity,
      u: (line.unite || "u").slice(0, 12),
      pu: line.unitPriceHt,
      tv: line.tvaRate,
    });
  }
  const draftForm = merged.draftForm;
  const history = extra?.history ?? [];
  out.push({
    k: "meta",
    m: {
      site: input.chantierName ?? undefined,
      validite: input.validityDays ?? 30,
      acompte: input.acomptePercent ?? 0,
      conditions: input.mentions?.paymentConditions,
      notes: input.mentions?.clientNote,
      akno: {
        draftForm,
        history,
        chantierName: input.chantierName ?? null,
        onSiteSignature: undefined,
      },
    },
  });
  return out;
}

function linesFromLignesJson(raw: unknown): DevisLine[] {
  if (!Array.isArray(raw)) return [];
  const out: DevisLine[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    if (o.k === "sec" || o.k === "meta") continue;
    const designation = String(o.l ?? o.designation ?? "").trim();
    const quantity = num(o.q ?? o.quantite);
    const unitPriceHt = num(o.pu ?? o.prix_ht);
    if (!designation || quantity <= 0) continue;
    out.push({ designation, quantity, unitPriceHt });
  }
  return out;
}

function metaFromLignes(raw: unknown): Record<string, unknown> {
  if (!Array.isArray(raw)) return {};
  const meta = raw.find(
    (x) => x && typeof x === "object" && (x as { k?: string }).k === "meta",
  ) as { m?: Record<string, unknown> } | undefined;
  return meta?.m && typeof meta.m === "object" ? meta.m : {};
}

function hydrateDevisFromRow(row: DevisDbRow): void {
  const meta = metaFromLignes(row.lignes);
  const akno =
    meta.akno && typeof meta.akno === "object"
      ? (meta.akno as Record<string, unknown>)
      : {};
  const draftForm = akno.draftForm as DevisDraftFormData | undefined;
  const history = Array.isArray(akno.history)
    ? (akno.history as DevisHistoryEntry[])
    : [];
  const onSiteSignature = akno.onSiteSignature as
    | DevisOnSiteSignature
    | undefined;
  const chantierName =
    (typeof akno.chantierName === "string" ? akno.chantierName : null) ??
    (typeof meta.site === "string" ? meta.site : null);
  const lines = linesFromLignesJson(row.lignes);
  const amountTtc = num(row.total_ttc);
  const created = row.created_at ? new Date(row.created_at) : new Date();
  const status = mapDbStatutToApp(row.statut);
  const patch = DEVIS_RUNTIME[row.id];
  const clientName = row.client_nom?.trim() || "Client";
  const parsedAddr = parseFrenchAddress(row.client_adresse ?? "");
  const client: DevisClientSnapshot = {
    contactId: resolveContactIdByName(clientName) ?? "",
    name: clientName,
    email: row.client_email?.trim() || undefined,
    phone: row.client_telephone?.trim() || undefined,
    address: parsedAddr.address,
    postalCode: parsedAddr.postalCode,
    city: parsedAddr.city,
  };
  if (client.contactId && client.email) registerUserClientProfile(client);

  const subject = row.objet?.trim() || "Devis";
  const validUntil = (() => {
    const days = Number(meta.validite) > 0 ? Number(meta.validite) : 30;
    const d = new Date(created);
    d.setDate(d.getDate() + days);
    return formatDocDateLong(d);
  })();

  const base: Devis = {
    id: row.id,
    number: row.numero,
    clientName,
    initials: initialsFromName(clientName),
    subject,
    amountTtc,
    status: patch?.status ?? status,
    dateShort: formatDocDateShort(created),
    section:
      Date.now() - created.getTime() < 30 * 86_400_000 ? "recent" : "older",
  };

  const idx = USER_DEVIS.findIndex((d) => d.id === row.id);
  if (idx >= 0) USER_DEVIS[idx] = { ...USER_DEVIS[idx]!, ...base };
  else USER_DEVIS.push(base);

  USER_DEVIS_EXTRA[row.id] = {
    issuedAt: formatDocDateLong(created),
    validUntil,
    chantierName,
    lines: patch?.lines ?? lines,
    history: patch?.history ?? history,
    client: patch?.client ?? client,
    draftForm,
    onSiteSignature: patch?.onSiteSignature ?? onSiteSignature,
    createdAt: row.created_at ?? created.toISOString(),
    seenAt: patch?.seenAt,
  };
}

async function upsertDevisRow(
  id: string,
  input: AddDevisDraftInput,
  merged: ReturnType<typeof mergeDevisDraftInput>,
  mode: "insert" | "update",
  status: DevisStatus,
  extra?: { history?: readonly DevisHistoryEntry[]; number?: string },
): Promise<boolean> {
  const artisanId = await resolveArtisanId();
  if (!artisanId) {
    lastDevisPersistError =
      "Connectez-vous pour enregistrer le devis dans votre compte.";
    return false;
  }

  const client = input.client ?? clientSnapshotForName(input.clientName);
  const lignes = buildLignesJsonb(input, merged, extra);
  const totalHt = num(input.totals?.totalHtNet ?? sumLinesHt(merged.storeLines));
  const totalTtc = num(merged.amountTtc);
  const row = {
    artisan_id: artisanId,
    numero: extra?.number ?? findDevisNumberById(id) ?? allocateNextDocumentNumber("devis", new Date().getFullYear()),
    client_nom: input.clientName.trim() || "Client",
    client_email: client?.email?.trim() || null,
    client_telephone: client?.phone?.trim() || null,
    client_adresse: formatClientSnapshotAddress(client) || null,
    objet: merged.subject,
    lignes,
    total_ht: totalHt,
    tva_taux: primaryTvaRate(input),
    total_ttc: totalTtc,
    statut: mapAppStatutToDb(status),
  };

  if (mode === "insert") {
    let { error } = await supabase.from("devis").insert({ id, ...row });
    if (error?.code === "23514" && row.statut !== "brouillon") {
      ({ error } = await supabase
        .from("devis")
        .insert({ id, ...row, statut: "brouillon" }));
    }
    if (error) {
      lastDevisPersistError = humanizeDevisPersistError(error);
      return false;
    }
    lastDevisPersistError = "";
    return true;
  }
  const { error } = await supabase
    .from("devis")
    .update(row)
    .eq("id", id)
    .eq("artisan_id", artisanId);
  if (error) {
    lastDevisPersistError = humanizeDevisPersistError(error);
    return false;
  }
  lastDevisPersistError = "";
  return true;
}

function findDevisNumberById(id: string): string | undefined {
  return USER_DEVIS.find((d) => d.id === id)?.number;
}

function scheduleDevisPersist(
  id: string,
  input: AddDevisDraftInput,
  merged: ReturnType<typeof mergeDevisDraftInput>,
  mode: "insert" | "update",
  status: DevisStatus,
  extra?: { history?: readonly DevisHistoryEntry[]; number?: string },
): Promise<boolean> {
  const existing = persistPromises.get(id);
  if (existing) return existing;
  const p = upsertDevisRow(id, input, merged, mode, status, extra).finally(() => {
    if (persistPromises.get(id) === p) persistPromises.delete(id);
  });
  persistPromises.set(id, p);
  return p;
}

export async function ensureDevisPersisted(id: string): Promise<DevisPersistResult> {
  const pending = persistPromises.get(id);
  if (pending) {
    const ok = await pending;
    return ok
      ? { ok: true }
      : { ok: false, error: lastDevisPersistError };
  }
  return { ok: true };
}

export async function addDevisDraftPersisted(
  input: AddDevisDraftInput,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const id = addDevisDraft(input);
  const ok = await scheduleDevisPersist(
    id,
    input,
    mergeDevisDraftInput(id, input),
    "insert",
    "brouillon",
    { number: findDevisNumberById(id) },
  );
  if (!ok) {
    removeLocalDevis(id);
    return { ok: false, error: lastDevisPersistError };
  }
  return { ok: true, id };
}

export async function updateDevisDraftPersisted(
  id: string,
  input: AddDevisDraftInput,
): Promise<DevisPersistResult> {
  if (!updateDevisFromDraft(id, input)) {
    return {
      ok: false,
      error: "Ce devis ne peut plus être modifié.",
    };
  }
  return ensureDevisPersisted(id);
}

export async function loadDevisFromSupabase(force = false): Promise<void> {
  if (devisRemoteLoaded && !force) return;
  const artisanId = await resolveArtisanId();
  if (!artisanId) {
    USER_DEVIS.length = 0;
    for (const k of Object.keys(USER_DEVIS_EXTRA)) delete USER_DEVIS_EXTRA[k];
    devisRemoteLoaded = true;
    notifyDevisStoreListeners();
    return;
  }
  const { data, error } = await supabase
    .from("devis")
    .select(
      "id, numero, client_nom, client_email, client_telephone, client_adresse, objet, lignes, total_ht, tva_taux, total_ttc, statut, created_at",
    )
    .eq("artisan_id", artisanId)
    .order("created_at", { ascending: false });

  if (error) {
    devisRemoteLoaded = true;
    notifyDevisStoreListeners();
    return;
  }

  const rows = (data ?? []) as DevisDbRow[];
  USER_DEVIS.length = 0;
  for (const k of Object.keys(USER_DEVIS_EXTRA)) {
    if (!DEVIS_RUNTIME[k]) delete USER_DEVIS_EXTRA[k];
  }
  for (const row of rows) hydrateDevisFromRow(row);
  seedNumerotationFromExisting(rows.map((r) => r.numero));
  devisRemoteLoaded = true;
  notifyDevisStoreListeners();
}

const USER_DEVIS: Devis[] = [];
const USER_DEVIS_EXTRA: Record<
  string,
  Omit<
    DevisDetail,
    keyof Devis | "totalHt" | "tva" | "lines" | "amountTtc"
  > & {
    lines: readonly DevisLine[];
    draftForm?: DevisDraftFormData;
    onSiteSignature?: DevisOnSiteSignature;
  }
> = {};

function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0]!.charAt(0)}${parts[parts.length - 1]!.charAt(0)}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

function formatDocDateShort(d: Date): string {
  return d
    .toLocaleDateString("fr-FR", { day: "numeric", month: "short" })
    .replace(/\.$/, "");
}

function formatDocDateLong(d: Date): string {
  return d
    .toLocaleDateString("fr-FR", {
      day: "numeric",
      month: "short",
      year: "numeric",
    })
    .replace(/\.$/, "");
}

export type DevisDraftLineInput = {
  designation: string;
  quantity: number;
  unitPriceHt: number;
  tvaRate: number;
  sectionId?: string;
};

export type DevisRemiseMode = "percent" | "euro";

export type DevisLineSectionInput = {
  id: string;
  title: string;
};

export type DevisDraftTotalsInput = {
  totalHtBrut: number;
  totalHtNet: number;
  tvaByRate: Partial<Record<"20" | "10" | "5.5", number>>;
  totalTtc: number;
  acompteAmount: number;
  netAPayer: number;
};

export type DocumentMentionsDefaults = {
  paymentConditions: string;
  latePenalties: string;
  devisMentions: string;
  clientNote: string;
};

export const MENTIONS_DEFAULTS_STORAGE_KEY = "akno.facturation.defaultMentions.v1";

export const DEFAULT_MENTIONS_DEFAULTS: DocumentMentionsDefaults = {
  paymentConditions: "Paiement à 30 jours à réception de facture.",
  latePenalties:
    "Pénalités de retard : 3 fois le taux d'intérêt légal. Indemnité forfaitaire pour frais de recouvrement : 40 €.",
  devisMentions:
    "Devis reçu avant l'exécution des travaux. Bon pour accord, date et signature.",
  clientNote: "",
};

export type DevisDraftMentions = {
  paymentConditions: string;
  devisMentions: string;
  clientNote: string;
};

export function readMentionsDefaults(): DocumentMentionsDefaults {
  try {
    const raw = localStorage.getItem(MENTIONS_DEFAULTS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_MENTIONS_DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<DocumentMentionsDefaults>;
    return {
      paymentConditions:
        typeof parsed.paymentConditions === "string"
          ? parsed.paymentConditions
          : DEFAULT_MENTIONS_DEFAULTS.paymentConditions,
      latePenalties:
        typeof parsed.latePenalties === "string"
          ? parsed.latePenalties
          : DEFAULT_MENTIONS_DEFAULTS.latePenalties,
      devisMentions:
        typeof parsed.devisMentions === "string"
          ? parsed.devisMentions
          : DEFAULT_MENTIONS_DEFAULTS.devisMentions,
      clientNote:
        typeof parsed.clientNote === "string"
          ? parsed.clientNote
          : DEFAULT_MENTIONS_DEFAULTS.clientNote,
    };
  } catch {
    return { ...DEFAULT_MENTIONS_DEFAULTS };
  }
}

export function writeMentionsDefaults(next: DocumentMentionsDefaults): void {
  localStorage.setItem(MENTIONS_DEFAULTS_STORAGE_KEY, JSON.stringify(next));
}

export type DevisDraftFormData = {
  subject: string;
  validityDays: number;
  sections: DevisLineSectionInput[];
  remise: { mode: DevisRemiseMode; value: number };
  acomptePercent: number;
  totals: DevisDraftTotalsInput;
  mentions: DevisDraftMentions;
  editorLines?: DevisEditorLineStored[];
  paymentForm?: DevisPaymentFormStored;
  devisMentionsForm?: DevisMentionsFormStored;
  docPhotos?: DevisDocPhotoStored[];
  billingOptions?: DocumentBillingOptions;
};

export type AddDevisDraftInput = {
  clientName: string;
  client?: DevisClientSnapshot;
  chantierName?: string | null;
  subject?: string;
  validityDays?: number;
  lines: DevisDraftLineInput[];
  sections?: DevisLineSectionInput[];
  remise?: { mode: DevisRemiseMode; value: number };
  acomptePercent?: number;
  totals?: DevisDraftTotalsInput;
  mentions?: DevisDraftMentions;
  editorSnapshot?: DevisEditorSnapshot;
  billingOptions?: DocumentBillingOptions;
};

function amountTtcFromDraftLines(lines: DevisDraftLineInput[]): number {
  const ttc = lines.reduce((acc, l) => {
    const ht = l.quantity * l.unitPriceHt;
    return acc + ht * (1 + l.tvaRate / 100);
  }, 0);
  return Math.round(ttc);
}

function buildDevisDraftForm(input: AddDevisDraftInput, subject: string): DevisDraftFormData | undefined {
  if (!input.totals) return undefined;
  const emptyMentions: DevisDraftMentions = {
    paymentConditions: "",
    devisMentions: "",
    clientNote: "",
  };
  const mentions = input.mentions ?? emptyMentions;
  return {
    subject,
    validityDays: input.validityDays ?? 30,
    sections: input.sections ?? [],
    remise: input.remise ?? { mode: "percent", value: 0 },
    acomptePercent: input.acomptePercent ?? 0,
    totals: input.totals,
    mentions,
    editorLines: input.editorSnapshot?.editorLines,
    paymentForm: input.editorSnapshot?.paymentForm,
    devisMentionsForm: input.editorSnapshot?.devisMentionsForm,
    docPhotos: input.editorSnapshot?.docPhotos,
    billingOptions: input.billingOptions,
  };
}

function devisLinesFromInput(input: AddDevisDraftInput): DevisLine[] {
  return input.lines.map((l) => ({
    designation: l.designation,
    quantity: l.quantity,
    unitPriceHt: l.unitPriceHt,
  }));
}

export function getDevisNouveauDocSeed(id: string): DevisNouveauDocSeed | undefined {
  const detail = getDevisDetail(id);
  if (!detail) return undefined;
  const form = detail.draftForm;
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
      tvaRate: 20,
      unite: "u",
    }));
  }

  const mentions = form?.mentions;
  const clientNote = inputClientNoteFromMentions(mentions) ?? "";

  return {
    clientName: detail.clientName,
    client: detail.client,
    chantierName: detail.chantierName,
    subject: form?.subject ?? detail.subject,
    validityDays: form?.validityDays ?? 30,
    sections,
    editorLines,
    remise: form?.remise ?? { mode: "percent", value: 0 },
    acomptePercent: form?.acomptePercent ?? 0,
    paymentForm: form?.paymentForm,
    devisMentionsForm: form?.devisMentionsForm,
    clientNote,
    docPhotos: Array.isArray(form?.docPhotos) ? [...form.docPhotos] : [],
    billingOptions: form?.billingOptions,
  };
}

function inputClientNoteFromMentions(
  mentions: DevisDraftMentions | undefined,
): string | undefined {
  return typeof mentions?.clientNote === "string" ? mentions.clientNote : undefined;
}

function mergeDevisDraftInput(id: string, input: AddDevisDraftInput): {
  subject: string;
  amountTtc: number;
  storeLines: DevisLine[];
  draftForm: DevisDraftFormData | undefined;
  validUntil: string;
} {
  const subject =
    input.subject?.trim() ||
    input.lines[0]?.designation.trim() ||
    "Devis";
  const amountTtc =
    input.totals?.totalTtc ?? amountTtcFromDraftLines(input.lines);
  const storeLines = devisLinesFromInput(input);
  const draftForm = buildDevisDraftForm(input, subject);
  const validUntil = new Date();
  validUntil.setDate(validUntil.getDate() + (input.validityDays ?? 30));
  return {
    subject,
    amountTtc,
    storeLines,
    draftForm,
    validUntil: formatDocDateLong(validUntil),
  };
}

export function updateDevisFromDraft(
  id: string,
  input: AddDevisDraftInput,
): boolean {
  const detail = getDevisDetail(id);
  if (
    !detail ||
    detail.status === "signe" ||
    detail.status === "facture"
  )
    return false;
  const merged = mergeDevisDraftInput(id, input);

  const userIdx = USER_DEVIS.findIndex((d) => d.id === id);
  if (userIdx >= 0) {
    USER_DEVIS[userIdx] = {
      ...USER_DEVIS[userIdx]!,
      clientName: input.clientName,
      initials: initialsFromName(input.clientName),
      subject: merged.subject,
      amountTtc: merged.amountTtc,
    };
    const prev = USER_DEVIS_EXTRA[id];
    if (!prev) return false;
    USER_DEVIS_EXTRA[id] = {
      ...prev,
      chantierName: input.chantierName ?? null,
      lines: merged.storeLines,
      validUntil: merged.validUntil,
      draftForm: merged.draftForm,
      client: input.client ?? clientSnapshotForName(input.clientName),
      onSiteSignature: undefined,
    };
    void scheduleDevisPersist(
      id,
      input,
      merged,
      "update",
      detail.status,
      { history: prev.history, number: USER_DEVIS[userIdx]!.number },
    ).then((ok) => {
      if (ok) notifyDevisStoreListeners();
    });
    return true;
  }

  return false;
}

export function addDevisDraft(input: AddDevisDraftInput): string {
  const now = new Date();
  const id = crypto.randomUUID();
  const number = allocateNextDocumentNumber("devis", now.getFullYear());
  const merged = mergeDevisDraftInput(id, input);

  USER_DEVIS.push({
    id,
    number,
    clientName: input.clientName,
    initials: initialsFromName(input.clientName),
    subject: merged.subject,
    amountTtc: merged.amountTtc,
    status: "brouillon",
    dateShort: formatDocDateShort(now),
    section: "recent",
  });

  USER_DEVIS_EXTRA[id] = {
    issuedAt: formatDocDateLong(now),
    validUntil: merged.validUntil,
    chantierName: input.chantierName ?? null,
    lines: merged.storeLines,
    history: [],
    client: input.client ?? clientSnapshotForName(input.clientName),
    createdAt: now.toISOString(),
    ...(merged.draftForm ? { draftForm: merged.draftForm } : {}),
  };

  void scheduleDevisPersist(id, input, merged, "insert", "brouillon", {
    number,
  }).then((ok) => {
    if (ok) notifyDevisStoreListeners();
  });

  return id;
}

export function findDevisIdByNumber(number: string): string | undefined {
  return getAllDevis().find((d) => d.number === number)?.id;
}

export function markDevisInvoiced(devisId: string, factureId: string): void {
  DEVIS_RUNTIME[devisId] = {
    ...(DEVIS_RUNTIME[devisId] ?? {}),
    status: "facture",
    linkedFactureId: factureId,
  };
  const userIdx = USER_DEVIS.findIndex((d) => d.id === devisId);
  if (userIdx >= 0) {
    USER_DEVIS[userIdx] = { ...USER_DEVIS[userIdx]!, status: "facture" };
  }
}

export function duplicateDevisDirect(sourceId: string): string | null {
  const seed = getDevisNouveauDocSeed(sourceId);
  if (!seed) return null;
  const lines = seed.editorLines.map((l) => ({
    designation: l.designation,
    quantity: l.quantity,
    unitPriceHt: l.unitPriceHt,
    tvaRate: l.tvaRate,
  }));
  const totalTtc = amountTtcFromDraftLines(lines);
  const totalHtBrut = lines.reduce(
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
  const totalHtNet = totalHtBrut - remiseAmount;
  const totalTva = totalTtc - totalHtNet;

  return addDevisDraft({
    clientName: seed.clientName,
    client: seed.client,
    chantierName: seed.chantierName,
    subject: seed.subject,
    validityDays: seed.validityDays,
    lines,
    sections: seed.sections,
    remise: seed.remise,
    acomptePercent: seed.acomptePercent,
    totals: {
      totalHtBrut,
      totalHtNet,
      tvaByRate: { 20: totalTva },
      totalTtc,
      acompteAmount: 0,
      netAPayer: totalTtc,
    },
    editorSnapshot: {
      editorLines: seed.editorLines,
      paymentForm: seed.paymentForm,
      devisMentionsForm: seed.devisMentionsForm,
      clientNote: seed.clientNote,
      docPhotos: seed.docPhotos,
    },
    mentions: {
      paymentConditions: "",
      devisMentions: "",
      clientNote: seed.clientNote,
    },
  });
}

export function getUserDevis(): readonly Devis[] {
  return USER_DEVIS;
}

export function getAllDevis(): Devis[] {
  return USER_DEVIS.map((d) => {
    const patch = DEVIS_RUNTIME[d.id];
    if (!patch) return d;
    return {
      ...d,
      status: patch.status ?? d.status,
      clientName: patch.clientName ?? d.clientName,
      subject: patch.subject ?? d.subject,
      amountTtc: patch.amountTtc ?? d.amountTtc,
    };
  });
}

export function deleteDevis(id: string): boolean {
  const userIdx = USER_DEVIS.findIndex((d) => d.id === id);
  if (userIdx >= 0) {
    USER_DEVIS.splice(userIdx, 1);
    delete USER_DEVIS_EXTRA[id];
    delete DEVIS_RUNTIME[id];
    void resolveArtisanId().then((artisanId) => {
      if (!artisanId) return;
      void supabase
        .from("devis")
        .delete()
        .eq("id", id)
        .eq("artisan_id", artisanId);
    });
    notifyDevisStoreListeners();
    return true;
  }
  return false;
}

export function applyDevisEnvoiLocal(
  id: string,
  patch: {
    status: DevisStatus;
    history: readonly DevisHistoryEntry[];
    client?: DevisClientSnapshot;
  },
): void {
  const idx = USER_DEVIS.findIndex((d) => d.id === id);
  if (idx >= 0) {
    USER_DEVIS[idx] = { ...USER_DEVIS[idx]!, status: patch.status };
  }
  const prev = USER_DEVIS_EXTRA[id];
  if (prev) {
    USER_DEVIS_EXTRA[id] = {
      ...prev,
      history: [...patch.history],
      client: patch.client ?? prev.client,
    };
  }
  DEVIS_RUNTIME[id] = {
    ...(DEVIS_RUNTIME[id] ?? {}),
    status: patch.status,
    history: patch.history,
    client: patch.client,
  };
  notifyDevisStoreListeners();
}

export function recordDevisFactureCreated(
  devisId: string,
  factureNumber: string,
): boolean {
  const base = USER_DEVIS.find((d) => d.id === devisId);
  const extra = USER_DEVIS_EXTRA[devisId];
  if (!base || !extra) return false;

  const entry: DevisHistoryEntry = {
    kind: "facture",
    label: `Facture ${factureNumber} créée`,
    date: formatDevisHistoryStamp(new Date()),
  };

  const userIdx = USER_DEVIS.findIndex((d) => d.id === devisId);
  if (userIdx >= 0) {
    const prev = USER_DEVIS_EXTRA[devisId];
    if (prev) {
      USER_DEVIS_EXTRA[devisId] = {
        ...prev,
        history: [...prev.history, entry],
      };
    }
    return true;
  }
  return false;
}

export function listDevisNumbers(): string[] {
  return getAllDevis().map((d) => d.number);
}

if (typeof window !== "undefined") {
  void loadDevisFromSupabase();
  supabase.auth.onAuthStateChange(() => {
    devisRemoteLoaded = false;
    void loadDevisFromSupabase(true);
  });
}