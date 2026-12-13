import { useEffect, useState } from "react";
import { readReceptionConfigBlob } from "../components/setup/agendaSetupSave";
import { supabase } from "../lib/supabase";
import { createSyncedSaver, withArtisanWriteLock } from "../lib/syncedSave";

export type ChantierStatusItem = {
  id: string;
  name: string;
  color: string;
};

export type ChantierMemberRole =
  | "chef"
  | "ouvrier"
  | "apprenti"
  | "sous_traitant";

export const MEMBER_ROLE_LABEL: Record<ChantierMemberRole, string> = {
  chef: "Chef d'équipe",
  ouvrier: "Ouvrier",
  apprenti: "Apprenti",
  sous_traitant: "Sous-traitant",
};

export type MemberChantierPrefs = {
  role: ChantierMemberRole;
  hourlyRate: string;
};

export type PhotoQuality = "standard" | "haute";

export const PHOTO_QUALITY_LABEL: Record<PhotoQuality, string> = {
  standard: "Standard",
  haute: "Haute",
};

export type GarantieNotify = "1m" | "2m";

export const GARANTIE_NOTIFY_LABEL: Record<GarantieNotify, string> = {
  "1m": "1 mois avant",
  "2m": "2 mois avant",
};

export type ChecklistItem = {
  id: string;
  label: string;
};

export type ChantierReglages = {
  suivi: {
    statuts: ChantierStatusItem[];
    pointageHeures: boolean;
  };
  equipe: {
    membres: Record<string, MemberChantierPrefs>;
  };
  photos: {
    avantApresObligatoires: boolean;
    qualite: PhotoQuality;
  };
  finChantier: {
    rapportClient: boolean;
    rapportContenu: {
      photos: boolean;
      heures: boolean;
      notes: boolean;
    };
    checklist: ChecklistItem[];
  };
  garanties: {
    rappelParfaitAchevement: boolean;
    rappelGarantieDecennale: boolean;
    mePrevenir: GarantieNotify;
  };
};

export const CHANTIER_REGLAGES_STORAGE_KEY = "akno.chantier.reglages.v1";

export const CHANTIER_REGLAGES_CHANGED_EVENT = "akno-chantier-reglages-changed";

const LEGACY_STORAGE_KEY = CHANTIER_REGLAGES_STORAGE_KEY;

export const STATUS_COLOR_PRESETS = [
  "#007AFF",
  "#FF9500",
  "#34C759",
  "#FF3B30",
  "#AF52DE",
  "#5856D6",
  "#8E8E93",
  "#FF2D55",
] as const;

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function newStatutId(): string {
  return newId("statut");
}

export function newChecklistItemId(): string {
  return newId("check");
}

export const DEFAULT_CHANTIER_REGLAGES: ChantierReglages = {
  suivi: {
    statuts: [
      { id: "statut-avenir", name: "À venir", color: "#007AFF" },
      { id: "statut-encours", name: "En cours", color: "#FF9500" },
      { id: "statut-pause", name: "En pause", color: "#8E8E93" },
      { id: "statut-termine", name: "Terminé", color: "#34C759" },
    ],
    pointageHeures: true,
  },
  equipe: {
    membres: {},
  },
  photos: {
    avantApresObligatoires: true,
    qualite: "standard",
  },
  finChantier: {
    rapportClient: true,
    rapportContenu: {
      photos: true,
      heures: true,
      notes: true,
    },
    checklist: [
      { id: "check-1", label: "Nettoyage du chantier" },
      { id: "check-2", label: "Photos après travaux" },
      { id: "check-3", label: "Signature client" },
      { id: "check-4", label: "Archivage des documents" },
    ],
  },
  garanties: {
    rappelParfaitAchevement: true,
    rappelGarantieDecennale: true,
    mePrevenir: "2m",
  },
};

