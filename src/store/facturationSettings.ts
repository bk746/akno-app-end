export type SendChannel = "sms" | "email" | "both";

export type MessageTone = "aimable" | "ferme" | "mise_en_demeure";

export type DefaultVatRate = 20 | 10 | 5.5;

import { CO, setCO } from "../lib/devisDoc";
import { getAuthUser, supabase } from "../lib/supabase";
import { nextNumbersForSettings, syncNumerotationFromServer } from "../lib/numerotation";
import { hydratePrixCatalogFromTarifs } from "./prix";
import { createSyncedSaver, withArtisanWriteLock } from "../lib/syncedSave";
import { normalizeRelanceDelais } from "../components/setup/facturationSetupSave";

export type EntrepriseSettings = {
  raisonSociale: string;
  formeJuridique: string;
  capital: string;
  siret: string;
  tvaIntra: string;
  rcsRm: string;
  adresse: string;
  telephone: string;
  email: string;
  siteWeb: string;
  /** AD-51 · artisans.entreprise_cp_ville (affiché sur les devis / factures). */
  cpVille: string;
  /** AD-51 · artisans.tva_non_applicable (franchise en base, art. 293 B du CGI). */
  tvaNonApplicable: boolean;
  iban: string;
  bic: string;
  logoDataUrl: string | null;
  /** AD-51 · « Supprimer le logo » : logo_path repasse à null à l'enregistrement. */
  logoRemoved?: boolean;
};

export type AssuranceSettings = {
  assureur: string;
  numeroContrat: string;
  zoneCouverte: string;
};

export type DevisSettings = {
  prefix: string;
  nextNumber: string;
  validityDays: number;
  defaultVat: DefaultVatRate;
  depositPercent: number;
  paymentConditions: string;
  freeQuoteMention: boolean;
  footerText: string;
};

export type FacturesSettings = {
  prefix: string;
  nextNumber: string;
  continuousNumbering: boolean;
  paymentDelayDays: number;
  latePenaltyRatePercent: number;
  flatIndemnity40Pros: boolean;
  discountText: string;
  retentionGuarantee5: boolean;
  subcontractingAutoliquidation: boolean;
  acceptedPaymentMethods: string;
};

export type RelancesSettings = {
  automaticEnabled: boolean;
  devisDelayDays: number[];
  devisMarkLostAfterDays: number;
  impayesDelayDays: number[];
  formalNoticeAtDay: number;
  channel: SendChannel;
  businessDaysOnly: boolean;
  hourStart: number;
  hourEnd: number;
};

export type FacturationSettings = {
  entreprise: EntrepriseSettings;
  assurance: AssuranceSettings;
  devis: DevisSettings;
  factures: FacturesSettings;
  relances: RelancesSettings;
};

export const STORAGE_KEY = "akno.facturationSettings.v2";

export const MESSAGE_TONE_LABEL: Record<MessageTone, string> = {
  aimable: "Aimable",
  ferme: "Ferme",
  mise_en_demeure: "Mise en demeure",
};

export const MESSAGE_TEMPLATES: Record<MessageTone, string> = {
  aimable:
    "Bonjour {client}, nous vous rappelons le document {numero} d'un montant de {montant}. Vous pouvez le consulter ici : {lien}. Merci !",
  ferme:
    "Bonjour {client}, sans régularisation du {montant} concernant {numero}, nous devrons suspendre les travaux. Accès : {lien}.",
  mise_en_demeure:
    "Madame, Monsieur {client}, mise en demeure — facture {numero} : {montant} impayé. Régularisez sous 8 jours : {lien}.",
};

const PREVIEW_VARS: Record<string, string> = {
  client: "Caroline Perrier",
  montant: "2 154 €",
  numero: "F-2026-032",
  lien: "https://akno.app/p/abc123",
};

export function formatDelayPill(days: number): string {
  return `J+${days}`;
}

export function formatHourFr(hour: number): string {
  return `${hour} h`;
}

export function formatHourRange(start: number, end: number): string {
  return `${formatHourFr(start)} – ${formatHourFr(end)}`;
}

export function formatVatRate(rate: DefaultVatRate): string {
  return rate === 5.5 ? "5,5 %" : `${rate} %`;
}

export function renderMessagePreview(template: string): string {
  return template.replace(
    /\{(\w+)\}/g,
    (_, key: string) => PREVIEW_VARS[key] ?? `{${key}}`,
  );
}

export function digitsOnly(s: string): string {
  return s.replace(/\D/g, "");
}

export function validateSiret(siret: string): string | null {
  const d = digitsOnly(siret.trim());
  if (!d) return null;
  if (d.length !== 14) return "Le SIRET doit comporter 14 chiffres.";
  return null;
}

export function validateTvaIntra(tva: string): string | null {
  const n = tva.replace(/\s/g, "").toUpperCase().trim();
  if (!n) return null;
  if (!/^FR[A-Z0-9]{2}\d{9}$/.test(n)) {
    return "Format attendu : FR + clé à 2 caractères + 9 chiffres.";
  }
  return null;
}

function ibanToCheckDigits(iban: string): string {
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let numeric = "";
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    if (code >= 48 && code <= 57) numeric += ch;
    else if (code >= 65 && code <= 90) numeric += String(code - 55);
    else return "";
  }
  let remainder = 0;
  for (let i = 0; i < numeric.length; i += 7) {
    const block = String(remainder) + numeric.slice(i, i + 7);
    remainder = Number(block) % 97;
  }
  return remainder === 1 ? "ok" : "bad";
}

