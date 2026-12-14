/* AD-74 · Démarrage rapide : seul le strict nécessaire de Réception (identité, appels, compteur, réglages)
   part tout de suite ; le reste (autres onglets, chantiers complets, devis, factures, relances, prix,
   jsPDF) est différé de DEFERRED_DELAY_MS puis lancé au repos, pour ne saturer ni le réseau ni le
   rafraîchissement du jeton au lancement. L'écran de lancement n'attend plus que la partie Réception.
   Historique — AD-56 / AD-67 · Préchargement complet pendant l'écran de lancement (LaunchSplash).
   Toutes les données des onglets (appels, compteur, RDV, chantiers, devis, factures, relances, contacts,
   réglages Réceptionniste / Agenda / Prix / Entreprise, identité) et les écrans chargés à la demande
   sont lancés EN PARALLÈLE dès le démarrage. L'écran de lancement attend la fin (plafond BOOT_PRELOAD_MAX_MS)
   → au premier passage sur chaque onglet tout est déjà en cache : affichage immédiat, revalidation silencieuse.
   Lecture seule côté base (SELECT) ; seuls les caches locaux sont mis à jour. Jamais bloquant hors ligne. */
import { supabase } from "./supabase";

/** Plafond strict d'attente de l'écran de lancement (réseau lent / hors ligne). */
export const BOOT_PRELOAD_MAX_MS = 1200;
/** Délai avant le préchargement différé (après le premier rendu), puis attente du repos. */
export const DEFERRED_DELAY_MS = 1500;
const DEFERRED_IDLE_TIMEOUT_MS = 3000;
/** Code des pages Chantier / Facturation : préchargé très tôt (léger, pas de réseau Supabase) pour que le
    premier passage sur l'onglet bascule tout de suite (voir TabBar : transition). */
const PAGE_CHUNKS_DELAY_MS = 400;

let bootPromise: Promise<void> | null = null;
let authHooked = false;
let deferredScheduled = false;

/** Une tâche de préchargement : ne rejette jamais (une erreur ne bloque pas les autres). */
function task(run: () => Promise<unknown> | unknown): Promise<void> {
  return Promise.resolve()
    .then(run)
    .then(
      () => undefined,
      (err: unknown) => {
        console.warn("[preload]", err);
      },
    );
}

/** Strict nécessaire de l'onglet Réception (affiché au lancement). */
function essentialTasks(): Promise<void>[] {
  return [
    // Identité (Compte + avatar de la barre d'onglets).
    task(() => import("./artisanIdentity").then((m) => m.refreshArtisanIdentity())),
    // Réception : liste des appels + compteur de la semaine + réglages.
    task(() => import("../store/calls").then((m) => m.fetchCalls([1000]))),
    task(() => import("../store/calls").then((m) => m.countCallsThisWeek())),
    task(() =>
      import("../store/reception")
        .then((m) => m.loadReception())
        /* AD-97 · reprise des réglages Réceptionniste restés non écrits (app fermée, hors ligne). */
        .then(() => import("../store/receptionSave"))
        .then((m) => m.resumeReceptionBackups())
        .then(() => undefined),
    ),
  ];
}

