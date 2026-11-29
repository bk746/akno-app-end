import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

const APPOINTMENTS_KEY = "akno-agenda-appointments";
const TASKS_KEY = "akno-agenda-tasks";

export type AppointmentType = "devis" | "chantier" | "depannage";

export type AgendaAppointment = {
  id: string;
  client: string;
  address: string;
  subject: string;
  date: string;
  start: string;
  end: string;
  type: AppointmentType;
  employeeId: string | null;
  notes: string;
};

export type AgendaAppointmentDraft = Omit<AgendaAppointment, "id">;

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

type AgendaContextValue = {
  appointments: AgendaAppointment[];
  tasks: AgendaTask[];
  addAppointment: (draft: AgendaAppointmentDraft) => AgendaAppointment;
  updateAppointment: (
    id: string,
    draft: AgendaAppointmentDraft,
  ) => AgendaAppointment | null;
  removeAppointment: (id: string) => void;
  addTask: (draft: AgendaTaskDraft) => AgendaTask;
  toggleTaskDone: (id: string) => void;
};

const AgendaContext = createContext<AgendaContextValue | null>(null);

function useAgendaState(): AgendaContextValue {
  const [appointments, setAppointments] = useState<AgendaAppointment[]>(() =>
    readList<AgendaAppointment>(APPOINTMENTS_KEY),
  );
  const [tasks, setTasks] = useState<AgendaTask[]>(() =>
    readList<AgendaTask>(TASKS_KEY),
  );

  useEffect(() => {
    writeList(APPOINTMENTS_KEY, appointments);
  }, [appointments]);

  useEffect(() => {
    writeList(TASKS_KEY, tasks);
  }, [tasks]);

  const addAppointment = useCallback((draft: AgendaAppointmentDraft) => {
    const next: AgendaAppointment = { ...draft, id: newId("rdv") };
    setAppointments((prev) => [...prev, next]);
    return next;
  }, []);

  const updateAppointment = useCallback(
    (id: string, draft: AgendaAppointmentDraft) => {
      let updated: AgendaAppointment | null = null;
      setAppointments((prev) =>
        prev.map((a) => {
          if (a.id !== id) return a;
          updated = { ...draft, id };
          return updated;
        }),
      );
      return updated;
    },
    [],
  );

  const removeAppointment = useCallback((id: string) => {
    setAppointments((prev) => prev.filter((a) => a.id !== id));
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
    addAppointment,
    updateAppointment,
    removeAppointment,
    addTask,
    toggleTaskDone,
  };
}

export function AgendaProvider({ children }: { children: ReactNode }) {
  const value = useAgendaState();
  return (
    <AgendaContext.Provider value={value}>{children}</AgendaContext.Provider>
  );
}

export function useAgenda() {
  const ctx = useContext(AgendaContext);
  if (!ctx) {
    throw new Error("useAgenda must be used within AgendaProvider");
  }
  return ctx;
}