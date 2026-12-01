export type SendChannel = "sms" | "email" | "both";

export type MessageTone = "aimable" | "ferme" | "mise_en_demeure";

export type RelanceSettings = {
  automaticEnabled: boolean;
  devis: {
    enabled: boolean;
    delayDays: number[];
    markLostAfterDays: number;
  };
  impayes: {
    enabled: boolean;
    delayDaysAfterDue: number[];
    formalNoticeAtDay: number;
    penaltiesPro40Enabled: boolean;
  };
  envoi: {
    channel: SendChannel;
    businessDaysOnly: boolean;
    hourStart: number;
    hourEnd: number;
  };
};

export const MESSAGE_TONE_LABEL: Record<MessageTone, string> = {
  aimable: "Aimable",
  ferme: "Ferme",
  mise_en_demeure: "Mise en demeure",
};

/** Modèles avec variables {client}, {montant}, {numero}, {lien}. */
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

export function renderMessagePreview(template: string): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => PREVIEW_VARS[key] ?? `{${key}}`);
}

export const DEFAULT_RELANCE_SETTINGS: RelanceSettings = {
  automaticEnabled: true,
  devis: {
    enabled: true,
    delayDays: [3, 7],
    markLostAfterDays: 30,
  },
  impayes: {
    enabled: true,
    delayDaysAfterDue: [1, 7, 15],
    formalNoticeAtDay: 30,
    penaltiesPro40Enabled: false,
  },
  envoi: {
    channel: "both",
    businessDaysOnly: true,
    hourStart: 9,
    hourEnd: 18,
  },
};

export function cloneRelanceSettings(
  base: RelanceSettings = DEFAULT_RELANCE_SETTINGS,
): RelanceSettings {
  return {
    ...base,
    devis: { ...base.devis, delayDays: [...base.devis.delayDays] },
    impayes: {
      ...base.impayes,
      delayDaysAfterDue: [...base.impayes.delayDaysAfterDue],
    },
    envoi: { ...base.envoi },
  };
}