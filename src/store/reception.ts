import { supabase } from "../lib/supabase";
import {
  DEFAULT_VOICE,
  isVoiceId,
  normalizeConfig,
  serializeConfig,
  type ReceptionConfig,
} from "../lib/voice/receptionist";
import {
  DEFAULT_RECEPTIONNISTE_SETTINGS,
  cloneReceptionnisteSettings,
  type ReceptionMode,
  type ReceptionnisteSettings,
  type ReceptionRetentionDays,
  type ReceptionUrgenceAction,
  type ReceptionVoiceId,
} from "./receptionniste";

export const RECEPTION_SAVE_ERROR = "Enregistrement impossible, réessaie.";

const ARTISAN_SELECT =
  "reception_config, message_accueil, horaires, telephone_urgence, conservation_enregistrements_jours";

export type ReceptionUiMeta = {
  mode?: ReceptionMode;
  questions?: string[];
  peutPrendreRdv?: boolean;
  peutPrendreMessage?: boolean;
  peutDonnerPrixIndicatif?: boolean;
  urgence?: ReceptionUrgenceAction;
  renvoiAppelActif?: boolean;
  notifications?: ReceptionnisteSettings["notifications"];
  enregistrementActif?: boolean;
};

export type ReceptionLoaded = {
  config: ReceptionConfig;
  ui: ReceptionUiMeta;
  messageAccueil: string;
  horaires: Record<string, unknown> | null;
  telephoneUrgence: string;
  conservationEnregistrementsJours: ReceptionRetentionDays;
};

export type ReceptionSavePatch = Partial<{
  config: ReceptionConfig;
  ui: ReceptionUiMeta;
  messageAccueil: string;
  horaires: Record<string, unknown> | null;
  telephoneUrgence: string;
  conservationEnregistrementsJours: ReceptionRetentionDays;
}>;

function parseUi(raw: unknown): ReceptionUiMeta {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const ui = (raw as Record<string, unknown>).ui;
  if (!ui || typeof ui !== "object" || Array.isArray(ui)) return {};
  return ui as ReceptionUiMeta;
}

function asHoraires(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return raw as Record<string, unknown>;
}

function digitsOnly(raw: string): string {
  return raw.replace(/\D/g, "");
}

function phoneColumn(raw: string): string | null {
  const d = digitsOnly(raw);
  return d ? d : null;
}

function messageColumn(raw: string): string | null {
  const t = raw.trim().slice(0, 300);
  return t ? t : null;
}

function voiceToConfig(id: ReceptionVoiceId): string {
  if (id === "ma_voix") return DEFAULT_VOICE;
  if (isVoiceId(id)) return id.toLowerCase();
  return DEFAULT_VOICE;
}

function configToVoice(voice: string): ReceptionVoiceId {
  const v = voice.toLowerCase();
  const uiIds: ReceptionVoiceId[] = [
    "ara",
    "eve",
    "leo",
    "rex",
    "sal",
    "ursa",
    "ma_voix",
  ];
  if (uiIds.includes(v as ReceptionVoiceId)) return v as ReceptionVoiceId;
  if (isVoiceId(v)) return v as ReceptionVoiceId;
  return DEFAULT_RECEPTIONNISTE_SETTINGS.voix.voiceId;
}

function modeFromConfig(
  config: ReceptionConfig,
  ui: ReceptionUiMeta,
): ReceptionMode {
  if (ui.mode === "a_ma_place" || ui.mode === "si_pas_decroche" || ui.mode === "hors_horaires") {
    return ui.mode;
  }
  if (config.pickup === "direct") return "a_ma_place";
  return "si_pas_decroche";
}

function retentionDays(n: unknown): ReceptionRetentionDays {
  const v = Number(n);
  if (v === 30 || v === 90 || v === 365) return v;
  return DEFAULT_RECEPTIONNISTE_SETTINGS.enregistrement.conservationJours;
}

function rowToLoaded(row: {
  reception_config: unknown;
  message_accueil: string | null;
  horaires: unknown;
  telephone_urgence: string | null;
  conservation_enregistrements_jours: number | null;
}): ReceptionLoaded {
  const config = normalizeConfig(row.reception_config);
  const ui = parseUi(row.reception_config);
  return {
    config,
    ui,
    messageAccueil: (row.message_accueil ?? "").trim(),
    horaires: asHoraires(row.horaires),
    telephoneUrgence: (row.telephone_urgence ?? "").trim(),
    conservationEnregistrementsJours: retentionDays(
      row.conservation_enregistrements_jours,
    ),
  };
}