export function validateBic(bic: string): string | null {
  const n = bic.replace(/\s/g, "").toUpperCase().trim();
  if (!n) return null;
  if (!/^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(n)) {
    return "BIC invalide (8 ou 11 caractères).";
  }
  return null;
}

export function validateIban(iban: string): string | null {
  const n = iban.replace(/\s/g, "").toUpperCase().trim();
  if (!n) return null;
  if (n.length < 15 || n.length > 34) return "IBAN invalide.";
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(n)) return "IBAN invalide.";
  if (ibanToCheckDigits(n) !== "ok") return "IBAN invalide (contrôle modulo 97).";
  return null;
}

export function maskIban(iban: string): string {
  const n = iban.replace(/\s/g, "");
  if (n.length < 4) return iban;
  const last4 = n.slice(-4);
  return `···· ···· ···· ${last4}`;
}

export function entrepriseInitials(name: string): string {
  const parts = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? "").join("");
}

export function emptyEntrepriseSettings(): EntrepriseSettings {
  return {
    raisonSociale: "",
    formeJuridique: "",
    capital: "",
    siret: "",
    tvaIntra: "",
    rcsRm: "",
    adresse: "",
    telephone: "",
    email: "",
    siteWeb: "",
    cpVille: "",
    tvaNonApplicable: false,
    iban: "",
    bic: "",
    logoDataUrl: null,
  };
}

const ARTISAN_ENTREPRISE_SELECT =
  "nom_entreprise, entreprise_nom, entreprise_forme, entreprise_capital, entreprise_siret, entreprise_tva, entreprise_rcs_rm, entreprise_adresse, entreprise_cp_ville, tva_non_applicable, entreprise_telephone, entreprise_email, iban, bic, logo_path, reception_config";

type ArtisanEntrepriseRow = {
  nom_entreprise: string | null;
  entreprise_nom: string | null;
  entreprise_forme: string | null;
  entreprise_capital: string | null;
  entreprise_siret: string | null;
  entreprise_tva: string | null;
  entreprise_rcs_rm: string | null;
  entreprise_adresse: string | null;
  entreprise_cp_ville?: string | null;
  tva_non_applicable?: boolean | null;
  reception_config?: unknown;
  entreprise_telephone: string | null;
  entreprise_email: string | null;
  iban: string | null;
  bic: string | null;
  logo_path: string | null;
};

function dbText(value: unknown): string {
  if (value == null) return "";
  return String(value).trim();
}

async function signedLogoUrl(logoPath: string | null): Promise<string | null> {
  const path = dbText(logoPath);
  if (!path) return null;
  try {
    const { data, error } = await supabase.storage
      .from("logos")
      .createSignedUrl(path, 3600);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  } catch {
    return null;
  }
}

export function entrepriseFromArtisanRow(row: ArtisanEntrepriseRow): EntrepriseSettings {
  const base = emptyEntrepriseSettings();
  // AD-51 · même règle partout (PDF, page publique, e-mails) : entreprise_nom d'abord.
  const raison =
    dbText(row.entreprise_nom) || dbText(row.nom_entreprise);
  const site = objAt(row.reception_config, "entreprise").siteWeb;
  return {
    ...base,
    raisonSociale: raison,
    formeJuridique: dbText(row.entreprise_forme),
    capital: dbText(row.entreprise_capital),
    siret: digitsOnly(dbText(row.entreprise_siret)),
    tvaIntra: dbText(row.entreprise_tva).replace(/\s/g, "").toUpperCase(),
    rcsRm: dbText(row.entreprise_rcs_rm),
    adresse: dbText(row.entreprise_adresse),
    cpVille: dbText(row.entreprise_cp_ville),
    tvaNonApplicable: row.tva_non_applicable === true,
    telephone: dbText(row.entreprise_telephone),
    email: dbText(row.entreprise_email),
    siteWeb: typeof site === "string" ? site.trim() : "",
    iban: dbText(row.iban).replace(/\s/g, "").toUpperCase(),
    bic: dbText(row.bic).toUpperCase(),
  };
}

/* ── AD-51 · JSON artisans (reception_config, tarifs) : fusion sans écraser les autres clés ── */

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
/** Sous-objet `key` d'un JSON (ou {}). */
export function objAt(raw: unknown, key: string): Json {
  const v = isObj(raw) ? raw[key] : undefined;
  return isObj(v) ? v : {};
}
/** Fusionne `patch` dans raw[key] en gardant toutes les autres clés (ex. reception_config.facturation.done). */
export function mergeJsonAt(raw: unknown, key: string, patch: Json): Json {
  const base = isObj(raw) ? { ...raw } : {};
  base[key] = { ...objAt(raw, key), ...patch };
  return base;
}

