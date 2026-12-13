/* AD-97 · Enregistrement fiable des réglages de la Réceptionniste.
   - chaque modification est appliquée à l'écran tout de suite, puis écrite en base l'une après l'autre
     (plus de réponse ancienne qui réaffiche une valeur dépassée) ;
   - échec réseau : la valeur reste, un message s'affiche, nouvel essai automatique ;
   - app fermée avant l'écriture : reprise au lancement suivant. */
import { createSyncedSaver, syncedSaveEnsureUid, withArtisanWriteLock } from "../lib/syncedSave";
import type { ReceptionConfig } from "../lib/voice/receptionist";
import type { ReceptionnisteSettings } from "./receptionniste";
import {
  getCachedReception,
  loadReception,
  saveReception,
  saveReceptionFromSettings,
  setCachedReception,
  type ReceptionLoaded,
} from "./reception";

const savedListeners = new Set<(data: ReceptionLoaded) => void>();

/** Appelé après chaque écriture réussie (ligne relue en base). */
export function onReceptionSaved(fn: (data: ReceptionLoaded) => void): () => void {
  savedListeners.add(fn);
  return () => {
    savedListeners.delete(fn);
  };
}

async function currentBase(): Promise<ReceptionLoaded | null> {
  return getCachedReception() ?? (await loadReception());
}

function publish(data: ReceptionLoaded): void {
  setCachedReception(data);
  savedListeners.forEach((fn) => fn(data));
}

const settingsSaver = createSyncedSaver<ReceptionnisteSettings>({
  id: "reception-settings",
  save: (next) =>
    withArtisanWriteLock(async () => {
      const base = await currentBase();
      if (!base) return "Session expirée. Reconnecte-toi.";
      const res = await saveReceptionFromSettings(next, base);
      if (!res.ok) return res.error || "save_failed";
      publish(res.data);
      return null;
    }),
  errorText: "Réglages de la réceptionniste pas encore enregistrés. Nouvel essai automatique.",
  delayMs: 400,
});

const configSaver = createSyncedSaver<Partial<ReceptionConfig>>({
  id: "reception-config",
  merge: (a, b) => ({ ...a, ...b }),
  save: (part) =>
    withArtisanWriteLock(async () => {
      const base = await currentBase();
      if (!base) return "Session expirée. Reconnecte-toi.";
      let config: ReceptionConfig = { ...base.config, ...part };
      if (part.operator && part.operator !== base.config.operator) {
        config = { ...config, forwardApplied: "" };
      }
      const res = await saveReception({ config }, base);
      if (!res.ok) return res.error || "save_failed";
      publish(res.data);
      return null;
    }),
  errorText: "Réglages de la réceptionniste pas encore enregistrés. Nouvel essai automatique.",
  delayMs: 0,
});

let lastScheduled: ReceptionnisteSettings | null = null;

export function scheduleReceptionSettingsSave(next: ReceptionnisteSettings): void {
  lastScheduled = next;
  settingsSaver.schedule(next);
}

/** Réglages saisis pas encore écrits en base (à afficher à la place de la base). */
export function pendingReceptionSettings(): ReceptionnisteSettings | null {
  return settingsSaver.busy() ? lastScheduled : null;
}

export function scheduleReceptionConfigSave(part: Partial<ReceptionConfig>): void {
  configSaver.schedule(part);
}

export function receptionSavesBusy(): boolean {
  return settingsSaver.busy() || configSaver.busy();
}

/** Reprend les écritures restées en attente au dernier lancement. Renvoie les réglages repris, s'il y en a. */
export async function resumeReceptionBackups(): Promise<ReceptionnisteSettings | null> {
  const uid = await syncedSaveEnsureUid();
  if (!uid) return null;
  let restored: ReceptionnisteSettings | null = null;
  if (!settingsSaver.busy()) {
    const b = settingsSaver.readBackup(uid);
    if (b) {
      lastScheduled = b;
      settingsSaver.schedule(b, { immediate: true });
      restored = b;
    }
  }
  if (!configSaver.busy()) {
    const c = configSaver.readBackup(uid);
    if (c) configSaver.schedule(c, { immediate: true });
  }
  return restored;
}
