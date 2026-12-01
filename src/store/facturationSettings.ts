export type SendChannel = "sms" | "email" | "both";

export type MessageTone = "aimable" | "ferme" | "mise_en_demeure";

export type DefaultVatRate = 20 | 10 | 5.5;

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
  const d = digitsOnly(siret);
  if (d.length !== 14) return "Le SIRET doit comporter 14 chiffres.";
  return null;
}

export function validateTvaIntra(tva: string): string | null {
  const n = tva.replace(/\s/g, "").toUpperCase();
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

export function validateIban(iban: string): string | null {
  const n = iban.replace(/\s/g, "").toUpperCase();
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
  return parts.map((p) => p[0]?.toUpperCase() ?? "").join("") || "AK";
}

export function assuranceShortName(name: string): string {
  return name.split(/\s+/)[0] ?? name;
}

export const DEFAULT_FACTURATION_SETTINGS: FacturationSettings = {
  entreprise: {
    raisonSociale: "AKNO Électricité SARL",
    formeJuridique: "SARL",
    capital: "10 000 €",
    siret: "91234567800019",
    tvaIntra: "FR12912345678",
    rcsRm: "RCS Annecy · RM 74",
    adresse: "12 rue des Artisans, 74000 Annecy",
    telephone: "0450123456",
    email: "contact@akno-electricite.fr",
    siteWeb: "https://akno-electricite.fr",
    iban: "FR7630004000010012345678901",
    bic: "BNPAFRPP",
    logoDataUrl: null,
  },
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