/** Patch artisans pour la fiche Entreprise (raison sociale écrite dans les deux colonnes). */
export function entreprisePatch(entreprise: EntrepriseSettings, prevReceptionConfig: unknown): Json {
  const nom = entreprise.raisonSociale.trim();
  return {
    nom_entreprise: nom,
    entreprise_nom: nom,
    entreprise_forme: entreprise.formeJuridique.trim() || null,
    entreprise_capital: entreprise.capital.trim() || null,
    entreprise_siret: digitsOnly(entreprise.siret) || null,
    entreprise_tva: entreprise.tvaIntra.replace(/\s/g, "").toUpperCase() || null,
    entreprise_rcs_rm: entreprise.rcsRm.trim() || null,
    entreprise_adresse: entreprise.adresse.trim() || null,
    entreprise_cp_ville: entreprise.cpVille.trim() || null,
    tva_non_applicable: entreprise.tvaNonApplicable === true,
    entreprise_telephone: entreprise.telephone.trim() || null,
    entreprise_email: entreprise.email.trim() || null,
    iban: entreprise.iban.replace(/\s/g, "").toUpperCase() || null,
    bic: entreprise.bic.trim().toUpperCase() || null,
    reception_config: mergeJsonAt(prevReceptionConfig, "entreprise", { siteWeb: entreprise.siteWeb.trim() }),
  };
}

/** Textes par défaut des documents (copie locale : akno.facturation.defaultMentions.v1). */
export type FacturationMentions = {
  paymentConditions: string;
  latePenalties: string;
  devisMentions: string;
  clientNote: string;
};
export const MENTIONS_STORAGE_KEY = "akno.facturation.defaultMentions.v1";

export type FacturationSection = "devis" | "factures" | "assurance" | "mentions";

const VAT_RATES: DefaultVatRate[] = [20, 10, 5.5];

/** Patch artisans d'une section des réglages Facturation. `prev` = { tarifs, reception_config } actuels. */
export function facturationPatch(
  section: FacturationSection,
  settings: FacturationSettings,
  mentions: Partial<FacturationMentions> | null,
  prev: { tarifs?: unknown; reception_config?: unknown },
): Json {
  const facturation = objAt(prev.reception_config, "facturation");
  const withFacturation = (key: string, value: Json) =>
    mergeJsonAt(prev.reception_config, "facturation", { [key]: { ...objAt(facturation, key), ...value } });
  if (section === "assurance") {
    return {
      assurance_nom: settings.assurance.assureur.trim() || null,
      assurance_numero: settings.assurance.numeroContrat.trim() || null,
      assurance_zone: settings.assurance.zoneCouverte.trim() || null,
    };
  }
  if (section === "devis") {
    const d = settings.devis;
    return {
      devis_validite_jours: Math.max(1, Math.round(Number(d.validityDays) || 30)),
      acompte_pct: Math.min(100, Math.max(0, Number(d.depositPercent) || 0)),
      devis_pied: d.footerText.trim() || null,
      tarifs: { ...(isObj(prev.tarifs) ? prev.tarifs : {}), devisGratuit: d.freeQuoteMention },
      reception_config: withFacturation("devis", { defaultVat: d.defaultVat }),
    };
  }
  if (section === "factures") {
    const f = settings.factures;
    return {
      delai_paiement_jours: Math.max(0, Math.round(Number(f.paymentDelayDays) || 0)),
      reception_config: withFacturation("factures", {
        latePenaltyRatePercent: f.latePenaltyRatePercent,
        flatIndemnity40Pros: f.flatIndemnity40Pros,
        discountText: f.discountText,
        retentionGuarantee5: f.retentionGuarantee5,
        subcontractingAutoliquidation: f.subcontractingAutoliquidation,
        acceptedPaymentMethods: f.acceptedPaymentMethods,
      }),
    };
  }
  // Seuls les textes réellement modifiés sont écrits (jamais d'écrasement par une valeur par défaut locale).
  const m = mentions ?? {};
  const out: Json = {};
  if (typeof m.paymentConditions === "string") out.devis_conditions = m.paymentConditions.trim() || null;
  if (typeof m.devisMentions === "string") out.devis_mentions = m.devisMentions.trim() || null;
  const rcMentions: Json = {};
  if (typeof m.latePenalties === "string") rcMentions.latePenalties = m.latePenalties;
  if (typeof m.clientNote === "string") rcMentions.clientNote = m.clientNote;
  if (Object.keys(rcMentions).length) out.reception_config = withFacturation("mentions", rcMentions);
  return out;
}

