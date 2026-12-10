export type SendChannel = "sms" | "email" | "both";

export type MessageTone = "aimable" | "ferme" | "mise_en_demeure";

export type DefaultVatRate = 20 | 10 | 5.5;

import { CO, setCO } from "../lib/devisDoc";
import { getAuthUser, supabase } from "../lib/supabase";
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
  iban: string;
  bic: string;
  logoDataUrl: string | null;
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
    iban: "",
    bic: "",
    logoDataUrl: null,
  };
}

const ARTISAN_ENTREPRISE_SELECT =
  "nom_entreprise, entreprise_nom, entreprise_forme, entreprise_capital, entreprise_siret, entreprise_tva, entreprise_rcs_rm, entreprise_adresse, entreprise_telephone, entreprise_email, iban, bic, logo_path";

type ArtisanEntrepriseRow = {
  nom_entreprise: string | null;
  entreprise_nom: string | null;
  entreprise_forme: string | null;
  entreprise_capital: string | null;
  entreprise_siret: string | null;
  entreprise_tva: string | null;
  entreprise_rcs_rm: string | null;
  entreprise_adresse: string | null;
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

function entrepriseFromArtisanRow(row: ArtisanEntrepriseRow): EntrepriseSettings {
  const base = emptyEntrepriseSettings();
  const raison =
    dbText(row.nom_entreprise) || dbText(row.entreprise_nom);
  return {
    ...base,
    raisonSociale: raison,
    formeJuridique: dbText(row.entreprise_forme),
    capital: dbText(row.entreprise_capital),
    siret: digitsOnly(dbText(row.entreprise_siret)),
    tvaIntra: dbText(row.entreprise_tva).replace(/\s/g, "").toUpperCase(),
    rcsRm: dbText(row.entreprise_rcs_rm),
    adresse: dbText(row.entreprise_adresse),
    telephone: dbText(row.entreprise_telephone),
    email: dbText(row.entreprise_email),
    iban: dbText(row.iban).replace(/\s/g, "").toUpperCase(),
    bic: dbText(row.bic).toUpperCase(),
  };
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
  const { data, error } = await supabase
    .from("artisans")
    .select("relances_auto, relance_delais")
    .eq("id", user.id)
    .maybeSingle();
  if (error) {
    console.warn("[relances] chargement artisans:", error.message);
    return null;
  }
  if (!data) return null;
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
  if (!user) return "Session expirée. Reconnectez-vous.";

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
  if (!user) return "Session expirée. Reconnectez-vous.";

  const patch: Record<string, string | null> = {
    nom_entreprise: entreprise.raisonSociale.trim(),
    entreprise_forme: entreprise.formeJuridique.trim() || null,
    entreprise_capital: entreprise.capital.trim() || null,
    entreprise_siret: digitsOnly(entreprise.siret) || null,
    entreprise_tva: entreprise.tvaIntra.replace(/\s/g, "").toUpperCase() || null,
    entreprise_rcs_rm: entreprise.rcsRm.trim() || null,
    entreprise_adresse: entreprise.adresse.trim() || null,
    entreprise_telephone: entreprise.telephone.trim() || null,
    entreprise_email: entreprise.email.trim() || null,
    iban: entreprise.iban.replace(/\s/g, "").toUpperCase() || null,
    bic: entreprise.bic.trim().toUpperCase() || null,
  };

  if (entreprise.logoDataUrl?.startsWith("data:")) {
    const logo = await uploadEntrepriseLogo(user.id, entreprise.logoDataUrl);
    if (logo.error) return "Enregistrement impossible, réessaie.";
    if (logo.path) patch.logo_path = logo.path;
  }

  const { error } = await supabase
    .from("artisans")
    .update(patch)
    .eq("id", user.id);
  if (error) return "Enregistrement impossible, réessaie.";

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

let documentCoSyncInflight: Promise<void> | null = null;

/** Synchronise CO (PDF / aperçu) depuis public.artisans. */
export async function ensureDocumentCoFromArtisans(): Promise<void> {
  if (!documentCoSyncInflight) {
    documentCoSyncInflight = (async () => {
      const entreprise = await loadEntrepriseSettingsFromArtisans();
      if (!entreprise) return;
      /* Ligne artisans complète (couleur du modèle, TVA, assurance, médiateur, pied de page…) :
         sans elle l'aperçu et le PDF retombaient sur l'accent turquoise par défaut. */
      const user = await getAuthUser();
      if (user) {
        const { data: row } = await supabase
          .from("artisans")
          .select("*")
          .eq("id", user.id)
          .maybeSingle();
        if (row) setCO(row as Record<string, unknown>);
      }
      applyEntrepriseSettingsToDocumentCo(entreprise);
      const current = readFacturationSettingsFromStorage();
      applyFacturationSettings({ ...current, entreprise });
    })().finally(() => {
      documentCoSyncInflight = null;
    });
  }
  await documentCoSyncInflight;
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
  assurance: {
    assureur: "Allianz France",
    numeroContrat: "DEC-2024-88421",
    zoneCouverte: "Haute-Savoie · Savoie",
  },
  devis: {
    prefix: "D",
    nextNumber: "D-2026-048",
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
    nextNumber: "F-2026-038",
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
      if (typeof e.iban === "string") base.entreprise.iban = e.iban.replace(/\s/g, "");
      if (typeof e.bic === "string") base.entreprise.bic = e.bic;
      if (e.logoDataUrl === null || typeof e.logoDataUrl === "string") {
        base.entreprise.logoDataUrl = e.logoDataUrl as string | null;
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

export function saveFacturationSettings(settings: FacturationSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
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