export type ReceptionMode = "a_ma_place" | "si_pas_decroche" | "hors_horaires";

export type ReceptionVoiceId =
  | "ara"
  | "eve"
  | "leo"
  | "rex"
  | "sal"
  | "ursa"
  | "ma_voix"
  | "celeste"
  | "3ixfadarbuwy";

export type ReceptionUrgenceAction = "transfert_portable" | "noter_notifier";

export type ReceptionRetentionDays = 30 | 90 | 365;

export type ReceptionnisteSettings = {
  statut: {
    iaRepondAuxAppels: boolean;
    mode: ReceptionMode;
  };
  voix: {
    voiceId: ReceptionVoiceId;
  };
  script: {
    messageAccueil: string;
    peutPrendreRdv: boolean;
    peutPrendreMessage: boolean;
    peutDonnerPrixIndicatif: boolean;
    questions: string[];
    urgence: ReceptionUrgenceAction;
    neJamaisDire: string;
  };
  transfert: {
    numero: string;
    renvoiAppelActif: boolean;
  };
  notifications: {
    nouvelAppel: boolean;
    nouveauRdv: boolean;
    /** AD-104b · catégories du nouvel écran Compte › Notifications (absentes = activées). */
    devisFactures?: boolean;
    relances?: boolean;
    demandes?: boolean;
  };
  enregistrement: {
    actif: boolean;
    conservationJours: ReceptionRetentionDays;
  };
};

export const RECEPTIONNISTE_STORAGE_KEY = "akno.receptionniste.settings.v1";

export const RECEPTION_MODE_LABEL: Record<ReceptionMode, string> = {
  a_ma_place: "À ma place",
  si_pas_decroche: "Si je ne décroche pas",
  hors_horaires: "Hors horaires seulement",
};

export const RECEPTION_VOICE_LABEL: Record<ReceptionVoiceId, string> = {
  ara: "Ara",
  eve: "Eve",
  leo: "Leo",
  rex: "Rex",
  sal: "Sal",
  ursa: "Ursa",
  ma_voix: "Ma voix",
  celeste: "Féminine",
  "3ixfadarbuwy": "Masculine",
};

export const RECEPTION_VOICES: ReceptionVoiceId[] = [
  "ara",
  "eve",
  "leo",
  "rex",
  "sal",
  "ursa",
  "ma_voix",
];

export const RECEPTION_URGENCE_LABEL: Record<ReceptionUrgenceAction, string> = {
  transfert_portable: "Transférer vers mon portable",
  noter_notifier: "Noter et me notifier",
};

export const RECEPTION_RETENTION_LABEL: Record<ReceptionRetentionDays, string> =
  {
    30: "30 jours",
    90: "90 jours",
    365: "1 an",
  };

export const DEFAULT_RECEPTIONNISTE_SETTINGS: ReceptionnisteSettings = {
  statut: {
    iaRepondAuxAppels: true,
    mode: "si_pas_decroche",
  },
  voix: {
    voiceId: "ara",
  },
  script: {
    messageAccueil:
      "Bonjour, vous êtes bien chez l'entreprise. Je suis l'assistante, comment puis-je vous aider ?",
    peutPrendreRdv: true,
    peutPrendreMessage: true,
    peutDonnerPrixIndicatif: false,
    questions: [
      "Adresse du chantier",
      "Type de problème",
      "Est-ce urgent ?",
    ],
    urgence: "transfert_portable",
    neJamaisDire:
      "Ne jamais donner de prix ferme sans validation, ni d'engagement sur une date d'intervention.",
  },
  transfert: {
    numero: "06 12 34 56 78",
    renvoiAppelActif: false,
  },
  notifications: {
    nouvelAppel: true,
    nouveauRdv: true,
  },
  enregistrement: {
    actif: true,
    conservationJours: 90,
  },
};

