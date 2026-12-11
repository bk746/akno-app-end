/* AD-56 · Préchargement au démarrage (temps libre du navigateur) : identité, appels, RDV, chunks
   Chantier/Facturation et leurs données. Au premier passage sur chaque onglet, tout est déjà en cache
   mémoire → affichage immédiat, puis revalidation silencieuse. Lecture seule (SELECT), aucune écriture. */
import { supabase } from "./supabase";

let started = false;

function whenIdle(fn: () => void, timeout = 1500): void {
  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof w.requestIdleCallback === "function") w.requestIdleCallback(fn, { timeout });
  else setTimeout(fn, 300);
}

export function startTabPreload(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  void supabase.auth.getSession().then(({ data: { session } }) => {
    if (!session?.user) {
      started = false;
      return;
    }
    // Identité (Compte + avatar de la barre d'onglets) : tout de suite.
    void import("./artisanIdentity").then((m) => m.refreshArtisanIdentity());
    whenIdle(() => {
      void import("../store/calls").then((m) => m.fetchCalls([]));
      void import("../store/agenda").then((m) => m.reloadAgendaAppointments());
      void import("../pages/ChantierPage");
      void import("../pages/FacturationPage");
      void import("../store/factures").then((m) => m.ensureFacturesLoaded());
      void import("../store/relances").then((m) => m.fetchRelancesForArtisan());
      // AD-58 · réglages Réceptionniste + Entreprise : lecture seule, gardés en cache pour une ouverture sans saut.
      void import("../store/reception").then((m) => m.loadReception());
      void import("../store/facturationSettings").then(async (m) => {
        const loaded = await m.loadEntrepriseSettingsFromArtisans();
        if (loaded) m.applyFacturationSettings({ ...m.readFacturationSettingsFromStorage(), entreprise: loaded });
      });
    });
  });
}