function migrate(raw: unknown): ChantierReglages | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const base = cloneChantierReglages(DEFAULT_CHANTIER_REGLAGES);
  try {
    if (o.suivi && typeof o.suivi === "object") {
      const s = o.suivi as Record<string, unknown>;
      if (Array.isArray(s.statuts) && s.statuts.length > 0) {
        base.suivi.statuts = s.statuts.filter(
          (x) => x && typeof x === "object",
        ) as ChantierStatusItem[];
      }
      if (typeof s.pointageHeures === "boolean") {
        base.suivi.pointageHeures = s.pointageHeures;
      }
    }
    if (o.equipe && typeof o.equipe === "object") {
      const e = o.equipe as Record<string, unknown>;
      if (e.membres && typeof e.membres === "object") {
        base.equipe.membres = { ...(e.membres as Record<string, MemberChantierPrefs>) };
      }
    }
    if (o.photos && typeof o.photos === "object") {
      Object.assign(base.photos, o.photos);
    }
    if (o.finChantier && typeof o.finChantier === "object") {
      const f = o.finChantier as ChantierReglages["finChantier"];
      base.finChantier = {
        ...base.finChantier,
        ...f,
        rapportContenu: { ...base.finChantier.rapportContenu, ...f.rapportContenu },
        checklist: Array.isArray(f.checklist)
          ? f.checklist.map((c) => ({ ...c }))
          : base.finChantier.checklist,
      };
    }
    if (o.garanties && typeof o.garanties === "object") {
      Object.assign(base.garanties, o.garanties);
    }
    return base;
  } catch {
    return null;
  }
}

function storageKeyForUser(userId: string): string {
  return `${CHANTIER_REGLAGES_STORAGE_KEY}:${userId}`;
}

function readLocalCache(userId: string): ChantierReglages | null {
  if (typeof window === "undefined") return null;
  try {
    const scoped = localStorage.getItem(storageKeyForUser(userId));
    if (scoped) {
      return migrate(JSON.parse(scoped)) ?? null;
    }
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!legacy) return null;
    const migrated = migrate(JSON.parse(legacy));
    if (migrated) {
      writeLocalCache(userId, migrated);
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
    return migrated;
  } catch {
    return null;
  }
}

function writeLocalCache(userId: string, settings: ChantierReglages): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      storageKeyForUser(userId),
      JSON.stringify(settings),
    );
  } catch {
    /* quota */
  }
}

export function pruneMembresReglages(
  settings: ChantierReglages,
  validEmployeIds: Set<string>,
): ChantierReglages {
  const membres: Record<string, MemberChantierPrefs> = {};
  for (const [id, prefs] of Object.entries(settings.equipe.membres)) {
    if (validEmployeIds.has(id)) membres[id] = prefs;
  }
  return {
    ...settings,
    equipe: { membres },
  };
}

async function saveChantierReglagesRemote(
  userId: string,
  settings: ChantierReglages,
): Promise<{ ok: true } | { ok: false; error: string }> {
  return withArtisanWriteLock(async () => {
    const prev = await readReceptionConfigBlob();
    const { error } = await supabase
      .from("artisans")
      .update({
        reception_config: { ...prev, chantier_reglages: settings },
      })
      .eq("id", userId);
    if (error) return { ok: false as const, error: error.message || "save_failed" };
    return { ok: true as const };
  });
}

/* AD-97 · Réglages Chantier enregistrés à chaque modification (comme Réglages iOS), avec écriture
   immédiate en arrière-plan, nouvel essai en cas d'échec et reprise au lancement si l'app a été fermée. */
type ChantierPendingSave = { settings: ChantierReglages; validIds: string[] | null };
const chantierSaver = createSyncedSaver<ChantierPendingSave>({
  id: "chantier-reglages",
  save: async ({ settings, validIds }) => {
    const userId = chantierReglagesStore.userId;
    if (!userId) return false;
    const toSave =
      validIds && validIds.length > 0
        ? pruneMembresReglages(cloneChantierReglages(settings), new Set(validIds))
        : cloneChantierReglages(settings);
    const res = await saveChantierReglagesRemote(userId, toSave);
    return res.ok;
  },
  errorText: "Réglages chantier pas encore enregistrés. Nouvel essai automatique.",
  delayMs: 400,
});

