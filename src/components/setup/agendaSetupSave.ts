import { api } from "../../lib/accountApi";
import { supabase } from "../../lib/supabase";
import { serializeSetupHours, type SetupDayHours } from "./setupHours";

export type AgendaDuree = 30 | 60 | 90 | 120;
export type AgendaTrajet = 0 | 15 | 30 | 45;
export type AgendaDelai = "2h" | "lendemain" | "48h";

export type AgendaPause = {
  on: boolean;
  start: string;
  end: string;
};

export const DEFAULT_AGENDA_PAUSE: AgendaPause = {
  on: true,
  start: "12:00",
  end: "13:30",
};

export const DEFAULT_AGENDA_DELAI: AgendaDelai = "lendemain";

export type AgendaSetupPrefs = {
  duree: AgendaDuree;
  trajet: AgendaTrajet;
  max_jour: number;
  delai: AgendaDelai;
  pause: AgendaPause;
  done?: boolean;
};

function parsePause(raw: unknown): AgendaPause {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return DEFAULT_AGENDA_PAUSE;
  const o = raw as Record<string, unknown>;
  const start = typeof o.start === "string" ? o.start : DEFAULT_AGENDA_PAUSE.start;
  const end = typeof o.end === "string" ? o.end : DEFAULT_AGENDA_PAUSE.end;
  return {
    on: o.on !== false,
    start,
    end,
  };
}

function parseDelai(raw: unknown): AgendaDelai {
  if (raw === "2h" || raw === "lendemain" || raw === "48h") return raw;
  return DEFAULT_AGENDA_DELAI;
}

export function agendaFromRaw(raw: unknown): AgendaSetupPrefs | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const agenda = (raw as Record<string, unknown>).agenda;
  if (!agenda || typeof agenda !== "object" || Array.isArray(agenda)) return null;
  const o = agenda as Record<string, unknown>;
  const duree = Number(o.duree);
  const trajet = Number(o.trajet);
  const max_jour = Number(o.max_jour);
  const validDuree = duree === 30 || duree === 60 || duree === 90 || duree === 120;
  const validTrajet = trajet === 0 || trajet === 15 || trajet === 30 || trajet === 45;
  if (!validDuree || !validTrajet || !Number.isFinite(max_jour) || max_jour < 1) return null;
  return {
    duree: duree as AgendaDuree,
    trajet: trajet as AgendaTrajet,
    max_jour: Math.min(24, Math.max(1, Math.round(max_jour))),
    delai: parseDelai(o.delai),
    pause: parsePause(o.pause),
    done: o.done === true,
  };
}

export async function readReceptionConfigBlob(): Promise<Record<string, unknown>> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const userId = session?.user?.id;
  if (!userId) return {};
  const { data } = await supabase
    .from("artisans")
    .select("reception_config")
    .eq("id", userId)
    .maybeSingle();
  const raw = data?.reception_config;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return { ...(raw as Record<string, unknown>) };
}

export async function restoreAgendaOnReceptionConfig(agenda: AgendaSetupPrefs): Promise<void> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const userId = session?.user?.id;
  if (!userId || !agenda.done) return;
  const prev = await readReceptionConfigBlob();
  await supabase
    .from("artisans")
    .update({ reception_config: { ...prev, agenda } })
    .eq("id", userId);
}

export async function saveAgendaSetup(input: {
  hours: SetupDayHours[];
  agendaSms: boolean;
  bookingOn: boolean;
  prefs: AgendaSetupPrefs & { done: true };
  skipBookingApi?: boolean;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const userId = session?.user?.id;
  if (!userId) return { ok: false, error: "Non authentifié." };

  const prev = await readReceptionConfigBlob();
  const reception_config = {
    ...prev,
    agenda: input.prefs,
  };

  const { error } = await supabase
    .from("artisans")
    .update({
      horaires: serializeSetupHours(input.hours),
      agenda_sms: input.agendaSms,
      reception_config,
    })
    .eq("id", userId);

  if (error) return { ok: false, error: error.message || "save_failed" };

  if (!input.skipBookingApi) {
    const res = await api("/api/account", {
      action: "booking_link",
      booking_on: input.bookingOn,
    });
    if (!res.ok) {
      return {
        ok: false,
        error: typeof res.error === "string" ? res.error : "booking_link_failed",
      };
    }
  }

  return { ok: true };
}