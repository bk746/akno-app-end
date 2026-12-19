import { cleanSiren } from "../lib/clientPro";
import { docTotals, normPu, normQ, remiseLinesFor } from "../lib/docCalc";
import {
  allocateNextDocumentNumber,
  allocateServerDevisNumber,
  seedNumerotationFromExisting,
} from "../lib/numerotation";
import { cleanTravauxInfo, type DevisTravauxInfo } from "../lib/conformite";
import { getAuthUser, supabase } from "../lib/supabase";
import { showToast } from "../components/AppToast";
import { isCreatedAfterUnreadBaseline } from "../lib/facturationUnread";
import { peekSessionUserId } from "../lib/sessionUser";
import { fmtDate, fmtTime } from "../lib/intlCache";
import {
  DEFAULT_DOC_CURRENCY,
  normalizeDocCurrency,
  withDocCurrency,
  type DocCurrency,
} from "../lib/currency";

const AKNO_USER_CONTACTS_KEY = "akno-user-contacts";
const AKNO_CLIENT_PROFILES_KEY = "akno.client.profiles.v1";

export type DevisClientSnapshot = {
  contactId: string;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  postalCode?: string;
  city?: string;
  /** Client professionnel (client_fiches.type_client = « pro ») : son SIREN figure alors sur les factures. */
  pro?: boolean;
  /** SIREN à 9 chiffres (sans espaces). */
  siren?: string;
};

let contactRowsCache: { id: string; name: string }[] | null = null;