export function settingsFromReception(loaded: ReceptionLoaded): ReceptionnisteSettings {
  const base = cloneReceptionnisteSettings(DEFAULT_RECEPTIONNISTE_SETTINGS);
  const { config, ui } = loaded;
  base.statut.iaRepondAuxAppels = config.enabled;
  base.statut.mode = modeFromConfig(config, ui);
  base.voix.voiceId = configToVoice(config.voice);
  base.script.messageAccueil =
    loaded.messageAccueil || base.script.messageAccueil;
  base.script.neJamaisDire = config.interdits || base.script.neJamaisDire;
  if (Array.isArray(ui.questions)) {
    base.script.questions = ui.questions.filter((q) => typeof q === "string");
  }
  if (typeof ui.peutPrendreRdv === "boolean") {
    base.script.peutPrendreRdv = ui.peutPrendreRdv;
  }
  if (typeof ui.peutPrendreMessage === "boolean") {
    base.script.peutPrendreMessage = ui.peutPrendreMessage;
  }
  if (typeof ui.peutDonnerPrixIndicatif === "boolean") {
    base.script.peutDonnerPrixIndicatif = ui.peutDonnerPrixIndicatif;
  }
  if (
    ui.urgence === "transfert_portable" ||
    ui.urgence === "noter_notifier"
  ) {
    base.script.urgence = ui.urgence;
  }
  if (ui.notifications && typeof ui.notifications === "object") {
    base.notifications = { ...base.notifications, ...ui.notifications };
  }
  base.transfert.numero =
    loaded.telephoneUrgence || base.transfert.numero;
  if (typeof ui.renvoiAppelActif === "boolean") {
    base.transfert.renvoiAppelActif = ui.renvoiAppelActif;
  } else if (config.forwardApplied && config.forwardApplied !== "off") {
    base.transfert.renvoiAppelActif = true;
  }
  base.enregistrement.conservationJours = loaded.conservationEnregistrementsJours;
  if (typeof ui.enregistrementActif === "boolean") {
    base.enregistrement.actif = ui.enregistrementActif;
  }
  return base;
}

export function settingsToSavePatch(
  settings: ReceptionnisteSettings,
  base: ReceptionLoaded,
): ReceptionSavePatch {
  const config: ReceptionConfig = {
    ...base.config,
    voice: voiceToConfig(settings.voix.voiceId),
    enabled: settings.statut.iaRepondAuxAppels,
    pickup: settings.statut.mode === "a_ma_place" ? "direct" : "fallback",
    interdits: settings.script.neJamaisDire,
    forwardApplied: settings.transfert.renvoiAppelActif
      ? base.config.forwardApplied || ""
      : "off",
  };

  const ui: ReceptionUiMeta = {
    ...base.ui,
    mode: settings.statut.mode,
    questions: [...settings.script.questions],
    peutPrendreRdv: settings.script.peutPrendreRdv,
    peutPrendreMessage: settings.script.peutPrendreMessage,
    peutDonnerPrixIndicatif: settings.script.peutDonnerPrixIndicatif,
    urgence: settings.script.urgence,
    renvoiAppelActif: settings.transfert.renvoiAppelActif,
    notifications: { ...settings.notifications },
    enregistrementActif: settings.enregistrement.actif,
  };

  return {
    config,
    ui,
    messageAccueil: settings.script.messageAccueil,
    telephoneUrgence: settings.transfert.numero,
    horaires: base.horaires,
    conservationEnregistrementsJours: settings.enregistrement.conservationJours,
  };
}

export function mergeReceptionPatch(
  base: ReceptionLoaded,
  patch: ReceptionSavePatch,
): ReceptionLoaded {
  const config = patch.config
    ? normalizeConfig(patch.config)
    : base.config;
  return {
    config,
    ui: { ...base.ui, ...patch.ui },
    messageAccueil:
      patch.messageAccueil !== undefined
        ? patch.messageAccueil
        : base.messageAccueil,
    horaires:
      patch.horaires !== undefined ? patch.horaires : base.horaires,
    telephoneUrgence:
      patch.telephoneUrgence !== undefined
        ? patch.telephoneUrgence
        : base.telephoneUrgence,
    conservationEnregistrementsJours:
      patch.conservationEnregistrementsJours !== undefined
        ? patch.conservationEnregistrementsJours
        : base.conservationEnregistrementsJours,
  };
}

