import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { supabase } from "../lib/supabase";
import {
  createAppointmentFromDraft,
  deleteAppointment,
  fetchAppointmentsResult,
  mapAppointmentRow,
  subscribeAppointmentsChanges,
  updateAppointmentFromDraft,
  type AgendaAppointment,
  type AgendaAppointmentDraft,
  type AppointmentDbRow,
} from "./appointments";
import { peekSessionUserId } from "../lib/sessionUser";

export const AGENDA_PERSIST_ERROR = "Enregistrement impossible, réessaie.";
export const AGENDA_LOAD_ERROR =
  "Agenda non mis à jour, vérifie ta connexion. Les rendez-vous affichés sont conservés.";
export const AGENDA_DELETE_ERROR = "Suppression impossible, réessaie.";

/** Message artisan à partir d'une erreur du store (plage horaire, réseau…). */
function persistMessage(error: string | undefined): string {
  if (error && /heure de fin|Heure invalide/i.test(error)) return error;
  return AGENDA_PERSIST_ERROR;
}

const pendingOptimisticIds = new Set<string>();

export type {
  AppointmentType,
  AgendaAppointment,
  AgendaAppointmentDraft,
} from "./appointments";

const TASKS_KEY = "akno-agenda-tasks";

export type AgendaTask = {
  id: string;
  title: string;
  dueDate: string | null;
  employeeId: string | null;
  urgent: boolean;
  notes: string;
  done: boolean;
};

export type AgendaTaskDraft = Omit<AgendaTask, "id" | "done">;

function readList<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as T[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeList<T>(key: string, items: T[]) {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    /* ignore */
  }
}

