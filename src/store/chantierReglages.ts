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

export function readChantierReglages(): ChantierReglages {
  try {
    const raw = localStorage.getItem(CHANTIER_REGLAGES_STORAGE_KEY);
    if (!raw) return cloneChantierReglages(DEFAULT_CHANTIER_REGLAGES);
    return (
      migrate(JSON.parse(raw)) ??
      cloneChantierReglages(DEFAULT_CHANTIER_REGLAGES)
    );
  } catch {
    return cloneChantierReglages(DEFAULT_CHANTIER_REGLAGES);
  }
}

export function saveChantierReglages(settings: ChantierReglages): void {
  try {
    localStorage.setItem(CHANTIER_REGLAGES_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    /* quota */
  }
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