/* AD-58 · dernier chargement réussi gardé en mémoire (lecture synchrone) : les réglages Réceptionniste s'ouvrent
   déjà remplis, sans passer des valeurs par défaut aux vraies valeurs au milieu de la transition. */
let receptionCache: { uid: string; data: ReceptionLoaded } | null = null;
let receptionCacheUid = "";
export function getCachedReception(): ReceptionLoaded | null {
  return receptionCache && receptionCache.uid === receptionCacheUid ? receptionCache.data : null;
}
export function setCachedReception(data: ReceptionLoaded | null): void {
  receptionCache = data && receptionCacheUid ? { uid: receptionCacheUid, data } : null;
}

export async function loadReception(): Promise<ReceptionLoaded | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const userId = session?.user?.id;
  if (!userId) return null;
  receptionCacheUid = userId;

  const { data, error } = await supabase
    .from("artisans")
    .select(ARTISAN_SELECT)
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    console.error("[reception] loadReception", error.message, error.code);
    return null;
  }
  if (!data) return null;

  const loaded = rowToLoaded(data as {
    reception_config: unknown;
    message_accueil: string | null;
    horaires: unknown;
    telephone_urgence: string | null;
    conservation_enregistrements_jours: number | null;
  });
  setCachedReception(loaded);
  return loaded;
}

export async function saveReception(
  patch: ReceptionSavePatch,
  base: ReceptionLoaded,
): Promise<
  { ok: true; data: ReceptionLoaded } | { ok: false; error: string }
> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const userId = session?.user?.id;
  if (!userId) return { ok: false, error: "Non authentifié." };

  const merged = mergeReceptionPatch(base, patch);
  const config = merged.config;
  // AD-52 · reception_config porte aussi agenda, facturation, chantier, entreprise… :
  // on relit le blob actuel et on ne remplace que les clés de la réceptionniste.
  const { data: currentRow } = await supabase
    .from("artisans")
    .select("reception_config")
    .eq("id", userId)
    .maybeSingle();
  const current = (currentRow as { reception_config?: unknown } | null)?.reception_config;
  const reception_config = {
    ...(current && typeof current === "object" && !Array.isArray(current)
      ? (current as Record<string, unknown>)
      : {}),
    ...serializeConfig(config),
    ui: merged.ui,
  };

  /* AD-96 · horaires ne sont réécrits que si l'appelant les fournit vraiment (assistant de configuration).
     Avant, chaque enregistrement des réglages Réceptionniste renvoyait la copie d'horaires chargée
     à l'ouverture et écrasait les horaires modifiés entre-temps dans Réglages › Agenda. */
  const writeHoraires =
    patch.horaires !== undefined && patch.horaires !== base.horaires;
  const update: Record<string, unknown> = {
    reception_config,
    message_accueil: messageColumn(merged.messageAccueil),
    ...(writeHoraires ? { horaires: merged.horaires } : {}),
    telephone_urgence: phoneColumn(merged.telephoneUrgence),
    conservation_enregistrements_jours:
      merged.conservationEnregistrementsJours,
  };

  const { data, error } = await supabase
    .from("artisans")
    .update(update)
    .eq("id", userId)
    .select(ARTISAN_SELECT)
    .maybeSingle();

  if (error || !data) {
    console.error("[reception] saveReception", error?.message, error?.code);
    return { ok: false, error: error?.message || "save_failed" };
  }

  const loaded = rowToLoaded(data as {
    reception_config: unknown;
    message_accueil: string | null;
    horaires: unknown;
    telephone_urgence: string | null;
    conservation_enregistrements_jours: number | null;
  });

  return { ok: true, data: loaded };
}

export async function saveReceptionFromSettings(
  settings: ReceptionnisteSettings,
  base: ReceptionLoaded,
): Promise<
  { ok: true; data: ReceptionLoaded } | { ok: false; error: string }
> {
  return saveReception(settingsToSavePatch(settings, base), base);
}