/** Réglages Facturation reconstruits depuis la ligne artisans (la base fait foi, le local n'est qu'un cache). */
export function facturationFromArtisanRow(
  row: Json,
  base: FacturationSettings,
  baseMentions: FacturationMentions,
): { settings: FacturationSettings; mentions: FacturationMentions } {
  const next = cloneFacturationSettings(base);
  const txt = (v: unknown) => (typeof v === "string" ? v : "");
  const facturation = objAt(row.reception_config, "facturation");
  const fd = objAt(facturation, "devis");
  const ff = objAt(facturation, "factures");
  const fm = objAt(facturation, "mentions");
  const tarifs = isObj(row.tarifs) ? row.tarifs : {};
  next.assurance = {
    assureur: txt(row.assurance_nom).trim(),
    numeroContrat: txt(row.assurance_numero).trim(),
    zoneCouverte: txt(row.assurance_zone).trim(),
  };
  const validite = Number(row.devis_validite_jours);
  if (Number.isInteger(validite) && validite > 0) next.devis.validityDays = validite;
  const acompte = Number(row.acompte_pct);
  if (row.acompte_pct != null && Number.isFinite(acompte) && acompte >= 0 && acompte <= 100) next.devis.depositPercent = acompte;
  if ("devis_pied" in row) next.devis.footerText = txt(row.devis_pied);
  if (typeof tarifs.devisGratuit === "boolean") next.devis.freeQuoteMention = tarifs.devisGratuit;
  const vat = Number(fd.defaultVat) as DefaultVatRate;
  if (VAT_RATES.includes(vat)) next.devis.defaultVat = vat;
  if (typeof row.devis_conditions === "string" && row.devis_conditions.trim()) next.devis.paymentConditions = row.devis_conditions.trim();
  const delai = Number(row.delai_paiement_jours);
  if (row.delai_paiement_jours != null && Number.isInteger(delai) && delai >= 0) next.factures.paymentDelayDays = delai;
  if (typeof ff.latePenaltyRatePercent === "number") next.factures.latePenaltyRatePercent = ff.latePenaltyRatePercent;
  if (typeof ff.flatIndemnity40Pros === "boolean") next.factures.flatIndemnity40Pros = ff.flatIndemnity40Pros;
  if (typeof ff.discountText === "string") next.factures.discountText = ff.discountText;
  if (typeof ff.retentionGuarantee5 === "boolean") next.factures.retentionGuarantee5 = ff.retentionGuarantee5;
  if (typeof ff.subcontractingAutoliquidation === "boolean") next.factures.subcontractingAutoliquidation = ff.subcontractingAutoliquidation;
  if (typeof ff.acceptedPaymentMethods === "string") next.factures.acceptedPaymentMethods = ff.acceptedPaymentMethods;
  const mentions: FacturationMentions = {
    paymentConditions: typeof row.devis_conditions === "string" && row.devis_conditions.trim() ? row.devis_conditions.trim() : baseMentions.paymentConditions,
    devisMentions: typeof row.devis_mentions === "string" && row.devis_mentions.trim() ? row.devis_mentions.trim() : baseMentions.devisMentions,
    latePenalties: typeof fm.latePenalties === "string" ? fm.latePenalties : baseMentions.latePenalties,
    clientNote: typeof fm.clientNote === "string" ? fm.clientNote : baseMentions.clientNote,
  };
  return { settings: next, mentions };
}

const DEFAULT_MENTIONS: FacturationMentions = {
  paymentConditions: "Paiement à 30 jours à réception de facture.",
  latePenalties:
    "Pénalités de retard : 3 fois le taux d'intérêt légal. Indemnité forfaitaire pour frais de recouvrement : 40 €.",
  devisMentions: "Devis reçu avant l'exécution des travaux. Bon pour accord, date et signature.",
  clientNote: "",
};

function readStoredMentions(): FacturationMentions {
  try {
    const raw = JSON.parse(localStorage.getItem(MENTIONS_STORAGE_KEY) || "null") as Partial<FacturationMentions> | null;
    const pick = (k: keyof FacturationMentions) => (raw && typeof raw[k] === "string" ? (raw[k] as string) : DEFAULT_MENTIONS[k]);
    return { paymentConditions: pick("paymentConditions"), latePenalties: pick("latePenalties"), devisMentions: pick("devisMentions"), clientNote: pick("clientNote") };
  } catch {
    return { ...DEFAULT_MENTIONS };
  }
}

function writeStoredMentions(m: FacturationMentions) {
  try {
    localStorage.setItem(MENTIONS_STORAGE_KEY, JSON.stringify(m));
  } catch {
    /* quota */
  }
}

/** Événement émis quand les réglages Facturation locaux ont été rechargés depuis la base. */
export const FACTURATION_SETTINGS_EVENT = "akno-facturation-settings";

/** Enregistre une ou plusieurs sections en base (artisans). Renvoie un message d'erreur ou null. */
export async function saveFacturationSections(
  sections: FacturationSection[],
  settings: FacturationSettings,
  mentions: Partial<FacturationMentions> | null = null,
): Promise<string | null> {
  const user = await getAuthUser();
  if (!user) return "Session expirée. Reconnecte-toi.";
  let patch: Json = {};
  const writeErr = await withArtisanWriteLock(async () => {
    const { data: prevRow, error: readErr } = await supabase
      .from("artisans")
      .select("tarifs, reception_config")
      .eq("id", user.id)
      .maybeSingle();
    if (readErr) return "Enregistrement impossible, réessaie.";
    const prev = (prevRow ?? {}) as { tarifs?: unknown; reception_config?: unknown };
    for (const section of sections) {
      const part = facturationPatch(section, settings, mentions, {
        tarifs: (patch.tarifs as unknown) ?? prev.tarifs,
        reception_config: (patch.reception_config as unknown) ?? prev.reception_config,
      });
      patch = { ...patch, ...part };
    }
    const { error } = await supabase.from("artisans").update(patch).eq("id", user.id);
    if (error) return "Enregistrement impossible, réessaie.";
    return null;
  });
  if (writeErr) return writeErr;
  if (mentions) writeStoredMentions({ ...readStoredMentions(), ...mentions });
  // L'aperçu et les PDF lisent la ligne artisans : on la recharge tout de suite.
  setCO(patch);
  if (typeof window !== "undefined") window.dispatchEvent(new Event("akno-refresh"));
  return null;
}

/* AD-97 · écritures en base fiables (voir lib/syncedSave) : la valeur locale est déjà enregistrée par
   l'écran ; la base suit, même si l'app passe en arrière-plan, et réessaie en cas d'échec réseau. */
