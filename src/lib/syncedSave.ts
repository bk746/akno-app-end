/* AD-97 · Enregistrement fiable des réglages (comme Réglages iOS : rien ne se perd).
   - chaque modification est gardée en local tout de suite, puis écrite en base (léger délai) ;
   - passage en arrière-plan / fermeture : l'écriture en attente part immédiatement ;
   - échec réseau : la valeur reste à l'écran, un message s'affiche et l'écriture est retentée ;
   - app tuée avant l'écriture : la valeur est gardée de côté (localStorage) et renvoyée au prochain lancement ;
   - busy() : tant qu'une écriture attend, une relecture de la base ne doit rien écraser. */
import { supabase } from "./supabase";
import { showToast } from "../components/AppToast";

type Outcome = string | null | boolean | void | undefined;

export type SyncedSaver<T> = {
  /** Programme l'écriture de la valeur (remplace ou fusionne la précédente en attente). */
  schedule: (value: T, opts?: { immediate?: boolean }) => void;
  /** Écrit tout de suite ce qui attend. */
  flush: () => Promise<void>;
  /** Une écriture attend ou est en cours : ne pas écraser l'écran avec la base. */
  busy: () => boolean;
  /** Valeur restée non écrite (app fermée ou hors ligne lors d'une session précédente, même compte). */
  readBackup: (uid?: string | null) => T | null;
};

export type SyncedSaverOptions<T> = {
  id: string;
  save: (value: T) => Promise<Outcome>;
  errorText: string;
  delayMs?: number;
  merge?: (older: T, newer: T) => T;
  /** false : pas de copie de secours en localStorage (valeur trop lourde ou déjà gardée ailleurs). */
  backup?: boolean;
};

const RETRY_MS = [2000, 5000, 15000, 30000, 60000];
const BACKUP_PREFIX = "akno.unsaved.";

let currentUid: string | null = null;
const allSavers = new Set<{ flushIfPending: () => void }>();

if (typeof window !== "undefined") {
  void supabase.auth.getSession().then(({ data: { session } }) => {
    currentUid = session?.user?.id ?? currentUid;
  });
  supabase.auth.onAuthStateChange((_event, session) => {
    currentUid = session?.user?.id ?? null;
  });
  const flushAll = () => allSavers.forEach((s) => s.flushIfPending());
  window.addEventListener("pagehide", flushAll);
  window.addEventListener("online", flushAll);
  document.addEventListener("visibilitychange", flushAll);
}

/** Identifiant du compte, lu dans la session si besoin. */
export async function syncedSaveEnsureUid(): Promise<string | null> {
  if (currentUid) return currentUid;
  try {
    const { data } = await supabase.auth.getSession();
    currentUid = data.session?.user?.id ?? currentUid;
  } catch {
    /* hors ligne : on garde la valeur connue */
  }
  return currentUid;
}

/** Identifiant du compte connu à cet instant (null si pas encore lu). */
export function syncedSaveUid(): string | null {
  return currentUid;
}

function isOk(r: Outcome): boolean {
  return r === null || r === undefined || r === true;
}

export function createSyncedSaver<T>(opts: SyncedSaverOptions<T>): SyncedSaver<T> {
  const delay = opts.delayMs ?? 500;
  const useBackup = opts.backup !== false;
  const key = BACKUP_PREFIX + opts.id;
  let pending: T | null = null;
  let hasPending = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let inflight: Promise<void> | null = null;
  let failures = 0;

  const writeBackup = (value: T) => {
    if (!useBackup || !currentUid || typeof window === "undefined") return;
    try {
      localStorage.setItem(key, JSON.stringify({ uid: currentUid, value }));
    } catch {
      /* quota */
    }
  };
  const clearBackup = () => {
    if (!useBackup || typeof window === "undefined") return;
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  };

  const setPending = (value: T) => {
    pending = hasPending && opts.merge ? opts.merge(pending as T, value) : value;
    hasPending = true;
    writeBackup(pending as T);
  };

  const scheduleRetry = () => {
    if (retryTimer) clearTimeout(retryTimer);
    const wait = RETRY_MS[Math.min(failures - 1, RETRY_MS.length - 1)] ?? 60000;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void flush();
    }, wait);
  };

  const flush = async (): Promise<void> => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (inflight) {
      await inflight;
      if (hasPending) return flush();
      return;
    }
    if (!hasPending) return;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    const value = pending as T;
    pending = null;
    hasPending = false;
    inflight = (async () => {
      let ok = false;
      try {
        ok = isOk(await opts.save(value));
      } catch {
        ok = false;
      }
      if (ok) {
        const recovered = failures > 0;
        failures = 0;
        if (!hasPending) clearBackup();
        if (recovered) showToast("Modifications enregistrées.");
        return;
      }
      failures += 1;
      if (failures === 1) showToast(opts.errorText, "error");
      /* La valeur échouée reste la référence (fusionnée avec une modification plus récente). */
      if (hasPending) {
        if (opts.merge) {
          pending = opts.merge(value, pending as T);
          writeBackup(pending as T);
        }
      } else {
        pending = value;
        hasPending = true;
        writeBackup(value);
      }
      scheduleRetry();
    })().finally(() => {
      inflight = null;
    });
    await inflight;
  };

  const flushIfPending = () => {
    if (hasPending && !inflight) void flush();
  };
  allSavers.add({ flushIfPending });

  return {
    schedule(value, scheduleOpts) {
      setPending(value);
      if (timer) clearTimeout(timer);
      if (scheduleOpts?.immediate || delay <= 0) {
        timer = null;
        void flush();
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        void flush();
      }, delay);
    },
    flush,
    busy: () => hasPending || inflight !== null,
    readBackup(uid) {
      if (!useBackup || typeof window === "undefined") return null;
      const who = uid ?? currentUid;
      try {
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { uid?: string; value?: T };
        if (!parsed || !parsed.uid || parsed.uid !== who) return null;
        return (parsed.value ?? null) as T | null;
      } catch {
        return null;
      }
    },
  };
}

/* Toutes les lectures-fusions-écritures de la ligne artisans (reception_config, tarifs…) passent l'une
   après l'autre : deux écrans qui enregistrent en même temps ne s'écrasent plus mutuellement. */
let artisanWriteChain: Promise<unknown> = Promise.resolve();
export function withArtisanWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = artisanWriteChain.then(fn, fn);
  artisanWriteChain = run.catch(() => undefined);
  return run;
}