/** Applique tout de suite (écran, cache local) et programme l'écriture en base. */
export function persistChantierReglages(
  settings: ChantierReglages,
  validEmployeIds: string[] | null = null,
): ChantierReglages {
  const cloned = cloneChantierReglages(settings);
  saveChantierReglages(cloned);
  chantierSaver.schedule({ settings: cloned, validIds: validEmployeIds });
  return cloned;
}

type ChantierReglagesStoreState = {
  settings: ChantierReglages;
  ready: boolean;
  userId: string | null;
};

let hydrateGeneration = 0;

const chantierReglagesStore: ChantierReglagesStoreState = {
  settings: cloneChantierReglages(DEFAULT_CHANTIER_REGLAGES),
  ready: false,
  userId: null,
};

const chantierReglagesListeners = new Set<() => void>();

function publishChantierReglages(): void {
  chantierReglagesListeners.forEach((fn) => fn());
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CHANTIER_REGLAGES_CHANGED_EVENT));
  }
}

function setChantierReglagesState(
  patch: Partial<ChantierReglagesStoreState>,
): void {
  Object.assign(chantierReglagesStore, patch);
  publishChantierReglages();
}

async function hydrateChantierReglages(userId: string | null): Promise<void> {
  const gen = ++hydrateGeneration;
  if (!userId) {
    if (gen !== hydrateGeneration) return;
    setChantierReglagesState({
      settings: cloneChantierReglages(DEFAULT_CHANTIER_REGLAGES),
      ready: true,
      userId: null,
    });
    return;
  }

  const local = readLocalCache(userId);
  /* AD-97 · une modification n'a pas pu être écrite la dernière fois (app fermée, hors ligne) : elle prime. */
  if (!chantierSaver.busy()) {
    const backup = chantierSaver.readBackup(userId);
    const restored = backup ? migrate(backup.settings) : null;
    if (backup && restored) {
      writeLocalCache(userId, restored);
      setChantierReglagesState({ settings: restored, ready: true, userId });
      chantierSaver.schedule({ settings: restored, validIds: backup.validIds }, { immediate: true });
      return;
    }
  }
  const blob = await readReceptionConfigBlob();
  if (gen !== hydrateGeneration) return;
  /* Une modification attend d'être écrite : la base n'est pas encore à jour, on garde l'écran. */
  if (chantierSaver.busy()) {
    setChantierReglagesState({ ready: true, userId });
    return;
  }

  const hasRemote = Object.prototype.hasOwnProperty.call(
    blob,
    "chantier_reglages",
  );
  const remoteParsed = hasRemote
    ? migrate(blob.chantier_reglages)
    : null;

  if (remoteParsed) {
    writeLocalCache(userId, remoteParsed);
    setChantierReglagesState({
      settings: remoteParsed,
      ready: true,
      userId,
    });
    return;
  }

  if (local) {
    const pushed = await saveChantierReglagesRemote(userId, local);
    if (gen !== hydrateGeneration) return;
    if (!pushed.ok) {
      setChantierReglagesState({ settings: local, ready: true, userId });
      return;
    }
    setChantierReglagesState({ settings: local, ready: true, userId });
    return;
  }

  const defaults = cloneChantierReglages(DEFAULT_CHANTIER_REGLAGES);
  setChantierReglagesState({ settings: defaults, ready: true, userId });
}

if (typeof window !== "undefined") {
  void supabase.auth.getSession().then(({ data: { session } }) => {
    void hydrateChantierReglages(session?.user?.id ?? null);
  });
  supabase.auth.onAuthStateChange((_event, session) => {
    void hydrateChantierReglages(session?.user?.id ?? null);
  });
}

