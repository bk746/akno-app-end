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
  fetchAppointments,
  mapAppointmentRow,
  subscribeAppointmentsChanges,
  updateAppointmentFromDraft,
  type AgendaAppointment,
  type AgendaAppointmentDraft,
  type AppointmentDbRow,
} from "./appointments";

export const AGENDA_PERSIST_ERROR = "Enregistrement impossible, réessaie.";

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
    const rows = await fetchAppointments(from, to);
    applyRemoteAppointments(rows);
  })().finally(() => {
    reloadPromise = null;
  });
  return reloadPromise;
}

let applyRemoteAppointments: (rows: AgendaAppointment[]) => void = () => {};

export function reloadAgendaAppointments(): Promise<void> {
  return reloadAppointmentsFromServer();
}

export type AgendaPersistResult = { ok: true } | { ok: false };

type AgendaContextValue = {
  appointments: AgendaAppointment[];
  tasks: AgendaTask[];
  persistError: string | null;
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
  const [appointments, setAppointments] = useState<AgendaAppointment[]>([]);
  const [persistError, setPersistError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<AgendaTask[]>(() =>
    readList<AgendaTask>(TASKS_KEY),
  );
  useEffect(() => {
    applyRemoteAppointments = (rows) => {
      setAppointments(rows);
    };
    return () => {
      applyRemoteAppointments = () => {};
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
    const tempId = newId("rdv-pending");
    const optimistic: AgendaAppointment = { ...draft, id: tempId };
    setAppointments((prev) => mergeAppointment(prev, optimistic));

    const res = await createAppointmentFromDraft(draft);
    if (!res.ok) {
      setAppointments((prev) => prev.filter((a) => a.id !== tempId));
      setPersistError(AGENDA_PERSIST_ERROR);
      return { ok: false as const };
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
        setPersistError(AGENDA_PERSIST_ERROR);
        return { ok: false as const };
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
      setPersistError(AGENDA_PERSIST_ERROR);
      if (typeof window !== "undefined") {
        window.alert(AGENDA_PERSIST_ERROR);
      }
      return { ok: false as const };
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

  return {
    appointments,
    tasks,
    persistError,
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