export type SendChannel = "sms" | "email" | "both";

export type MessageTone = "aimable" | "ferme" | "mise_en_demeure";

export type DefaultVatRate = 20 | 10 | 5.5;

export type EntrepriseSettings = {
  raisonSociale: string;
  siret: string;
  tvaIntra: string;
  formeJuridique: string;
  rcsRm: string;
  adresse: string;
  telephone: string;
  email: string;
  logoLabel: string;
  ibanBic: string;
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

export const DEFAULT_FACTURATION_SETTINGS: FacturationSettings = {
  entreprise: {
    raisonSociale: "AKNO Électricité SARL",
    siret: "912 345 678 00019",
    tvaIntra: "FR12 912345678",
    formeJuridique: "SARL au capital de 10 000 €",
    rcsRm: "RCS Annecy · RM 74",
    adresse: "12 rue des Artisans, 74000 Annecy",
    telephone: "04 50 12 34 56",
    email: "contact@akno-electricite.fr",
    logoLabel: "Logo chargé",
    ibanBic: "FR76 3000 4000 0100 1234 5678 901 · BNPAFRPP",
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

export function cloneFacturationSettings(
  base: FacturationSettings = DEFAULT_FACTURATION_SETTINGS,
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