/** Tout le reste : lancé après le premier rendu, au repos. */
function deferredTasks(): Promise<void>[] {
  return [
    // AD-103 · état « configuré ou non » des onglets : les cartes « Configure… » sont là dès le premier rendu.
    task(async () => {
      const { data } = await supabase.auth.getSession();
      const uid = data.session?.user?.id;
      if (!uid) return;
      const m = await import("../components/setup/setupStatus");
      await m.fetchArtisanSetupRow(uid);
    }),
    // Écrans chargés à la demande (sinon écran noir au premier passage).
    task(() => import("../pages/ChantierPage")),
    task(() => import("../pages/FacturationPage")),
    task(() => import("../components/ChantierMap/AppleMap")),
    task(() => import("../components/ChantierFiche/ChantierFiche")),
    task(() => import("../components/Facturation/DevisFiche")),
    task(() => import("../components/Facturation/FactureFiche")),
    // jsPDF (sorti du bundle de démarrage) : prêt avant le premier « PDF » / partage.
    task(() => import("./loadDevisPdf").then((m) => m.loadDevisPdf())),
    // Agenda : rendez-vous + réglages.
    task(() => import("../store/agenda").then((m) => m.reloadAgendaAppointments())),
    task(() =>
      import("../store/agendaReglages").then((m) => m.loadAgendaReglagesFromArtisans()),
    ),
    // Chantier : liste complète (médias, pointages, checklists, documents) écrite dans le cache local.
    task(() => import("../store/chantiers").then((m) => m.prefetchChantiers())),
    // Devis / Factures / Relances / Clients.
    task(() => import("../store/devis").then((m) => m.loadDevisFromSupabase())),
    task(() => import("../store/devis").then((m) => m.refreshContactRowsFromSupabase())),
    task(() => import("../store/factures").then((m) => m.ensureFacturesLoaded())),
    task(() => import("../store/relances").then((m) => m.fetchRelancesForArtisan())),
    // Réglages Entreprise + catalogue de prix (caches locaux).
    task(() =>
      import("../store/facturationSettings").then(async (m) => {
        const loaded = await m.loadEntrepriseSettingsFromArtisans();
        /* AD-97 · pas d'écrasement d'une modification de l'entreprise pas encore écrite. */
        if (loaded && !m.facturationSavesBusy("entreprise"))
          m.applyFacturationSettings({
            ...m.readFacturationSettingsFromStorage(),
            entreprise: loaded,
          });
      }),
    ),
    task(() => import("../store/prix").then((m) => m.loadPrixCatalogFromArtisans())),
  ];
}

function withCap(p: Promise<void>, ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    void p.finally(() => {
      clearTimeout(t);
      resolve();
    });
  });
}

/**
 * Lance (une seule fois par session) le préchargement complet et renvoie une promesse qui se résout
 * quand tout est chargé OU au plafond. Sans session locale (écran de connexion) : résolue tout de suite.
 */
export function runBootPreload(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (bootPromise) return bootPromise;
  const p = supabase.auth
    .getSession()
    .then(({ data: { session } }) => {
      if (!session?.user) {
        bootPromise = null;
        return;
      }
      const all = Promise.all(essentialTasks()).then(() => undefined);
      scheduleDeferredPreload();
      // Hors ligne : on ne fait pas patienter l'écran de lancement, les caches locaux s'affichent.
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      return withCap(all, BOOT_PRELOAD_MAX_MS);
    })
    .catch(() => {
      bootPromise = null;
    });
  bootPromise = withCap(p, BOOT_PRELOAD_MAX_MS);
  return bootPromise;
}

/** Une fois par session de page : DEFERRED_DELAY_MS après le démarrage, puis au repos du navigateur. */
function scheduleDeferredPreload(): void {
  if (deferredScheduled) return;
  deferredScheduled = true;
  const run = () => {
    void Promise.all(deferredTasks());
  };
  window.setTimeout(() => {
    void task(() => import("../pages/ChantierPage"));
    void task(() => import("../pages/FacturationPage"));
    void task(() => import("../pages/ClientsPage"));
  }, PAGE_CHUNKS_DELAY_MS);
  const idle = (
    window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    }
  ).requestIdleCallback;
  window.setTimeout(() => {
    if (idle) idle(run, { timeout: DEFERRED_IDLE_TIMEOUT_MS });
    else run();
  }, DEFERRED_DELAY_MS);
}

/** Démarrage (main.tsx) : préchargement immédiat, puis à nouveau à la connexion. */
export function startTabPreload(): void {
  if (typeof window === "undefined") return;
  void runBootPreload();
  if (authHooked) return;
  authHooked = true;
  supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_IN" && !bootPromise) {
      // Connexion depuis l'écran d'accueil : on remplit les caches sans attendre (hors du callback auth).
      setTimeout(() => void runBootPreload(), 0);
    }
  });
}