function migrate(raw: unknown): ReceptionnisteSettings | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const base = cloneReceptionnisteSettings(DEFAULT_RECEPTIONNISTE_SETTINGS);
  try {
    if (o.statut && typeof o.statut === "object") {
      const s = o.statut as Record<string, unknown>;
      if (typeof s.iaRepondAuxAppels === "boolean") {
        base.statut.iaRepondAuxAppels = s.iaRepondAuxAppels;
      }
      if (s.mode === "a_ma_place" || s.mode === "si_pas_decroche" || s.mode === "hors_horaires") {
        base.statut.mode = s.mode;
      }
    }
    if (o.voix && typeof o.voix === "object") {
      const v = o.voix as Record<string, unknown>;
      if (typeof v.voiceId === "string" && v.voiceId in RECEPTION_VOICE_LABEL) {
        base.voix.voiceId = v.voiceId as ReceptionVoiceId;
      }
    }
    if (o.script && typeof o.script === "object") {
      const sc = o.script as Record<string, unknown>;
      if (typeof sc.messageAccueil === "string") base.script.messageAccueil = sc.messageAccueil;
      if (typeof sc.peutPrendreRdv === "boolean") base.script.peutPrendreRdv = sc.peutPrendreRdv;
      if (typeof sc.peutPrendreMessage === "boolean") {
        base.script.peutPrendreMessage = sc.peutPrendreMessage;
      }
      if (typeof sc.peutDonnerPrixIndicatif === "boolean") {
        base.script.peutDonnerPrixIndicatif = sc.peutDonnerPrixIndicatif;
      }
      if (Array.isArray(sc.questions)) {
        base.script.questions = sc.questions.filter((q) => typeof q === "string");
      }
      if (
        sc.urgence === "transfert_portable" ||
        sc.urgence === "noter_notifier"
      ) {
        base.script.urgence = sc.urgence;
      }
      if (typeof sc.neJamaisDire === "string") base.script.neJamaisDire = sc.neJamaisDire;
    }
    if (o.transfert && typeof o.transfert === "object") {
      const t = o.transfert as Record<string, unknown>;
      if (typeof t.numero === "string") base.transfert.numero = t.numero;
      if (typeof t.renvoiAppelActif === "boolean") {
        base.transfert.renvoiAppelActif = t.renvoiAppelActif;
      }
    }
    if (o.notifications && typeof o.notifications === "object") {
      Object.assign(base.notifications, o.notifications);
    }
    if (o.enregistrement && typeof o.enregistrement === "object") {
      const e = o.enregistrement as Record<string, unknown>;
      if (typeof e.actif === "boolean") base.enregistrement.actif = e.actif;
      if (e.conservationJours === 30 || e.conservationJours === 90 || e.conservationJours === 365) {
        base.enregistrement.conservationJours = e.conservationJours;
      }
    }
    return base;
  } catch {
    return null;
  }
}

export function readReceptionnisteSettings(): ReceptionnisteSettings {
  try {
    const raw = localStorage.getItem(RECEPTIONNISTE_STORAGE_KEY);
    if (!raw) return cloneReceptionnisteSettings(DEFAULT_RECEPTIONNISTE_SETTINGS);
    const parsed: unknown = JSON.parse(raw);
    return (
      migrate(parsed) ??
      cloneReceptionnisteSettings(DEFAULT_RECEPTIONNISTE_SETTINGS)
    );
  } catch {
    return cloneReceptionnisteSettings(DEFAULT_RECEPTIONNISTE_SETTINGS);
  }
}

export function saveReceptionnisteSettings(
  settings: ReceptionnisteSettings,
): void {
  try {
    localStorage.setItem(RECEPTIONNISTE_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    /* quota */
  }
}

export function cloneReceptionnisteSettings(
  base: ReceptionnisteSettings = readReceptionnisteSettings(),
): ReceptionnisteSettings {
  return {
    statut: { ...base.statut },
    voix: { ...base.voix },
    script: {
      ...base.script,
      questions: [...base.script.questions],
    },
    transfert: { ...base.transfert },
    notifications: { ...base.notifications },
    enregistrement: { ...base.enregistrement },
  };
}

export function applyReceptionnisteSettings(
  next: ReceptionnisteSettings,
  persist = true,
): ReceptionnisteSettings {
  const cloned = cloneReceptionnisteSettings(next);
  if (persist) saveReceptionnisteSettings(cloned);
  return cloned;
}

export function textFilledSummary(text: string): string {
  return text.trim() ? "Réglé" : "Vide";
}