type FacturationPendingSave = {
  sections: FacturationSection[];
  mentions: Partial<FacturationMentions> | null;
};
const facturationSaver = createSyncedSaver<FacturationPendingSave>({
  id: "facturation-sections",
  /* Valeurs relues au moment d'écrire : toujours la dernière saisie. */
  save: ({ sections, mentions }) =>
    saveFacturationSections(sections, readFacturationSettingsFromStorage(), mentions),
  merge: (a, b) => ({
    sections: Array.from(new Set([...a.sections, ...b.sections])),
    mentions: a.mentions || b.mentions ? { ...(a.mentions ?? {}), ...(b.mentions ?? {}) } : null,
  }),
  errorText: "Réglages de facturation pas encore enregistrés. Nouvel essai automatique.",
  delayMs: 300,
});

/**
 * Enregistrement en base après la sauvegarde locale de l'écran (l'écran se ferme tout de suite,
 * un message s'affiche si la base refuse et l'écriture est retentée).
 */
export function persistFacturationSections(
  sections: FacturationSection[],
  _settings: FacturationSettings = readFacturationSettingsFromStorage(),
  mentions: Partial<FacturationMentions> | null = null,
): Promise<string | null> {
  void _settings;
  facturationSaver.schedule({ sections, mentions });
  return Promise.resolve(null);
}

const relancesSaver = createSyncedSaver<RelancesSettings>({
  id: "facturation-relances",
  save: (relances) => saveRelancesSettingsToArtisans(relances),
  errorText: "Réglages des relances pas encore enregistrés. Nouvel essai automatique.",
  delayMs: 300,
});

/** Applique les relances en local tout de suite et programme l'écriture en base. */
export function persistRelancesSettings(relances: RelancesSettings): FacturationSettings {
  const next = applyFacturationSettings({
    ...readFacturationSettingsFromStorage(),
    relances,
  });
  relancesSaver.schedule(relances);
  return next;
}

const entrepriseSaver = createSyncedSaver<EntrepriseSettings>({
  id: "facturation-entreprise",
  save: (entreprise) => saveEntrepriseSettingsToArtisans(entreprise),
  errorText: "Infos de l'entreprise pas encore enregistrées. Nouvel essai automatique.",
  delayMs: 0,
});

/** Enregistrement en arrière-plan (sortie de l'écran Entreprise avec une saisie valide). */
export function persistEntrepriseSettings(entreprise: EntrepriseSettings): FacturationSettings {
  const next = applyFacturationSettings({
    ...readFacturationSettingsFromStorage(),
    entreprise: { ...entreprise },
  });
  applyEntrepriseSettingsToDocumentCo(entreprise);
  entrepriseSaver.schedule({ ...entreprise });
  return next;
}

/** Une écriture de réglages Facturation attend : une relecture de la base ne doit rien écraser. */
export function facturationSavesBusy(kind?: "sections" | "relances" | "entreprise"): boolean {
  if (kind === "sections") return facturationSaver.busy();
  if (kind === "relances") return relancesSaver.busy();
  if (kind === "entreprise") return entrepriseSaver.busy();
  return facturationSaver.busy() || relancesSaver.busy() || entrepriseSaver.busy();
}

/** Reprend au lancement les écritures restées en attente (app fermée ou hors ligne). Renvoie true s'il y en avait. */
function resumeFacturationBackups(uid: string): void {
  if (!facturationSaver.busy()) {
    const b = facturationSaver.readBackup(uid);
    if (b) facturationSaver.schedule(b, { immediate: true });
  }
  if (!relancesSaver.busy()) {
    const b = relancesSaver.readBackup(uid);
    if (b) relancesSaver.schedule(b, { immediate: true });
  }
  if (!entrepriseSaver.busy()) {
    const b = entrepriseSaver.readBackup(uid);
    if (b) entrepriseSaver.schedule(b, { immediate: true });
  }
}

export async function loadEntrepriseSettingsFromArtisans(): Promise<
  EntrepriseSettings | null
> {
  const user = await getAuthUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from("artisans")
    .select(ARTISAN_ENTREPRISE_SELECT)
    .eq("id", user.id)
    .maybeSingle();
  if (error) {
    console.warn("[entreprise] chargement artisans:", error.message);
    return null;
  }
  if (!data) return emptyEntrepriseSettings();
  const entreprise = entrepriseFromArtisanRow(data as ArtisanEntrepriseRow);
  const logoUrl = await signedLogoUrl((data as ArtisanEntrepriseRow).logo_path);
  entreprise.logoDataUrl = logoUrl;
  return entreprise;
}