export function readChantierReglages(): ChantierReglages {
  return cloneChantierReglages(chantierReglagesStore.settings);
}

export function saveChantierReglages(settings: ChantierReglages): void {
  const cloned = cloneChantierReglages(settings);
  setChantierReglagesState({ settings: cloned });
  const userId = chantierReglagesStore.userId;
  if (userId) writeLocalCache(userId, cloned);
}

export async function saveChantierReglagesToServer(
  settings: ChantierReglages,
  validEmployeIds: Set<string>,
): Promise<boolean> {
  const userId = chantierReglagesStore.userId;
  if (!userId) return false;
  const pruned = pruneMembresReglages(
    cloneChantierReglages(settings),
    validEmployeIds,
  );
  const remote = await saveChantierReglagesRemote(userId, pruned);
  if (!remote.ok) return false;
  writeLocalCache(userId, pruned);
  setChantierReglagesState({ settings: pruned });
  return true;
}

export function useChantierReglages(): {
  reglages: ChantierReglages;
  ready: boolean;
  save: (
    settings: ChantierReglages,
    validEmployeIds: Set<string>,
  ) => Promise<boolean>;
} {
  const [, tick] = useState(0);
  useEffect(() => {
    const onChange = () => tick((n) => n + 1);
    chantierReglagesListeners.add(onChange);
    const onWindow = () => onChange();
    window.addEventListener(CHANTIER_REGLAGES_CHANGED_EVENT, onWindow);
    if (!chantierReglagesStore.ready) {
      void supabase.auth.getSession().then(({ data: { session } }) => {
        void hydrateChantierReglages(session?.user?.id ?? null);
      });
    }
    return () => {
      chantierReglagesListeners.delete(onChange);
      window.removeEventListener(CHANTIER_REGLAGES_CHANGED_EVENT, onWindow);
    };
  }, []);

  return {
    reglages: chantierReglagesStore.settings,
    ready: chantierReglagesStore.ready,
    save: saveChantierReglagesToServer,
  };
}

export function cloneChantierReglages(
  base: ChantierReglages = readChantierReglages(),
): ChantierReglages {
  return {
    suivi: {
      statuts: base.suivi.statuts.map((s) => ({ ...s })),
      pointageHeures: base.suivi.pointageHeures,
    },
    equipe: {
      membres: { ...base.equipe.membres },
    },
    photos: { ...base.photos },
    finChantier: {
      ...base.finChantier,
      rapportContenu: { ...base.finChantier.rapportContenu },
      checklist: base.finChantier.checklist.map((c) => ({ ...c })),
    },
    garanties: { ...base.garanties },
  };
}

export function applyChantierReglages(
  next: ChantierReglages,
  persist = true,
): ChantierReglages {
  const cloned = cloneChantierReglages(next);
  if (persist) saveChantierReglages(cloned);
  return cloned;
}

export function defaultMemberPrefs(
  teamRole?: string,
  teamHourly?: string,
): MemberChantierPrefs {
  let role: ChantierMemberRole = "ouvrier";
  const r = (teamRole ?? "").toLowerCase();
  if (r.includes("chef")) role = "chef";
  else if (r.includes("apprenti")) role = "apprenti";
  else if (r.includes("sous-traitant") || r.includes("sous traitant")) {
    role = "sous_traitant";
  }
  return {
    role,
    hourlyRate: teamHourly?.trim() ?? "",
  };
}

/** Paramètres d’upload photos chantier (Réglages → qualité). */
export function chantierPhotoUploadSettings(): {
  maxEdge: number;
  quality: number;
} {
  const qualite = readChantierReglages().photos.qualite;
  if (qualite === "haute") return { maxEdge: 2560, quality: 0.92 };
  return { maxEdge: 1600, quality: 0.8 };
}