export function ficheKey(n: string): string {
  return (n || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/^(m\.|mme|mr|monsieur|madame)\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function mergeContactRows(
  buckets: { id: string; name: string }[][],
): { id: string; name: string }[] {
  const map = new Map<string, { id: string; name: string }>();
  const names = new Set<string>();
  for (const list of buckets) {
    for (const r of list) {
      const name = r.name.trim();
      if (!name) continue;
      const id = (r.id?.trim() || ficheKey(name)).trim();
      /* Un client créé sur l'appareil et sa fiche enregistrée en base ne forment qu'une seule ligne. */
      const nameKey = ficheKey(name);
      if (!map.has(id) && !names.has(nameKey)) {
        map.set(id, { id, name });
        names.add(nameKey);
      }
    }
  }
  return [...map.values()].sort((a, b) =>
    a.name.localeCompare(b.name, "fr"),
  );
}

export function appendUserContactRow(row: { id: string; name: string }): void {
  const rows = readUserContactRows();
  rows.push(row);
  localStorage.setItem(AKNO_USER_CONTACTS_KEY, JSON.stringify(rows));
  contactRowsCache = null;
}

export async function refreshContactRowsFromSupabase(): Promise<
  { id: string; name: string }[]
> {
  const local = readUserContactRows();
  const user = await getAuthUser();
  if (!user) {
    contactRowsCache = mergeContactRows([local]);
    return contactRowsCache;
  }
  const buckets: { id: string; name: string }[][] = [local];
  let ficheRowsLite: FicheRowLite[] = [];
  let meta = readClientsMeta();

  const { data: fichesRaw, error: fErr } = await supabase
    .from("client_fiches")
    .select("cle, nom, telephone, email, adresse, ville, siren, type_client, notes, created_at, updated_at")
    .eq("artisan_id", user.id);
  /* AD-134 · la ligne technique (mémoire des clients supprimés / renommés) n'est pas un client. */
  const metaRow = Array.isArray(fichesRaw)
    ? fichesRaw.find((row) => String((row as Record<string, unknown>).cle ?? "") === CLIENTS_META_CLE)
    : undefined;
  if (!fErr && Array.isArray(fichesRaw)) {
    if (metaRow) {
      meta = parseClientsMeta((metaRow as Record<string, unknown>).notes);
      writeClientsMetaLocal(meta);
    }
  }
  const fiches = Array.isArray(fichesRaw)
    ? fichesRaw.filter((row) => String((row as Record<string, unknown>).cle ?? "") !== CLIENTS_META_CLE)
    : fichesRaw;
  if (!fErr && Array.isArray(fiches)) {
    ficheRowsLite = fiches.map((row) => {
      const r = row as Record<string, unknown>;
      return {
        cle: String(r.cle ?? "").trim(),
        nom: String(r.nom ?? "").trim(),
        created_at: (r.created_at as string | null) ?? null,
        updated_at: (r.updated_at as string | null) ?? null,
      };
    });
    buckets.push(
      fiches
        .map((row) => {
          const r = row as Record<string, unknown>;
          const nom = String(r.nom ?? r.name ?? "").trim();
          const cle = String(r.cle ?? "").trim();
          const id = cle || ficheKey(nom);
          return { id, name: nom };
        })
        .filter((x) => x.name),
    );
    for (const row of fiches) {
      const r = row as Record<string, unknown>;
      const nom = String(r.nom ?? "").trim();
      if (!nom) continue;
      const noteCle = String(r.cle ?? "").trim() || ficheKey(nom);
      const dbNotes = typeof r.notes === "string" ? r.notes : "";
      if (dbNotes.trim() && !getClientNotes(noteCle)) setClientNotes(noteCle, dbNotes);
      const cle = String(r.cle ?? "").trim();
      const id = cle || ficheKey(nom);
      const adresse = String(r.adresse ?? "").trim();
      const parsed = parseFrenchAddress(adresse);
      const dbSiren = cleanSiren(r.siren);
      const dbPro = String(r.type_client ?? "") === "pro" || dbSiren.length > 0;
      /* Client pro : la base fait foi ; sans information en base, on garde ce qui est enregistré sur l'appareil. */
      const known = readStoredClientProfiles()[id];
      const pro = dbPro ? true : known?.pro;
      const siren = dbSiren || (dbPro ? undefined : known?.siren) || undefined;
      registerUserClientProfile({
        contactId: id,
        name: nom,
        phone: String(r.telephone ?? "").trim() || undefined,
        email: String(r.email ?? "").trim() || undefined,
        address: parsed.address ?? (adresse || undefined),
        postalCode: parsed.postalCode,
        city: String(r.ville ?? "").trim() || parsed.city,
        ...(pro ? { pro: true } : {}),
        ...(siren ? { siren } : {}),
      });
    }
  }

  const { data: devisRows, error: dErr } = await supabase
    .from("devis")
    .select("client_nom, client_telephone, client_email, client_adresse")
    .eq("artisan_id", user.id);
  if (!dErr && Array.isArray(devisRows)) {
    buckets.push(
      devisRows
        .map((row) => {
          const r = row as Record<string, unknown>;
          const name = String(r.client_nom ?? "").trim();
          const id = ficheKey(name);
          return { id, name };
        })
        .filter((x) => x.name),
    );
  }

  /* AD-134 · clients renommés : les devis gardent l'ancien nom, rattaché au nom actuel. */
  const known = mergeContactRows(buckets.slice(0, 2));
  const devisIndex = buckets.length - 1;
  const devisBucket = buckets[devisIndex]!;
  if (devisIndex >= 1 && !dErr && Object.keys(meta.aliases).length > 0) {
    buckets[devisIndex] = devisBucket.map((d) => {
      const k = ficheKey(d.name);
      const target = resolveAliasKey(k, meta);
      if (target === k) return d;
      const current = known.find((r) => ficheKey(r.name) === target);
      return current ? { id: current.id, name: current.name } : d;
    });
  }

  contactRowsCache = applyDeletedClients(mergeContactRows(buckets), ficheRowsLite, meta);
  return contactRowsCache;
}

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

/** AD-102 · Toutes les fiches client connues sur l'appareil, lues en une fois (liste Clients). */
export function getAllClientSnapshots(): Record<string, DevisClientSnapshot> {
  return readStoredClientProfiles();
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

/**
 * AD-96 · Enregistre dans les contacts un client saisi dans le formulaire « Nouveau client »
 * (même enregistrement que Contacts, Nouveau devis et Nouveau chantier) et renvoie sa fiche.
 */
export function saveNewClientContact(draft: {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  address: string;
  pro: boolean;
  siren: string;
}): DevisClientSnapshot {
  const name = `${draft.firstName} ${draft.lastName}`.trim();
  const id = `contact-${Date.now()}`;
  /* AD-134 · un client supprimé puis recréé redevient visible. */
  const revivedMeta = forgetDeletedClient(id, name);
  if (revivedMeta) void saveClientsMetaToDb(revivedMeta);
  appendUserContactRow({ id, name });
  const parsed = parseFrenchAddress(draft.address);
  const snapshot: DevisClientSnapshot = {
    contactId: id,
    name,
    phone: draft.phone.trim() || undefined,
    email: draft.email.trim() || undefined,
    address: parsed.address,
    postalCode: parsed.postalCode,
    city: parsed.city,
    ...(draft.pro ? { pro: true } : {}),
    ...(draft.pro && draft.siren ? { siren: draft.siren } : {}),
  };
  registerUserClientProfile(snapshot);
  if (draft.pro) void saveClientPro(id, { pro: true, siren: draft.siren });
  return snapshot;
}

export function resolveContactIdByName(name: string): string | undefined {
  const needle = name.trim();
  if (!needle) return undefined;
  const rows = listAllContactRows();
  const row = rows.find((c) => c.name === needle);
  if (row) return row.id;
  /* AD-134 · ancien nom d'un client renommé. */
  const k = ficheKey(needle);
  const target = resolveAliasKey(k);
  if (target !== k) return rows.find((c) => ficheKey(c.name) === target)?.id;
  return undefined;
}

export function getClientSnapshotByContactId(
  contactId: string,
): DevisClientSnapshot | undefined {
  const id = contactId.trim();
  if (!id) return undefined;
  const stored = readStoredClientProfiles()[id];
  if (stored) return { ...stored };

  const row = listAllContactRows().find((c) => c.id === id);
  if (!row) return undefined;
  return {
    contactId: id,
    name: row.name,
  };
}

export function clientSnapshotForName(name: string): DevisClientSnapshot | undefined {
  const contactId = resolveContactIdByName(name);
  if (!contactId) return undefined;
  return getClientSnapshotByContactId(contactId);
}

/** Enregistre « client professionnel » + SIREN : sur l'appareil, puis dans client_fiches (colonnes type_client et siren).
    Renvoie un message d'erreur (tutoiement) si la base refuse, null sinon. */
export async function saveClientPro(
  contactId: string,
  value: { pro: boolean; siren: string },
): Promise<string | null> {
  const snap = getClientSnapshotByContactId(contactId);
  if (!snap) return "Client introuvable.";
  const siren = cleanSiren(value.siren);
  const next: DevisClientSnapshot = { ...snap, pro: value.pro };
  if (value.pro && siren) next.siren = siren;
  else delete next.siren;
  if (!value.pro) delete next.pro;
  registerUserClientProfile(next);
  return syncClientFicheToDb(next);
}

async function syncClientFicheToDb(c: DevisClientSnapshot): Promise<string | null> {
  const user = await getAuthUser();
  if (!user) return null;
  const keys = [...new Set([c.contactId, ficheKey(c.name)].filter(Boolean))];
  const { data: found, error } = await supabase
    .from("client_fiches")
    .select("cle, type_client")
    .eq("artisan_id", user.id)
    .in("cle", keys);
  if (error) return "Le SIREN est enregistré sur cet appareil, mais pas encore dans ton compte. Réessaie plus tard.";
  const siren = c.pro && c.siren ? c.siren : null;
  const existing = (found ?? [])[0] as { cle: string; type_client: string | null } | undefined;
  if (existing) {
    const type = c.pro ? "pro" : existing.type_client === "pro" ? "particulier" : existing.type_client;
    const { error: uErr } = await supabase
      .from("client_fiches")
      .update({ type_client: type, siren, updated_at: new Date().toISOString() })
      .eq("artisan_id", user.id)
      .eq("cle", existing.cle);
    return uErr ? "Enregistrement impossible pour le moment. Réessaie." : null;
  }
  if (!c.pro) return null;
  const { error: iErr } = await supabase.from("client_fiches").insert({
    artisan_id: user.id,
    cle: ficheKey(c.name),
    nom: c.name,
    telephone: c.phone?.trim() || null,
    email: c.email?.trim() || null,
    adresse: formatClientSnapshotAddress(c) || null,
    ville: c.city?.trim() || null,
    type_client: "pro",
    siren,
  });
  return iErr ? "Enregistrement impossible pour le moment. Réessaie." : null;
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

export function listAllDevisForArtisan(): ClientDevisListItem[] {
  return getAllDevis()
    .map((base) => {
      const detail = getDevisDetail(base.id);
      if (!detail) return null;
      const createdAt = detail.createdAt?.trim();
      const sortMs = createdAt ? Date.parse(createdAt) : Number.NaN;
      return {
        item: {
          id: base.id,
          number: base.number,
          subject: detail.subject,
          amountTtc: base.amountTtc,
          status: detail.status,
        } satisfies ClientDevisListItem,
        sortMs: Number.isFinite(sortMs) ? sortMs : 0,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null)
    .sort(
      (a, b) =>
        b.sortMs - a.sortMs ||
        b.item.number.localeCompare(a.item.number, "fr"),
    )
    .map((row) => row.item);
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

/** @deprecated Préférer fetchCallsForClientName (Supabase). */
export function listReceptionCallsForClient(
  _clientName: string,
): ClientReceptionCall[] {
  return [];
}

export function listAllContactRows(): { id: string; name: string }[] {
  if (contactRowsCache) return contactRowsCache;
  /* AD-134 · avant la réponse du compte, les clients supprimés restent masqués. */
  return applyDeletedClients(readUserContactRows(), [], readClientsMeta());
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
  delayId: "reception" | "15" | "30" | "45" | "45fm" | "60";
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
  travaux?: DevisTravauxInfo;
  /** AD-110 · Monnaie du devis (absente = euro). */
  currency?: DocCurrency;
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

function sumLinesHt(lines: readonly DevisLine[]): number {
  return lines.reduce((acc, l) => acc + l.quantity * l.unitPriceHt, 0);
}

function formatDevisHistoryStamp(d: Date): string {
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

/* Devis facturés · le statut « Facturé » n'était posé qu'en mémoire (markDevisInvoiced) : la base n'a pas de
   statut « facture » (devis_statut_check), donc après rechargement le devis reprenait son ancien statut
   (brouillon, en attente…). On le déduit ici des factures liées, sans rien écrire en base.
   - DEVIS_FINAL_FACTURE : devis dont la facture de solde, la facture simple ou la dernière situation (100 %)
     est émise (numérotée) et non annulée → affiché « Facturé ».
   - DEVIS_ISSUED_LINK : devis auquel une facture émise est rattachée par factures.devis_id (acompte compris) :
     la base refuse sa suppression (la clé étrangère remettrait devis_id à NULL sur une facture émise). */
const DEVIS_FINAL_FACTURE = new Map<string, string>();
const DEVIS_ISSUED_LINK = new Map<string, string>();
let devisFacturesLinksLoaded = false;

export type DevisLinkedFacture = {
  id: string;
  /** Numéro officiel ; vide tant que la facture est un brouillon. */
  number: string;
  /** Lien réel factures.devis_id (celui que la base détache à la suppression du devis). */
  devisId: string | null;
  /** Devis d'origine (devis_id, sinon sourceDevisId enregistré dans la facture). */
  sourceDevisId?: string;
  factureType: string;
  typeLabel: string;
  statusHeader: string;
  situationPercents?: readonly number[];
};

/** Appelé par le store des factures après chaque chargement ou mise à jour des factures. */
export function syncDevisFactureLinks(factures: readonly DevisLinkedFacture[]): void {
  DEVIS_FINAL_FACTURE.clear();
  DEVIS_ISSUED_LINK.clear();
  for (const f of factures) {
    const issued = Boolean(f.number?.trim()) && f.statusHeader !== "Brouillon";
    if (!issued) continue;
    if (f.devisId && !DEVIS_ISSUED_LINK.has(f.devisId)) {
      DEVIS_ISSUED_LINK.set(f.devisId, f.number.trim());
    }
    if (f.statusHeader === "Annulée") continue;
    const devisId = f.devisId || f.sourceDevisId;
    if (!devisId) continue;
    let final = false;
    if (f.factureType === "solde" || f.typeLabel === "Facture simple") {
      final = true;
    } else if (f.factureType === "situation") {
      const pcts = f.situationPercents ?? [];
      final = pcts.length > 0 && pcts.every((p) => p >= 99.999);
    }
    if (final && !DEVIS_FINAL_FACTURE.has(devisId)) {
      DEVIS_FINAL_FACTURE.set(devisId, f.id);
    }
  }
  devisFacturesLinksLoaded = true;
  notifyDevisStoreListeners();
}

function resolvedDevisStatus(
  id: string,
  baseStatus: DevisStatus,
  patchStatus: DevisStatus | undefined,
): DevisStatus {
  if (DEVIS_FINAL_FACTURE.has(id)) return "facture";
  const s = patchStatus ?? baseStatus;
  /* « Facturé » posé en mémoire à la création d'un brouillon de facture de solde : tant que la facture
     n'est pas émise, le devis garde son statut enregistré. */
  if (s === "facture" && devisFacturesLinksLoaded) return baseStatus;
  return s;
}

function resolvedLinkedFactureId(id: string, patchLinked: string | undefined): string | undefined {
  return DEVIS_FINAL_FACTURE.get(id) ?? (devisFacturesLinksLoaded ? undefined : patchLinked);
}

/* AD-109 · Devis vus (point bleu « nouveau ») conservés dans localStorage, une clé par compte
   (« akno.devis.seen.v1:<uid> »). Avant, seenAt ne vivait qu'en mémoire : le point revenait à chaque
   relancement de l'app. La clé contient l'uid, donc la purge de sessionCleanup la garde tant que le
   même compte reste connecté et la supprime à la déconnexion. */
const DEVIS_SEEN_STORAGE_PREFIX = "akno.devis.seen.v1:";

/** Compte dont les devis sont chargés (posé par loadDevisFromSupabase avant l'hydratation). */
let devisSeenUid = "";

function devisSeenAccountUid(): string {
  return devisSeenUid || peekSessionUserId();
}

/** Lit { id: seenAt } du compte et retire les entrées vues il y a plus de 24 h (inutiles : le point
    n'est affiché que pour les devis créés il y a moins de 24 h, donc vus il y a moins de 24 h). */
function readDevisSeenLocal(nowMs = Date.now()): Record<string, string> {
  const uid = devisSeenAccountUid();
  if (!uid) return {};
  try {
    const raw = globalThis.localStorage?.getItem(DEVIS_SEEN_STORAGE_PREFIX + uid);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const entries = Object.entries(parsed as Record<string, unknown>);
    const out: Record<string, string> = {};
    for (const [id, seenAt] of entries) {
      if (typeof seenAt !== "string") continue;
      const t = Date.parse(seenAt);
      if (Number.isNaN(t) || nowMs - t >= DEVIS_NEW_MAX_AGE_MS) continue;
      out[id] = seenAt;
    }
    if (Object.keys(out).length !== entries.length) {
      try {
        globalThis.localStorage?.setItem(
          DEVIS_SEEN_STORAGE_PREFIX + uid,
          JSON.stringify(out),
        );
      } catch {
        /* purge impossible : sans effet sur l'affichage */
      }
    }
    return out;
  } catch {
    return {};
  }
}

function seenLocal(id: string): string | undefined {
  return readDevisSeenLocal()[id];
}

function saveDevisSeenLocal(id: string, seenAt: string): void {
  const uid = devisSeenAccountUid();
  if (!uid) return;
  try {
    const map = readDevisSeenLocal();
    map[id] = seenAt;
    globalThis.localStorage?.setItem(
      DEVIS_SEEN_STORAGE_PREFIX + uid,
      JSON.stringify(map),
    );
  } catch {
    /* stockage indisponible : le marquage reste en mémoire pour cette session */
  }
}

export function getDevisDetail(id: string): DevisDetail | undefined {
  if (DEVIS_DELETED.has(id)) return undefined;
  const base = USER_DEVIS.find((d) => d.id === id);
  const extra = USER_DEVIS_EXTRA[id];
  if (!base || !extra) return undefined;
  const patch = DEVIS_RUNTIME[id];
  const totalHt = sumLinesHt(extra.lines);
  const tva = Math.max(0, base.amountTtc - totalHt);
  const history = patch?.history ?? extra.history;
  const status = resolvedDevisStatus(id, base.status, patch?.status);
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
    linkedFactureId: resolvedLinkedFactureId(id, patch?.linkedFactureId),
    createdAt: patch?.createdAt ?? extra.createdAt,
    seenAt: patch?.seenAt ?? extra.seenAt,
  };
}

export function isDevisUnread(id: string): boolean {
  const detail = getDevisDetail(id);
  if (!detail?.createdAt || detail.seenAt || seenLocal(id)) return false;
  return isCreatedAfterUnreadBaseline(detail.createdAt);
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
  saveDevisSeenLocal(id, seenAt);
  return true;
}

/** Premier passage Facturation : marquer l'existant sans condition. */
export function seedMarkDevisSeen(id: string): void {
  if (seenLocal(id) || getDevisDetail(id)?.seenAt) return;
  const seenAt = new Date().toISOString();
  DEVIS_RUNTIME[id] = { ...(DEVIS_RUNTIME[id] ?? {}), seenAt };
  if (USER_DEVIS_EXTRA[id]) {
    USER_DEVIS_EXTRA[id] = { ...USER_DEVIS_EXTRA[id]!, seenAt };
  }
  saveDevisSeenLocal(id, seenAt);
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

export function formatDevisAmountTtc(amount: number, currency?: string | null): string {
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? "−" : "";
  const digits = Math.abs(rounded).toString();
  const spaced = digits.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return withDocCurrency(`${sign}${spaced} €`, currency);
}

/** AD-110 · Monnaie d'un devis (absente = euro). */
export function getDevisCurrency(id: string | undefined | null): DocCurrency {
  if (!id) return DEFAULT_DOC_CURRENCY;
  return normalizeDocCurrency(getDevisDetail(id)?.draftForm?.currency);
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
  "Impossible d'enregistrer le devis. Vérifie ta connexion et réessaie.";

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

/* AD-91 · Identifiant du compte lu dans la session locale (comme les factures), sans appel réseau.
   Avant : getAuthUser() → /auth/v1/user ; au retour d'arrière-plan sur iPhone, cette requête échoue souvent
   (réseau pas encore revenu, réponse perdue) et renvoie user = null → la liste des devis était vidée. */
async function resolveArtisanId(): Promise<string | null> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.user?.id) return session.user.id;
  } catch {
    /* on tente l'appel réseau ci-dessous */
  }
  try {
    const user = await getAuthUser();
    if (user?.id) return user.id;
  } catch {
    /* réseau indisponible */
  }
  return null;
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

function clientProMeta(
  client: DevisClientSnapshot | undefined,
): { clientPro?: true; clientSiren?: string } {
  if (!client?.pro) return {};
  const siren = cleanSiren(client.siren);
  return { clientPro: true, ...(siren ? { clientSiren: siren } : {}) };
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
      q: normQ(line.quantity),
      u: (line.unite || "u").slice(0, 12),
      pu: normPu(line.unitPriceHt),
      tv: line.tvaRate,
    });
  }
  /* Remise globale enregistrée en lignes « rem » par taux : le serveur (acompte, facture) la retrouve telle quelle. */
  out.push(
    ...remiseLinesFor(
      editorLines
        .filter((l) => l.designation.trim())
        .map((l) => ({ q: l.quantity, pu: l.unitPriceHt, tv: l.tvaRate })),
      input.remise,
    ),
  );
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
        /* Client professionnel : conservé sur le devis (la table devis n'a pas de colonne SIREN). */
        ...clientProMeta(input.client ?? clientSnapshotForName(input.clientName)),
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
    if (o.k === "sec" || o.k === "meta" || o.k === "rem") continue;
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
  let patch = DEVIS_RUNTIME[row.id];
  /* AD-91 · Signé / refusé côté client (page publique) : la base fait foi sur le statut local
     « en attente » posé à l'envoi, sinon le devis restait « En attente » jusqu'au relancement de l'app. */
  if (
    patch?.status &&
    (patch.status === "en_attente" || patch.status === "brouillon") &&
    status !== "en_attente" &&
    status !== "brouillon"
  ) {
    const { status: _stale, ...rest } = patch;
    DEVIS_RUNTIME[row.id] = rest;
    patch = rest;
  }
  const clientName = row.client_nom?.trim() || "Client";
  const parsedAddr = parseFrenchAddress(row.client_adresse ?? "");
  const named = clientSnapshotForName(clientName);
  const metaPro = akno.clientPro === true;
  const metaSiren = cleanSiren(akno.clientSiren);
  const pro = metaPro || named?.pro === true;
  const siren = metaSiren || cleanSiren(named?.siren);
  const client: DevisClientSnapshot = {
    contactId: resolveContactIdByName(clientName) ?? "",
    name: clientName,
    email: row.client_email?.trim() || undefined,
    phone: row.client_telephone?.trim() || undefined,
    address: parsedAddr.address,
    postalCode: parsedAddr.postalCode,
    city: parsedAddr.city,
    ...(pro ? { pro: true } : {}),
    ...(pro && siren ? { siren } : {}),
  };
  if (client.contactId && client.email) {
    /* Le profil client garde son propre réglage « pro » (la fiche client fait foi, pas un ancien devis). */
    const { pro: _p, siren: _s, ...plain } = client;
    registerUserClientProfile({
      ...plain,
      ...(named?.pro ? { pro: true } : {}),
      ...(named?.pro && named.siren ? { siren: named.siren } : {}),
    });
  }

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
    seenAt: patch?.seenAt ?? seenLocal(row.id),
  };
}

/** Détail d'un devis reconstruit depuis la ligne publique (page client /accept/:token),
    sans toucher aux stores : même modèle que l'aperçu de l'app → document identique. */
export function devisDetailFromPublicRow(row: {
  numero: string;
  client_nom?: string | null;
  client_adresse?: string | null;
  objet?: string | null;
  lignes: unknown;
  total_ttc?: number | string | null;
  created_at?: string | null;
}): DevisDetail {
  const meta = metaFromLignes(row.lignes);
  const akno =
    meta.akno && typeof meta.akno === "object"
      ? (meta.akno as Record<string, unknown>)
      : {};
  const draftForm = akno.draftForm as DevisDraftFormData | undefined;
  const chantierName =
    (typeof akno.chantierName === "string" ? akno.chantierName : null) ??
    (typeof meta.site === "string" ? meta.site : null);
  const lines = linesFromLignesJson(row.lignes);
  const amountTtc = num(row.total_ttc);
  const created = row.created_at ? new Date(row.created_at) : new Date();
  const clientName = row.client_nom?.trim() || "Client";
  const parsedAddr = parseFrenchAddress(row.client_adresse ?? "");
  const days = Number(meta.validite) > 0 ? Number(meta.validite) : 30;
  const validDate = new Date(created);
  validDate.setDate(validDate.getDate() + days);
  const totalHt = sumLinesHt(lines);
  return {
    id: "public",
    number: row.numero,
    clientName,
    initials: initialsFromName(clientName),
    subject: row.objet?.trim() || "Devis",
    amountTtc,
    status: "en_attente",
    dateShort: formatDocDateShort(created),
    section: "recent",
    issuedAt: formatDocDateLong(created),
    validUntil: formatDocDateLong(validDate),
    chantierName,
    lines,
    totalHt,
    tva: Math.max(0, amountTtc - totalHt),
    history: [],
    draftForm,
    client: {
      contactId: "",
      name: clientName,
      address: parsedAddr.address,
      postalCode: parsedAddr.postalCode,
      city: parsedAddr.city,
      ...(akno.clientPro === true ? { pro: true } : {}),
      ...(akno.clientPro === true && cleanSiren(akno.clientSiren)
        ? { siren: cleanSiren(akno.clientSiren) }
        : {}),
    },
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
      "Connecte-toi pour enregistrer le devis dans ton compte.";
    return false;
  }

  const client = input.client ?? clientSnapshotForName(input.clientName);
  const lignes = buildLignesJsonb(input, merged, extra);
  let numero =
    extra?.number ?? findDevisNumberById(id) ?? allocateNextDocumentNumber("devis", new Date().getFullYear());
  if (mode === "insert") {
    /* Numéro attribué par la base (compteur atomique, même format D-AAAA-NNN sur tous les appareils et côté serveur) ;
       le compteur local ne sert qu'en repli si la base ne répond pas. */
    const serverNumero = await allocateServerDevisNumber();
    if (serverNumero && serverNumero !== numero) {
      numero = serverNumero;
      const idx = USER_DEVIS.findIndex((d) => d.id === id);
      if (idx >= 0) USER_DEVIS[idx] = { ...USER_DEVIS[idx]!, number: serverNumero };
    }
  }
  const totalHt = num(input.totals?.totalHtNet ?? sumLinesHt(merged.storeLines));
  const totalTtc = num(merged.amountTtc);
  const row = {
    artisan_id: artisanId,
    numero,
    client_nom: input.clientName.trim() || "Client",
    /* devis.client_email est NOT NULL en base (défaut '') : un null explicite fait échouer l'insert
       pour un client sans e-mail. On écrit toujours une chaîne ('' = pas d'e-mail). */
    client_email: (client?.email ?? "").trim(),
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

let devisLoadGen = 0;
let devisRetryTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleDevisRetry(): void {
  if (typeof window === "undefined" || devisRetryTimer) return;
  devisRetryTimer = setTimeout(() => {
    devisRetryTimer = null;
    void loadDevisFromSupabase(true);
  }, 2500);
}

export async function loadDevisFromSupabase(force = false): Promise<void> {
  if (devisRemoteLoaded && !force) return;
  const gen = ++devisLoadGen;
  const artisanId = await resolveArtisanId();
  if (gen !== devisLoadGen) return;
  if (!artisanId) {
    /* AD-91 · Session encore présente sur l'appareil : échec passager (retour d'arrière-plan, réseau).
       On garde la liste affichée et on réessaie, au lieu d'afficher « Aucun devis ». */
    if (peekSessionUserId()) {
      scheduleDevisRetry();
      return;
    }
    USER_DEVIS.length = 0;
    for (const k of Object.keys(USER_DEVIS_EXTRA)) delete USER_DEVIS_EXTRA[k];
    devisRemoteLoaded = true;
    notifyDevisStoreListeners();
    return;
  }
  devisSeenUid = artisanId;
  const { data, error } = await supabase
    .from("devis")
    .select(
      "id, numero, client_nom, client_email, client_telephone, client_adresse, objet, lignes, total_ht, tva_taux, total_ttc, statut, created_at",
    )
    .eq("artisan_id", artisanId)
    .order("created_at", { ascending: false });
  if (gen !== devisLoadGen) return;

  if (error) {
    /* Liste conservée telle quelle ; nouvel essai si rien n'a encore pu être chargé. */
    if (USER_DEVIS.length === 0) scheduleDevisRetry();
    devisRemoteLoaded = true;
    notifyDevisStoreListeners();
    return;
  }

  const rows = (data ?? []) as DevisDbRow[];
  USER_DEVIS.length = 0;
  for (const k of Object.keys(USER_DEVIS_EXTRA)) {
    if (!DEVIS_RUNTIME[k]) delete USER_DEVIS_EXTRA[k];
  }
  for (const row of rows) {
    try {
      hydrateDevisFromRow(row);
    } catch (err) {
      console.error("[devis] ligne ignorée", row.id, err);
    }
  }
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
  return fmtDate(d, "fr-FR", { day: "numeric", month: "short" })
    .replace(/\.$/, "");
}

function formatDocDateLong(d: Date): string {
  return fmtDate(d, "fr-FR", {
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
  /** Début prévu, durée estimée et gestion des déchets (loi AGEC) : stockés dans le devis signé (empreinte SHA-256). */
  travaux?: DevisTravauxInfo;
  /** AD-110 · Monnaie du devis, enregistrée dans lignes > meta.m.akno.draftForm (absente = euro). */
  currency?: DocCurrency;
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
  travaux?: DevisTravauxInfo;
  currency?: DocCurrency;
};

function amountTtcFromDraftLines(
  lines: DevisDraftLineInput[],
  remise?: { mode: DevisRemiseMode; value: number },
): number {
  return docTotals(
    lines.map((l) => ({ q: l.quantity, pu: l.unitPriceHt, tv: l.tvaRate })),
    { remise },
  ).ttc;
}

function buildDevisDraftForm(input: AddDevisDraftInput, subject: string): DevisDraftFormData | undefined {
  if (!input.totals) return undefined;
  const emptyMentions: DevisDraftMentions = {
    paymentConditions: "",
    devisMentions: "",
    clientNote: "",
  };
  const mentions = input.mentions ?? emptyMentions;
  const travaux = cleanTravauxInfo(input.travaux);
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
    ...(travaux ? { travaux } : {}),
    ...(input.currency && input.currency !== DEFAULT_DOC_CURRENCY
      ? { currency: input.currency }
      : {}),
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
    travaux: cleanTravauxInfo(form?.travaux),
    currency: normalizeDocCurrency(form?.currency),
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
    input.totals?.totalTtc ?? amountTtcFromDraftLines(input.lines, input.remise);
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
  /* Duplication : mêmes totaux exacts que l'éditeur (remise par taux, TVA au centime). */
  const t = docTotals(
    lines.map((l) => ({ q: l.quantity, pu: l.unitPriceHt, tv: l.tvaRate })),
    { remise: seed.remise },
  );
  const totalTtc = t.ttc;
  const totalHtBrut = t.brut;
  const totalHtNet = t.ht;
  const tvaByRate: Record<string, number> = {};
  for (const r of t.rates) if (r.r > 0) tvaByRate[String(r.r)] = r.tva;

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
      tvaByRate,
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
    /* Durée et déchets repris ; la date de début est propre à chaque chantier. */
    travaux: seed.travaux ? { ...seed.travaux, debut: undefined } : undefined,
    currency: seed.currency,
  });
}

export function getUserDevis(): readonly Devis[] {
  return USER_DEVIS;
}

export function getAllDevis(): Devis[] {
  return USER_DEVIS.map((d) => {
    const patch = DEVIS_RUNTIME[d.id];
    if (!patch) {
      const status = resolvedDevisStatus(d.id, d.status, undefined);
      return status === d.status ? d : { ...d, status };
    }
    return {
      ...d,
      status: resolvedDevisStatus(d.id, d.status, patch.status),
      clientName: patch.clientName ?? d.clientName,
      subject: patch.subject ?? d.subject,
      amountTtc: patch.amountTtc ?? d.amountTtc,
    };
  });
}

/** Raison pour laquelle la base refusera la suppression du devis, ou null si elle est possible. */
export function devisDeletionBlockedReason(id: string): string | null {
  const linked = DEVIS_ISSUED_LINK.get(id);
  const detail = getDevisDetail(id);
  if (linked || detail?.status === "facture") {
    return linked
      ? `Ce devis est lié à la facture ${linked} déjà émise : il ne peut pas être supprimé.`
      : "Ce devis est lié à une facture déjà émise : il ne peut pas être supprimé.";
  }
  if (detail?.status === "signe") {
    return "Un devis signé est conservé comme preuve : il ne peut pas être supprimé.";
  }
  return null;
}

function devisDeleteFailureMessage(dbMessage: string | undefined): string {
  const m = dbMessage ?? "";
  const facture = m.match(/Facture\s+(\S+)\s+émise/);
  if (facture) {
    return `Ce devis est lié à la facture ${facture[1]} déjà émise : il ne peut pas être supprimé.`;
  }
  if (/signé électroniquement/i.test(m)) {
    return "Un devis signé est conservé comme preuve : il ne peut pas être supprimé.";
  }
  return "Suppression impossible : le devis n'a pas été supprimé. Réessaie.";
}

export function deleteDevis(id: string): boolean {
  const userIdx = USER_DEVIS.findIndex((d) => d.id === id);
  if (userIdx >= 0) {
    const removed = USER_DEVIS[userIdx]!;
    const removedExtra = USER_DEVIS_EXTRA[id];
    const removedRuntime = DEVIS_RUNTIME[id];
    USER_DEVIS.splice(userIdx, 1);
    delete USER_DEVIS_EXTRA[id];
    delete DEVIS_RUNTIME[id];
    /* Remet le devis dans la liste si la base refuse la suppression (par ex.
       devis signé conservé comme preuve) : il ne « disparaît » plus pour
       revenir au prochain chargement. */
    const restore = () => {
      if (USER_DEVIS.some((d) => d.id === id)) return;
      USER_DEVIS.splice(Math.min(userIdx, USER_DEVIS.length), 0, removed);
      if (removedExtra) USER_DEVIS_EXTRA[id] = removedExtra;
      if (removedRuntime) DEVIS_RUNTIME[id] = removedRuntime;
      notifyDevisStoreListeners();
    };
    void (async () => {
      /* Attend un enregistrement en cours pour ne pas recréer la ligne après suppression. */
      try {
        await persistPromises.get(id);
      } catch {
        /* ignoré */
      }
      const artisanId = await resolveArtisanId();
      if (!artisanId) {
        restore();
        showToast("Suppression impossible : le devis n'a pas été supprimé. Réessaie.", "error");
        return;
      }
      const { data: deletedRows, error } = await supabase
        .from("devis")
        .delete()
        .eq("id", id)
        .eq("artisan_id", artisanId)
        .select("id");
      if (error) {
        console.warn("[devis] delete", error.message);
        restore();
        /* Avant : le devis revenait dans la liste sans aucune explication. */
        showToast(devisDeleteFailureMessage(error.message), "error");
      } else if (!deletedRows?.length) {
        /* La base n'a rien supprimé (ligne introuvable ou refus silencieux) : on remet le devis et on le dit. */
        restore();
        showToast("Suppression impossible : le devis n'a pas été supprimé. Réessaie.", "error");
      }
    })();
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
  /* AD-91 · On recharge sans repasser par « non chargé » (sinon la feuille clignote ou reste vide) ;
     appel différé hors du callback auth (recommandation supabase-js). */
  supabase.auth.onAuthStateChange((event) => {
    if (event === "INITIAL_SESSION") return;
    setTimeout(() => void loadDevisFromSupabase(true), 0);
  });
}
/* ============================================================================
   AD-134 · Suppression et modification d'un client (onglet Clients + fiche client).
   Les clients affichés viennent de trois sources : contacts créés sur l'appareil
   (localStorage « akno-user-contacts »), fiches client_fiches, et noms de clients
   des devis. Un client supprimé qui a des devis réapparaîtrait donc au refresh :
   la suppression est mémorisée dans une ligne technique de client_fiches
   (cle « __akno_clients_meta__ », nom vide donc jamais affichée), avec la date de
   suppression. Si une fiche client_fiches du même client est (re)créée après cette
   date (nouvel appel, nouvelle réservation, client recréé), le client réapparaît.
   Un renommage garde les anciens noms comme alias : les devis, factures et
   chantiers déjà émis (nom d'origine conservé) restent rattachés au client.
   ========================================================================== */

export const CLIENTS_META_CLE = "__akno_clients_meta__";
const CLIENTS_META_LOCAL_PREFIX = "akno.clients.meta.v1.";

type DeletedClientMark = { at: number; keys: string[] };
/** alias : ancien nom normalisé → nom normalisé actuel du client renommé. */
type ClientsMeta = {
  deleted: Record<string, DeletedClientMark>;
  aliases: Record<string, string>;
};

let clientsMetaMem: { uid: string; meta: ClientsMeta } | null = null;

function clientsMetaUid(): string {
  return peekSessionUserId() ?? "";
}

function emptyClientsMeta(): ClientsMeta {
  return { deleted: {}, aliases: {} };
}

function parseClientsMeta(raw: unknown): ClientsMeta {
  const out = emptyClientsMeta();
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return out;
    }
  }
  if (!obj || typeof obj !== "object") return out;
  const o = obj as { deleted?: unknown; aliases?: unknown };
  if (o.deleted && typeof o.deleted === "object") {
    for (const [k, v] of Object.entries(o.deleted as Record<string, unknown>)) {
      const m = v as { at?: unknown; keys?: unknown } | null;
      if (!m || typeof m !== "object") continue;
      const at = typeof m.at === "number" ? m.at : Date.parse(String(m.at ?? ""));
      if (!Number.isFinite(at)) continue;
      const keys = Array.isArray(m.keys)
        ? m.keys.map((x) => String(x ?? "").trim()).filter(Boolean)
        : [];
      out.deleted[k] = { at, keys };
    }
  }
  if (o.aliases && typeof o.aliases === "object") {
    for (const [k, v] of Object.entries(o.aliases as Record<string, unknown>)) {
      if (typeof v === "string" && v.trim()) out.aliases[k] = v.trim();
    }
  }
  return out;
}

function readClientsMeta(): ClientsMeta {
  const uid = clientsMetaUid();
  if (clientsMetaMem && clientsMetaMem.uid === uid) return clientsMetaMem.meta;
  let meta = emptyClientsMeta();
  try {
    const raw = localStorage.getItem(CLIENTS_META_LOCAL_PREFIX + uid);
    if (raw) meta = parseClientsMeta(raw);
  } catch {
    /* ignore */
  }
  clientsMetaMem = { uid, meta };
  return meta;
}

function writeClientsMetaLocal(meta: ClientsMeta): void {
  const uid = clientsMetaUid();
  clientsMetaMem = { uid, meta };
  try {
    localStorage.setItem(CLIENTS_META_LOCAL_PREFIX + uid, JSON.stringify(meta));
  } catch {
    /* ignore */
  }
}

function cloneClientsMeta(meta: ClientsMeta): ClientsMeta {
  return {
    deleted: Object.fromEntries(
      Object.entries(meta.deleted).map(([k, v]) => [k, { at: v.at, keys: [...v.keys] }]),
    ),
    aliases: { ...meta.aliases },
  };
}

/** Suit la chaîne d'alias (renommages successifs) jusqu'au nom actuel. */
function resolveAliasKey(key: string, meta: ClientsMeta = readClientsMeta()): string {
  let cur = key;
  for (let i = 0; i < 10; i++) {
    const next = meta.aliases[cur];
    if (!next || next === cur) break;
    cur = next;
  }
  return cur;
}

/** Nom actuel d'un client éventuellement renommé (sinon le nom donné). */
function currentNameForKey(key: string, rows: { id: string; name: string }[]): string | undefined {
  const target = resolveAliasKey(key);
  if (target === key) return undefined;
  const row = rows.find((r) => ficheKey(r.name) === target);
  return row?.name;
}

async function saveClientsMetaToDb(meta: ClientsMeta): Promise<boolean> {
  const user = await getAuthUser();
  if (!user) return false;
  const { error } = await supabase.from("client_fiches").upsert(
    {
      artisan_id: user.id,
      cle: CLIENTS_META_CLE,
      nom: "",
      notes: JSON.stringify(meta),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "artisan_id,cle" },
  );
  if (error) console.error("[clients] saveClientsMeta", error.message);
  return !error;
}

type FicheRowLite = {
  cle: string;
  nom: string;
  created_at?: string | null;
  updated_at?: string | null;
};

function ficheStamp(row: FicheRowLite): number {
  return Math.max(Date.parse(row.created_at ?? "") || 0, Date.parse(row.updated_at ?? "") || 0);
}

/** Toutes les clés (id + nom normalisé + alias) qui désignent ce client. */
function clientIdentityKeys(contactId: string, name: string): string[] {
  const meta = readClientsMeta();
  const keys = new Set<string>();
  const id = contactId.trim();
  if (id) keys.add(id);
  const nk = ficheKey(name);
  if (nk) {
    keys.add(nk);
    const current = resolveAliasKey(nk, meta);
    keys.add(current);
    for (const [from, to] of Object.entries(meta.aliases)) {
      if (resolveAliasKey(to, meta) === current || to === nk) keys.add(from);
    }
  }
  for (const k of [...keys]) {
    const a = resolveAliasKey(k, meta);
    if (a) keys.add(a);
  }
  return [...keys].filter(Boolean);
}

function rowMatchesKeys(row: { id: string; name: string }, keys: Set<string>): boolean {
  return keys.has(row.id) || keys.has(ficheKey(row.name));
}

/** Retire de la liste fusionnée les clients supprimés (sauf fiche recréée après la suppression). */
function applyDeletedClients(
  rows: { id: string; name: string }[],
  fiches: FicheRowLite[],
  meta: ClientsMeta,
): { id: string; name: string }[] {
  const marks = Object.values(meta.deleted);
  if (marks.length === 0) return rows;
  return rows.filter((row) => {
    const rowKeys = new Set([row.id, ficheKey(row.name)]);
    for (const mark of marks) {
      if (!mark.keys.some((k) => rowKeys.has(k))) continue;
      const revived = fiches.some((f) => {
        const fk = [f.cle, ficheKey(f.nom)];
        return (
          fk.some((k) => mark.keys.includes(k) || rowKeys.has(k)) &&
          ficheStamp(f) > mark.at + 1000
        );
      });
      if (!revived) return false;
    }
    return true;
  });
}

/** Un client recréé (bouton +) ou dont la fiche est réécrite redevient visible. */
function forgetDeletedClient(contactId: string, name: string): ClientsMeta | null {
  const meta = readClientsMeta();
  const keys = new Set(clientIdentityKeys(contactId, name));
  const next = cloneClientsMeta(meta);
  let changed = false;
  for (const [k, mark] of Object.entries(next.deleted)) {
    if (mark.keys.some((x) => keys.has(x))) {
      delete next.deleted[k];
      changed = true;
    }
  }
  if (!changed) return null;
  writeClientsMetaLocal(next);
  return next;
}

export type ClientMutationResult = { ok: true } | { ok: false; error: string };

/**
 * Supprime un client de la liste Clients : contacts de l'appareil, fiche client_fiches,
 * profil et notes de l'appareil, et mémorise la suppression (compte + appareil) pour que
 * ses devis / factures / appels ne le fassent pas réapparaître. Les devis, factures,
 * chantiers, rendez-vous et appels du client sont conservés.
 */
export async function deleteClient(
  contactId: string,
  nameHint?: string,
): Promise<ClientMutationResult> {
  const id = contactId.trim();
  const snap = getClientSnapshotByContactId(id);
  const row =
    listAllContactRows().find((c) => c.id === id) ??
    readUserContactRows().find((c) => c.id === id);
  const name = (snap?.name || row?.name || nameHint || "").trim();
  if (!id && !name) return { ok: false, error: "Client introuvable." };

  const prevLocalRows = readUserContactRows();
  const prevProfiles = readStoredClientProfiles();
  const prevCache = contactRowsCache;
  const prevMeta = cloneClientsMeta(readClientsMeta());
  const keys = clientIdentityKeys(id, name);
  const keySet = new Set(keys);

  /* 1. Appareil : retrait immédiat. */
  const localIds = prevLocalRows.filter((r) => rowMatchesKeys(r, keySet)).map((r) => r.id);
  try {
    localStorage.setItem(
      AKNO_USER_CONTACTS_KEY,
      JSON.stringify(prevLocalRows.filter((r) => !rowMatchesKeys(r, keySet))),
    );
    const profiles = { ...prevProfiles };
    for (const [pid, p] of Object.entries(profiles)) {
      if (keySet.has(pid) || keySet.has(ficheKey(p?.name ?? ""))) delete profiles[pid];
    }
    writeStoredClientProfiles(profiles);
  } catch {
    /* ignore */
  }
  const nextMeta = cloneClientsMeta(prevMeta);
  nextMeta.deleted[id || ficheKey(name)] = {
    at: Date.now(),
    keys: [...new Set([...keys, ...localIds])],
  };
  writeClientsMetaLocal(nextMeta);
  if (contactRowsCache) {
    contactRowsCache = contactRowsCache.filter((r) => !rowMatchesKeys(r, keySet));
  }

  const rollback = () => {
    try {
      localStorage.setItem(AKNO_USER_CONTACTS_KEY, JSON.stringify(prevLocalRows));
      writeStoredClientProfiles(prevProfiles);
    } catch {
      /* ignore */
    }
    writeClientsMetaLocal(prevMeta);
    contactRowsCache = prevCache;
  };

  /* 2. Compte : suppression réelle de la fiche + mémorisation. */
  const user = await getAuthUser();
  if (!user) {
    rollback();
    return { ok: false, error: "Connecte-toi pour supprimer ce client." };
  }
  try {
    const { data: fiches, error: fErr } = await supabase
      .from("client_fiches")
      .select("cle, nom")
      .eq("artisan_id", user.id);
    if (fErr) throw new Error(fErr.message);
    const toDelete = ((fiches ?? []) as { cle: string; nom: string }[])
      .filter((f) => f.cle !== CLIENTS_META_CLE)
      .filter((f) => keySet.has(f.cle) || keySet.has(ficheKey(f.nom)))
      .map((f) => f.cle);
    if (toDelete.length > 0) {
      const { error: dErr } = await supabase
        .from("client_fiches")
        .delete()
        .eq("artisan_id", user.id)
        .in("cle", toDelete);
      if (dErr) throw new Error(dErr.message);
    }
    /* Relit la mémoire du compte pour ne pas écraser une suppression faite ailleurs. */
    const { data: metaRow } = await supabase
      .from("client_fiches")
      .select("notes")
      .eq("artisan_id", user.id)
      .eq("cle", CLIENTS_META_CLE)
      .maybeSingle();
    const remote = metaRow ? parseClientsMeta((metaRow as { notes?: string | null }).notes) : null;
    const merged = remote ? cloneClientsMeta(remote) : cloneClientsMeta(nextMeta);
    if (remote) {
      for (const [k, v] of Object.entries(nextMeta.deleted)) merged.deleted[k] = v;
      merged.aliases = { ...remote.aliases, ...nextMeta.aliases };
    }
    merged.deleted[id || ficheKey(name)] = {
      at: Date.now(),
      keys: [...new Set([...keys, ...localIds, ...toDelete])],
    };
    if (!(await saveClientsMetaToDb(merged))) throw new Error("meta");
    writeClientsMetaLocal(merged);
    return { ok: true };
  } catch (err) {
    console.error("[clients] deleteClient", err);
    rollback();
    return { ok: false, error: "Suppression impossible. Vérifie ta connexion et réessaie." };
  }
}

export type ClientEditInput = {
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  pro: boolean;
  siren: string;
};

/** Coordonnées actuelles d'un client pour le formulaire « Modifier le client ». */
export function getClientEditInitial(contactId: string): ClientEditInput & { contactId: string } {
  const snap = getClientSnapshotByContactId(contactId);
  const row = listAllContactRows().find((c) => c.id === contactId);
  return {
    contactId,
    name: snap?.name ?? row?.name ?? "",
    phone: snap?.phone ?? "",
    email: snap?.email ?? "",
    address: formatClientSnapshotAddress(snap),
    notes: getClientNotes(contactId),
    pro: snap?.pro === true,
    siren: cleanSiren(snap?.siren),
  };
}

/**
 * Enregistre la modification d'un client : appareil (contacts, profil, notes) puis compte
 * (client_fiches, et les appels du client pour que Réception affiche les mêmes coordonnées).
 * Renvoie le nouvel identifiant si le renommage en a changé, sinon l'identifiant d'origine.
 */
export async function updateClient(
  contactId: string,
  input: ClientEditInput,
): Promise<{ ok: true; contactId: string } | { ok: false; error: string }> {
  const id = contactId.trim();
  const name = input.name.replace(/\s+/g, " ").trim();
  if (!name) return { ok: false, error: "Indique le nom du client." };
  const email = input.email.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Adresse e-mail invalide." };
  }
  const siren = cleanSiren(input.siren);
  if (input.pro && siren.length > 0 && siren.length < 9) {
    return { ok: false, error: "Le SIREN doit comporter 9 chiffres." };
  }
  const before = getClientEditInitial(id);
  const oldName = before.name.trim();
  const oldKey = ficheKey(oldName);
  const newKey = ficheKey(name);
  const phone = input.phone.trim();
  const address = input.address.trim();
  const notes = input.notes.trim();
  const parsed = parseFrenchAddress(address);

  const snapshot: DevisClientSnapshot = {
    contactId: id,
    name,
    phone: phone || undefined,
    email: email || undefined,
    address: parsed.address ?? (address || undefined),
    postalCode: parsed.postalCode,
    city: parsed.city,
    ...(input.pro ? { pro: true } : {}),
    ...(input.pro && siren ? { siren } : {}),
  };
  registerUserClientProfile(snapshot);
  setClientNotes(id, notes);

  const renamed = Boolean(oldKey) && oldKey !== newKey;
  const localRows = readUserContactRows();
  let localChanged = false;
  for (const r of localRows) {
    if (r.id === id || (oldKey && ficheKey(r.name) === oldKey)) {
      r.name = name;
      localChanged = true;
    }
  }
  if (localChanged) {
    try {
      localStorage.setItem(AKNO_USER_CONTACTS_KEY, JSON.stringify(localRows));
    } catch {
      /* ignore */
    }
  }
  if (contactRowsCache) {
    contactRowsCache = contactRowsCache
      .map((r) =>
        r.id === id || (oldKey && ficheKey(r.name) === oldKey) ? { ...r, name } : r,
      )
      .filter(
        (r, i, all) =>
          all.findIndex((x) => x.id === r.id || ficheKey(x.name) === ficheKey(r.name)) === i,
      );
  }

  let metaChanged: ClientsMeta | null = null;
  if (renamed) {
    const meta = cloneClientsMeta(readClientsMeta());
    /* Les anciens alias qui pointaient vers l'ancien nom suivent le nouveau. */
    for (const [from, to] of Object.entries(meta.aliases)) {
      if (to === oldKey) meta.aliases[from] = newKey;
    }
    meta.aliases[oldKey] = newKey;
    delete meta.aliases[newKey];
    writeClientsMetaLocal(meta);
    metaChanged = meta;
  }

  const user = await getAuthUser();
  if (!user) return { ok: true, contactId: id };

  try {
    const { data: fiches, error: fErr } = await supabase
      .from("client_fiches")
      .select("cle, nom, type_client")
      .eq("artisan_id", user.id);
    if (fErr) throw new Error(fErr.message);
    const rows = ((fiches ?? []) as { cle: string; nom: string; type_client: string | null }[]).filter(
      (f) => f.cle !== CLIENTS_META_CLE,
    );
    const mine = rows.filter(
      (f) => f.cle === id || (oldKey && (f.cle === oldKey || ficheKey(f.nom) === oldKey)),
    );
    const typeClient = input.pro
      ? "pro"
      : mine.some((f) => f.type_client === "pro")
        ? "particulier"
        : (mine[0]?.type_client ?? null);
    const payload = {
      nom: name,
      telephone: phone || null,
      email: email ? email.toLowerCase() : null,
      adresse: address || null,
      ville: parsed.city?.trim() || null,
      notes: notes || null,
      type_client: typeClient,
      siren: input.pro && siren ? siren : null,
      updated_at: new Date().toISOString(),
    };
    if (mine.length > 0) {
      const { error } = await supabase
        .from("client_fiches")
        .update(payload)
        .eq("artisan_id", user.id)
        .in("cle", mine.map((f) => f.cle));
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabase.from("client_fiches").upsert(
        { artisan_id: user.id, cle: id.startsWith("contact-") ? newKey : id || newKey, ...payload },
        { onConflict: "artisan_id,cle" },
      );
      if (error) throw new Error(error.message);
    }
    if (metaChanged && !(await saveClientsMetaToDb(metaChanged))) throw new Error("meta");

    /* Réception : les appels de ce client reprennent les mêmes coordonnées. */
    if (oldName) {
      const { data: calls } = await supabase
        .from("calls")
        .select("id, nom_client")
        .eq("artisan_id", user.id)
        .limit(1000);
      const ids = ((calls ?? []) as { id: string; nom_client: string | null }[])
        .filter((c) => ficheKey(c.nom_client ?? "") === oldKey)
        .map((c) => c.id);
      if (ids.length > 0) {
        const { error } = await supabase
          .from("calls")
          .update({
            nom_client: name,
            telephone_client: phone || null,
            email_client: email ? email.toLowerCase() : null,
            adresse: address || null,
          })
          .eq("artisan_id", user.id)
          .in("id", ids);
        if (error) console.error("[clients] updateClient calls", error.message);
      }
    }
    return { ok: true, contactId: id };
  } catch (err) {
    console.error("[clients] updateClient", err);
    return {
      ok: false,
      error: "Modifications enregistrées sur cet appareil, mais pas encore dans ton compte. Réessaie.",
    };
  }
}

/**
 * Fiche Réception : après « Modifier », reporte les coordonnées sur la fiche client
 * (appareil + mémoire des renommages) pour que l'onglet Clients affiche la même chose.
 */
export async function syncClientFromCallEdit(
  previousName: string,
  edit: { name: string; phone: string; email: string; address: string; notes: string },
): Promise<void> {
  const oldName = previousName.trim();
  const name = edit.name.replace(/\s+/g, " ").trim();
  if (!name) return;
  const oldKey = ficheKey(oldName);
  const newKey = ficheKey(name);
  const rows = listAllContactRows();
  const match =
    rows.find((r) => oldKey && ficheKey(r.name) === resolveAliasKey(oldKey)) ??
    rows.find((r) => ficheKey(r.name) === newKey);
  const contactId = match?.id ?? newKey;
  const prev = readStoredClientProfiles()[contactId];
  const parsed = parseFrenchAddress(edit.address.trim());
  registerUserClientProfile({
    ...(prev ?? { contactId, name }),
    contactId,
    name,
    phone: edit.phone.trim() || undefined,
    email: edit.email.trim() || undefined,
    address: parsed.address ?? (edit.address.trim() || undefined),
    postalCode: parsed.postalCode,
    city: parsed.city ?? prev?.city,
  });
  if (edit.notes.trim() || getClientNotes(contactId)) setClientNotes(contactId, edit.notes.trim());
  const localRows = readUserContactRows();
  let changed = false;
  for (const r of localRows) {
    if (r.id === contactId || (oldKey && ficheKey(r.name) === oldKey)) {
      r.name = name;
      changed = true;
    }
  }
  if (changed) {
    try {
      localStorage.setItem(AKNO_USER_CONTACTS_KEY, JSON.stringify(localRows));
    } catch {
      /* ignore */
    }
  }
  contactRowsCache = null;
  if (oldKey && oldKey !== newKey) {
    const meta = cloneClientsMeta(readClientsMeta());
    for (const [from, to] of Object.entries(meta.aliases)) {
      if (to === oldKey) meta.aliases[from] = newKey;
    }
    meta.aliases[oldKey] = newKey;
    delete meta.aliases[newKey];
    writeClientsMetaLocal(meta);
    await saveClientsMetaToDb(meta);
  }
  /* Notes de la fiche client en base. */
  const user = await getAuthUser();
  if (user) {
    await supabase
      .from("client_fiches")
      .update({ notes: edit.notes.trim() || null })
      .eq("artisan_id", user.id)
      .eq("cle", newKey);
  }
}