function dataUrlToUpload(
  dataUrl: string,
): { bytes: Uint8Array; contentType: string; ext: string } | null {
  const match = /^data:(image\/[a-z+]+);base64,(.+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const contentType = match[1]!.toLowerCase();
  const ext =
    contentType.includes("png")
      ? "png"
      : contentType.includes("webp")
        ? "webp"
        : "jpg";
  try {
    const raw = atob(match[2]!);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
    return { bytes, contentType, ext };
  } catch {
    return null;
  }
}

async function uploadEntrepriseLogo(
  userId: string,
  logoDataUrl: string,
): Promise<{ path: string | null; error: string | null }> {
  const parsed = dataUrlToUpload(logoDataUrl);
  if (!parsed) {
    return { path: null, error: "Format de logo invalide." };
  }
  const path = `${userId}/logo.${parsed.ext}`;
  const { error } = await supabase.storage
    .from("logos")
    .upload(path, parsed.bytes, {
      contentType: parsed.contentType,
      upsert: true,
    });
  if (error) return { path: null, error: error.message };
  return { path, error: null };
}

type ArtisanRelancesRow = {
  relances_auto: boolean | null;
  relance_delais: unknown;
};

export async function loadRelancesSettingsFromArtisans(): Promise<
  RelancesSettings | null
> {
  const user = await getAuthUser();
  if (!user) return null;
  /* AD-97 · une modification attend d'être écrite : la base n'est pas à jour. */
  if (relancesSaver.busy()) return null;
  const { data, error } = await supabase
    .from("artisans")
    .select("relances_auto, relance_delais")
    .eq("id", user.id)
    .maybeSingle();
  if (error) {
    console.warn("[relances] chargement artisans:", error.message);
    return null;
  }
  if (!data || relancesSaver.busy()) return null;
  const row = data as ArtisanRelancesRow;
  const base = cloneFacturationSettings().relances;
  const delais = row.relance_delais;
  let devisDelayDays = [...base.devisDelayDays];
  let impayesDelayDays = [...base.impayesDelayDays];
  if (delais && typeof delais === "object" && !Array.isArray(delais)) {
    const d = (delais as { devis?: unknown }).devis;
    const i = (delais as { impayes?: unknown }).impayes;
    if (Array.isArray(d)) {
      devisDelayDays = d.map(Number).filter((n) => Number.isFinite(n) && n >= 1);
    }
    if (Array.isArray(i)) {
      impayesDelayDays = i.map(Number).filter((n) => Number.isFinite(n) && n >= 1);
    }
  } else if (Array.isArray(delais)) {
    devisDelayDays = delais.map(Number).filter((n) => Number.isFinite(n) && n >= 1);
  }
  return {
    ...base,
    automaticEnabled: row.relances_auto === true,
    devisDelayDays,
    impayesDelayDays,
  };
}

export async function saveRelancesSettingsToArtisans(
  relances: RelancesSettings,
): Promise<string | null> {
  const user = await getAuthUser();
  if (!user) return "Session expirée. Reconnecte-toi.";

  const { error } = await supabase
    .from("artisans")
    .update({
      relances_auto: relances.automaticEnabled,
      // Colonne integer[] : délais des devis uniquement (impayés : constante côté code).
      relance_delais: normalizeRelanceDelais(relances.devisDelayDays),
    })
    .eq("id", user.id);
  if (error) return "Enregistrement impossible, réessaie.";
  return null;
}

export async function saveEntrepriseSettingsToArtisans(
  entreprise: EntrepriseSettings,
): Promise<string | null> {
  const user = await getAuthUser();
  if (!user) return "Session expirée. Reconnecte-toi.";

  let patch: Json = {};
  let prev: { reception_config?: unknown; logo_path?: string | null } = {};
  const writeErr = await withArtisanWriteLock(async () => {
    const { data: prevRow, error: readErr } = await supabase
      .from("artisans")
      .select("reception_config, logo_path")
      .eq("id", user.id)
      .maybeSingle();
    if (readErr) return "Enregistrement impossible, réessaie.";
    prev = (prevRow ?? {}) as { reception_config?: unknown; logo_path?: string | null };
    patch = entreprisePatch(entreprise, prev.reception_config);

    if (entreprise.logoDataUrl?.startsWith("data:")) {
      const logo = await uploadEntrepriseLogo(user.id, entreprise.logoDataUrl);
      if (logo.error) return "Le logo n'a pas pu être envoyé. Réessaie avec une image plus légère.";
      if (logo.path) patch.logo_path = logo.path;
    } else if (entreprise.logoRemoved) {
      patch.logo_path = null;
    }

    const { error } = await supabase
      .from("artisans")
      .update(patch)
      .eq("id", user.id);
    if (error) return "Enregistrement impossible, réessaie.";
    return null;
  });
  if (writeErr) return writeErr;

  // Logo supprimé : on retire aussi le fichier (jamais bloquant).
  if (entreprise.logoRemoved && prev.logo_path) {
    try {
      await supabase.storage.from("logos").remove([prev.logo_path]);
    } catch {
      /* fichier orphelin sans conséquence */
    }
  }
  setCO(patch);

  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("akno-refresh"));
  }
  return null;
}

export function applyEntrepriseSettingsToDocumentCo(
  entreprise: EntrepriseSettings,
): void {
  const name = entreprise.raisonSociale.trim();
  /* Uniquement les champs « entreprise » : adresse CP/ville, assurance, validité, couleur… viennent de la
     ligne artisans (setCO partiel) et ne doivent plus être écrasés par les valeurs locales. */
  setCO({
    nom_entreprise: name,
    entreprise_nom: name,
    entreprise_forme: entreprise.formeJuridique,
    entreprise_capital: entreprise.capital,
    entreprise_adresse: entreprise.adresse,
    entreprise_cp_ville: entreprise.cpVille,
    tva_non_applicable: entreprise.tvaNonApplicable,
    entreprise_telephone: entreprise.telephone,
    entreprise_email: entreprise.email,
    entreprise_siret: entreprise.siret,
    entreprise_tva: entreprise.tvaIntra,
    entreprise_rcs_rm: entreprise.rcsRm,
    iban: entreprise.iban,
    bic: entreprise.bic,
  });
  if (entreprise.logoDataUrl) {
    CO.logo = entreprise.logoDataUrl;
    CO.logoPath = "artisan-logo";
  } else if (entreprise.logoRemoved) {
    setCO({ logo_path: null });
  }
}