function newId(prefix: string) {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function defaultFetchWindow(): { from: string; to: string } {
  const anchor = new Date();
  const from = new Date(anchor);
  from.setMonth(from.getMonth() - 3);
  from.setHours(0, 0, 0, 0);
  const to = new Date(anchor);
  to.setMonth(to.getMonth() + 12);
  to.setHours(23, 59, 59, 999);
  return { from: from.toISOString(), to: to.toISOString() };
}

let loadedRange = defaultFetchWindow();

/** Étend la fenêtre de chargement et recharge les RDV. */
export function setAgendaFetchRange(from: string, to: string): Promise<void> {
  loadedRange = { from, to };
  return reloadAppointmentsFromServer();
}

/** Fenêtre alignée sur un mois calendaire (navigation vue Mois). */
export function setAgendaFetchRangeForMonth(
  year: number,
  month: number,
): Promise<void> {
  const from = new Date(year, month, 1, 0, 0, 0, 0);
  const to = new Date(year, month + 1, 1, 0, 0, 0, 0);
  return setAgendaFetchRange(from.toISOString(), to.toISOString());
}

/** Fenêtre alignée sur la semaine du lundi donné (navigation vue Semaine / Jour). */
export function setAgendaFetchRangeForWeek(weekStartMonday: Date): Promise<void> {
  const from = new Date(weekStartMonday);
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setDate(to.getDate() + 7);
  return setAgendaFetchRange(from.toISOString(), to.toISOString());
}

let reloadPromise: Promise<void> | null = null;

async function reloadAppointmentsFromServer(): Promise<void> {
  if (reloadPromise) return reloadPromise;
  reloadPromise = (async () => {
    const { from, to } = loadedRange;
    const res = await fetchAppointmentsResult(from, to);
    if (!res.ok) {
      // Erreur réseau / Supabase : on garde les RDV déjà affichés.
      applyLoadError(AGENDA_LOAD_ERROR);
      return;
    }
    applyLoadError(null);
    const uid = peekSessionUserId();
    appointmentsCache = uid ? { uid, rows: res.appointments } : null;
    applyRemoteAppointments(res.appointments);
  })().finally(() => {
    reloadPromise = null;
  });
  return reloadPromise;
}

let applyRemoteAppointments: (rows: AgendaAppointment[]) => void = () => {};

/** AD-56 · derniers RDV chargés (par compte) : l'Agenda les affiche dès le retour sur l'onglet. */
let appointmentsCache: { uid: string; rows: AgendaAppointment[] } | null = null;

function peekAppointmentsCache(): AgendaAppointment[] {
  const uid = peekSessionUserId();
  return uid && appointmentsCache?.uid === uid ? appointmentsCache.rows : [];
}
let applyLoadError: (message: string | null) => void = () => {};

export function reloadAgendaAppointments(): Promise<void> {
  return reloadAppointmentsFromServer();
}

export type AgendaPersistResult = { ok: true } | { ok: false; error?: string };

type AgendaContextValue = {
  appointments: AgendaAppointment[];
  tasks: AgendaTask[];
  persistError: string | null;
  /** Dernier rechargement en échec (les RDV affichés sont conservés). */
  loadError: string | null;
  clearPersistError: () => void;
  addAppointment: (
    draft: AgendaAppointmentDraft,
  ) => Promise<AgendaPersistResult>;
  updateAppointment: (
    id: string,
    draft: AgendaAppointmentDraft,
  ) => Promise<AgendaPersistResult>;
  removeAppointment: (id: string) => Promise<AgendaPersistResult>;
  addTask: (draft: AgendaTaskDraft) => AgendaTask;
  toggleTaskDone: (id: string) => void;
};

const AgendaContext = createContext<AgendaContextValue | null>(null);

function mergeAppointment(
  prev: AgendaAppointment[],
  next: AgendaAppointment,
): AgendaAppointment[] {
  const without = prev.filter((a) => a.id !== next.id);
  return [...without, next].sort((a, b) =>
    `${a.date}T${a.start}`.localeCompare(`${b.date}T${b.start}`),
  );
}

function useAgendaState(): AgendaContextValue {
  const [appointments, setAppointments] = useState<AgendaAppointment[]>(
    peekAppointmentsCache,
  );
  useEffect(() => {
    // Ajouts / modifs / temps réel : le cache suit la liste affichée (même compte uniquement).
    const uid = peekSessionUserId();
    if (uid && appointmentsCache?.uid === uid) appointmentsCache = { uid, rows: appointments };
  }, [appointments]);
  const [persistError, setPersistError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<AgendaTask[]>(() =>
    readList<AgendaTask>(TASKS_KEY),
  );
  useEffect(() => {
    applyRemoteAppointments = (rows) => {
      setAppointments(rows);
    };
    applyLoadError = (message) => {
      setLoadError(message);
    };
    return () => {
      applyRemoteAppointments = () => {};
      applyLoadError = () => {};
    };
  }, []);

  useEffect(() => {
    writeList(TASKS_KEY, tasks);
  }, [tasks]);

  const applyRealtimeRow = useCallback(
    (eventType: string, row: AppointmentDbRow | null) => {
      if (eventType === "DELETE") {
        const id = row?.id != null ? String(row.id) : "";
        if (!id) return;
        setAppointments((prev) => prev.filter((a) => a.id !== id));
        return;
      }
      if (!row) return;
      const serverId = String(row.id);
      if (pendingOptimisticIds.has(serverId)) return;
      const mapped = mapAppointmentRow(row);
      if (!mapped) {
        setAppointments((prev) => prev.filter((a) => a.id !== serverId));
        return;
      }
      const startMs = new Date(row.start).getTime();
      const { from, to } = loadedRange;
      const fromMs = new Date(from).getTime();
      const toMs = new Date(to).getTime();
      if (startMs < fromMs || startMs >= toMs) {
        setAppointments((prev) => prev.filter((a) => a.id !== mapped.id));
        return;
      }
      setAppointments((prev) => mergeAppointment(prev, mapped));
    },
    [],
  );

  useEffect(() => {
    let active = true;

    const load = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!active) return;
      if (!session?.user) {
        appointmentsCache = null;
        setAppointments([]);
        return;
      }
      await reloadAppointmentsFromServer();
    };

    void load();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (!active) return;
        if (!session?.user) {
          appointmentsCache = null;
          setAppointments([]);
          return;
        }
        void reloadAppointmentsFromServer();
      },
    );

    const unsubRealtime = subscribeAppointmentsChanges(({ eventType, row }) => {
      if (!active) return;
      applyRealtimeRow(eventType, row);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
      unsubRealtime();
    };
  }, [applyRealtimeRow]);

  const addAppointment = useCallback(async (draft: AgendaAppointmentDraft) => {
    setPersistError(null);
    /* AD-99 · préfixe réel : `newId` renvoie un UUID nu, le filtre « rdv-pending » des chevauchements ne reconnaissait pas ce RDV provisoire. */
    const tempId = `rdv-pending-${newId("rdv-pending")}`;
    const optimistic: AgendaAppointment = { ...draft, id: tempId };
    setAppointments((prev) => mergeAppointment(prev, optimistic));

    const res = await createAppointmentFromDraft(draft);
    if (!res.ok) {
      setAppointments((prev) => prev.filter((a) => a.id !== tempId));
      const message = persistMessage(res.error);
      setPersistError(message);
      return { ok: false as const, error: message };
    }

    pendingOptimisticIds.add(res.appointment.id);
    setAppointments((prev) => {
      const without = prev.filter(
        (a) => a.id !== tempId && a.id !== res.appointment.id,
      );
      return mergeAppointment(without, res.appointment);
    });
    window.setTimeout(
      () => pendingOptimisticIds.delete(res.appointment.id),
      3000,
    );
    return { ok: true as const };
  }, []);

  const updateAppointment = useCallback(
    async (id: string, draft: AgendaAppointmentDraft) => {
      setPersistError(null);
      let previous: AgendaAppointment | null = null;
      setAppointments((prev) => {
        previous = prev.find((a) => a.id === id) ?? null;
        const callId = previous?.callId ?? null;
        return mergeAppointment(prev, { ...draft, id, callId });
      });

      pendingOptimisticIds.add(id);
      const res = await updateAppointmentFromDraft(id, draft);
      pendingOptimisticIds.delete(id);

      if (!res.ok) {
        setAppointments((prev) => {
          const without = prev.filter((a) => a.id !== id);
          return previous ? mergeAppointment(without, previous) : without;
        });
        const message = persistMessage(res.error);
        setPersistError(message);
        return { ok: false as const, error: message };
      }

      pendingOptimisticIds.add(res.appointment.id);
      setAppointments((prev) => mergeAppointment(prev, res.appointment));
      window.setTimeout(
        () => pendingOptimisticIds.delete(res.appointment.id),
        3000,
      );
      return { ok: true as const };
    },
    [],
  );

  const removeAppointment = useCallback(async (id: string) => {
    setPersistError(null);
    let previous: AgendaAppointment | null = null;
    setAppointments((prev) => {
      previous = prev.find((a) => a.id === id) ?? null;
      return prev.filter((a) => a.id !== id);
    });

    pendingOptimisticIds.add(id);
    const res = await deleteAppointment(id);
    pendingOptimisticIds.delete(id);

    if (!res.ok) {
      const snap = previous;
      if (snap) {
        setAppointments((prev) => mergeAppointment(prev, snap));
      }
      setPersistError(AGENDA_DELETE_ERROR);
      return { ok: false as const, error: AGENDA_DELETE_ERROR };
    }
    return { ok: true as const };
  }, []);

  const addTask = useCallback((draft: AgendaTaskDraft) => {
    const next: AgendaTask = { ...draft, id: newId("task"), done: false };
    setTasks((prev) => [...prev, next]);
    return next;
  }, []);

  const toggleTaskDone = useCallback((id: string) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t)),
    );
  }, []);

  const clearPersistError = useCallback(() => setPersistError(null), []);

  return {
    appointments,
    tasks,
    persistError,
    loadError,
    clearPersistError,
    addAppointment,
    updateAppointment,
    removeAppointment,
    addTask,
    toggleTaskDone,
  };
}

export function AgendaProvider({ children }: { children: ReactNode }) {
  const value = useAgendaState();
  return createElement(AgendaContext.Provider, { value }, children);
}

export function useAgenda() {
  const ctx = useContext(AgendaContext);
  if (!ctx) {
    throw new Error("useAgenda must be used within AgendaProvider");
  }
  return ctx;
}