export type DevisCreationDefaults = {
  acomptePct: number;
  validiteJours: number;
  delaiPaiementJours: number;
  tvaNonApplicable: boolean;
};

/** Valeurs par défaut d'un NOUVEAU devis, lues dans Facturation → Réglages (table artisans). */
export async function loadDevisCreationDefaults(): Promise<DevisCreationDefaults | null> {
  const user = await getAuthUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from("artisans")
    .select("acompte_pct, devis_validite_jours, delai_paiement_jours, tva_non_applicable")
    .eq("id", user.id)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as Record<string, unknown>;
  const acompte = Number(row.acompte_pct);
  const validite = Number(row.devis_validite_jours);
  const delai = Number(row.delai_paiement_jours);
  return {
    acomptePct: Number.isFinite(acompte) && acompte >= 0 && acompte <= 100 ? acompte : 0,
    validiteJours: Number.isInteger(validite) && validite > 0 ? validite : 30,
    delaiPaiementJours: Number.isInteger(delai) && delai >= 0 ? delai : 30,
    tvaNonApplicable: row.tva_non_applicable === true,
  };
}

let documentCoSyncInflight: Promise<FacturationSettings | null> | null = null;

/** Synchronise CO (PDF / aperçu) depuis public.artisans. */
export async function ensureDocumentCoFromArtisans(): Promise<FacturationSettings | null> {
  if (!documentCoSyncInflight) {
    documentCoSyncInflight = (async () => {
      const loadedEntreprise = await loadEntrepriseSettingsFromArtisans();
      if (!loadedEntreprise) return null;
      /* Ligne artisans complète (couleur du modèle, TVA, assurance, médiateur, pied de page…) :
         sans elle l'aperçu et le PDF retombaient sur l'accent turquoise par défaut. */
      const user = await getAuthUser();
      let current = readFacturationSettingsFromStorage();
      /* AD-97 · écritures en attente (ou restées en suspens au dernier lancement) : la copie locale
         est plus récente que la base, on ne l'écrase pas. */
      if (user) resumeFacturationBackups(user.id);
      const sectionsPending = facturationSaver.busy();
      const entreprise = entrepriseSaver.busy()
        ? { ...current.entreprise, logoDataUrl: current.entreprise.logoDataUrl ?? loadedEntreprise.logoDataUrl }
        : loadedEntreprise;
      if (user) {
        const { data: row } = await supabase
          .from("artisans")
          .select("*")
          .eq("id", user.id)
          .maybeSingle();
        if (row) {
          setCO(row as Record<string, unknown>);
          if (!sectionsPending && !facturationSaver.busy()) {
            // AD-51 · la base fait foi : devis, factures, assurance, mentions, catalogue et numérotation.
            const hydrated = facturationFromArtisanRow(row as Json, current, readStoredMentions());
            current = { ...hydrated.settings, relances: current.relances };
            writeStoredMentions(hydrated.mentions);
          }
          hydratePrixCatalogFromTarifs((row as Json).tarifs, user.id);
          await syncNumerotationFromServer(user.id);
        }
      }
      applyEntrepriseSettingsToDocumentCo(entreprise);
      const numbers = await nextNumbersForSettings(user?.id ?? null);
      /* Une saisie a pu arriver pendant le chargement : on repart de la dernière copie locale pour ces parties. */
      const latest = readFacturationSettingsFromStorage();
      if (facturationSaver.busy()) {
        current = { ...current, devis: latest.devis, factures: latest.factures, assurance: latest.assurance };
      }
      current = { ...current, relances: latest.relances };
      const applied = applyFacturationSettings({
        ...current,
        entreprise,
        devis: { ...current.devis, prefix: "D", nextNumber: numbers.devis },
        factures: { ...current.factures, prefix: "F", nextNumber: numbers.facture, continuousNumbering: true },
      });
      if (typeof window !== "undefined") window.dispatchEvent(new Event(FACTURATION_SETTINGS_EVENT));
      return applied;
    })().finally(() => {
      documentCoSyncInflight = null;
    });
  }
  return documentCoSyncInflight;
}

let entrepriseDocumentCoBootstrapped = false;

/** Une fois par session : chargement entreprise connectée pour l'aperçu document. */
export function bootstrapEntrepriseDocumentCoOnAuth(): void {
  if (entrepriseDocumentCoBootstrapped || typeof window === "undefined") return;
  entrepriseDocumentCoBootstrapped = true;
  void getAuthUser().then((user) => {
    if (user) void ensureDocumentCoFromArtisans();
  });
  supabase.auth.onAuthStateChange((_event, session) => {
    if (session?.user) void ensureDocumentCoFromArtisans();
  });
}

export function assuranceShortName(name: string): string {
  return name.split(/\s+/)[0] ?? name;
}

export const DEFAULT_FACTURATION_SETTINGS: FacturationSettings = {
  entreprise: emptyEntrepriseSettings(),
  // AD-51 · plus aucune valeur de démonstration : tout vient de la ligne artisans.
  assurance: {
    assureur: "",
    numeroContrat: "",
    zoneCouverte: "",
  },
  devis: {
    prefix: "D",
    nextNumber: "",
    validityDays: 30,
    defaultVat: 10,
    depositPercent: 30,
    paymentConditions: "Acompte à la commande, solde à la livraison",
    freeQuoteMention: true,
    footerText:
      "Devis établi conformément aux normes en vigueur. Validité indiquée sur le document.",
  },
  factures: {
    prefix: "F",
    nextNumber: "",
    continuousNumbering: true,
    paymentDelayDays: 30,
    latePenaltyRatePercent: 10,
    flatIndemnity40Pros: true,
    discountText: "Pas d'escompte pour paiement anticipé",
    retentionGuarantee5: false,
    subcontractingAutoliquidation: false,
    acceptedPaymentMethods: "Virement, chèque, carte bancaire",
  },
  relances: {
    automaticEnabled: true,
    devisDelayDays: [3, 7],
    devisMarkLostAfterDays: 30,
    impayesDelayDays: [1, 7, 15],
    formalNoticeAtDay: 30,
    channel: "both",
    businessDaysOnly: true,
    hourStart: 9,
    hourEnd: 18,
  },
};

function migrateStored(raw: unknown): FacturationSettings | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const base = cloneFacturationSettings(DEFAULT_FACTURATION_SETTINGS);
  try {
    if (o.entreprise && typeof o.entreprise === "object") {
      const e = o.entreprise as Record<string, unknown>;
      if (typeof e.raisonSociale === "string") base.entreprise.raisonSociale = e.raisonSociale;
      if (typeof e.formeJuridique === "string") base.entreprise.formeJuridique = e.formeJuridique;
      if (typeof e.capital === "string") base.entreprise.capital = e.capital;
      if (typeof e.siret === "string") base.entreprise.siret = digitsOnly(e.siret) || e.siret;
      if (typeof e.tvaIntra === "string") base.entreprise.tvaIntra = e.tvaIntra.replace(/\s/g, "");
      if (typeof e.rcsRm === "string") base.entreprise.rcsRm = e.rcsRm;
      if (typeof e.adresse === "string") base.entreprise.adresse = e.adresse;
      if (typeof e.telephone === "string") base.entreprise.telephone = e.telephone;
      if (typeof e.email === "string") base.entreprise.email = e.email;
      if (typeof e.siteWeb === "string") base.entreprise.siteWeb = e.siteWeb;
      if (typeof e.cpVille === "string") base.entreprise.cpVille = e.cpVille;
      if (typeof e.tvaNonApplicable === "boolean") base.entreprise.tvaNonApplicable = e.tvaNonApplicable;
      if (typeof e.iban === "string") base.entreprise.iban = e.iban.replace(/\s/g, "");
      if (typeof e.bic === "string") base.entreprise.bic = e.bic;
      // Seule une image locale (data:) est relue : une URL signée expire au bout d'une heure.
      if (typeof e.logoDataUrl === "string" && e.logoDataUrl.startsWith("data:")) {
        base.entreprise.logoDataUrl = e.logoDataUrl;
      }
      if (typeof e.ibanBic === "string" && !e.iban) {
        const parts = (e.ibanBic as string).split("·");
        if (parts[0]) base.entreprise.iban = parts[0].replace(/\s/g, "");
        if (parts[1]) base.entreprise.bic = parts[1].trim();
      }
    }
    if (o.assurance && typeof o.assurance === "object") {
      Object.assign(base.assurance, o.assurance);
    }
    if (o.devis && typeof o.devis === "object") {
      Object.assign(base.devis, o.devis);
    }
    if (o.factures && typeof o.factures === "object") {
      Object.assign(base.factures, o.factures);
    }
    if (o.relances && typeof o.relances === "object") {
      const r = o.relances as RelancesSettings;
      base.relances = {
        ...base.relances,
        ...r,
        devisDelayDays: [...(r.devisDelayDays ?? base.relances.devisDelayDays)],
        impayesDelayDays: [
          ...(r.impayesDelayDays ?? base.relances.impayesDelayDays),
        ],
      };
    }
    return base;
  } catch {
    return null;
  }
}

export function readFacturationSettingsFromStorage(): FacturationSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return cloneFacturationSettings(DEFAULT_FACTURATION_SETTINGS);
    const parsed: unknown = JSON.parse(raw);
    return migrateStored(parsed) ?? cloneFacturationSettings(DEFAULT_FACTURATION_SETTINGS);
  } catch {
    return cloneFacturationSettings(DEFAULT_FACTURATION_SETTINGS);
  }
}

/** Copie locale sans URL signée de logo (elle expire) ni brouillon « logo supprimé ». */
export function settingsForStorage(settings: FacturationSettings): FacturationSettings {
  const logo = settings.entreprise.logoDataUrl;
  return {
    ...settings,
    entreprise: {
      ...settings.entreprise,
      logoDataUrl: logo && logo.startsWith("data:") ? logo : null,
      logoRemoved: undefined,
    },
  };
}

export function saveFacturationSettings(settings: FacturationSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settingsForStorage(settings)));
  } catch {
    /* quota / mode privé */
  }
}

export function cloneFacturationSettings(
  base: FacturationSettings = readFacturationSettingsFromStorage(),
): FacturationSettings {
  return {
    entreprise: { ...base.entreprise },
    assurance: { ...base.assurance },
    devis: { ...base.devis },
    factures: { ...base.factures },
    relances: {
      ...base.relances,
      devisDelayDays: [...base.relances.devisDelayDays],
      impayesDelayDays: [...base.relances.impayesDelayDays],
    },
  };
}

export function applyFacturationSettings(
  next: FacturationSettings,
  persist = true,
): FacturationSettings {
  const cloned = cloneFacturationSettings(next);
  if (persist) saveFacturationSettings(cloned);
  return cloned;
}