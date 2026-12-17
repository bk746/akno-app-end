/* AD-129 · Pastille de l'icône (écran d'accueil iPhone) = total des pastilles rouges de la barre d'onglets
   du compte connecté (AD-125). Avant, seule la dernière notification APNs posait ce chiffre (ancien calcul
   serveur), et rien ne l'effaçait à la déconnexion ni au changement de compte : l'icône gardait « 4 » d'un
   ancien compte.
   - Le total vient de src/components/TabBar/tabBadges.ts (événement TAB_BADGES_EVENT), sans recalcul ici :
     même logique, mêmes règles « vu » (localStorage) et Réception verrouillée (Lite).
   - Remis à jour à l'ouverture, au retour au premier plan, et à chaque changement des pastilles.
   - 0 à la déconnexion, au changement de compte et sur l'écran de connexion.
   Natif uniquement (Capacitor.isNativePlatform) : rien sur le web / la PWA. Ne lève jamais d'erreur
   (plugin absent d'une ancienne version native, autorisation refusée…). */

import { Capacitor } from "@capacitor/core";
import { supabase } from "./supabase";
import { peekSessionUserId } from "./sessionUser";

/** Émis par useTabBadges à chaque calcul des pastilles : detail = { uid, total }. */
export const TAB_BADGES_EVENT = "akno:tab-badges";

export type TabBadgesDetail = { uid: string | null; total: number };

let installed = false;
/** Dernier total connu pour le compte connecté (null : pas encore calculé). */
let lastTotal: number | null = null;
let lastUid: string | null = null;
/** Dernière valeur envoyée au plugin (évite les écritures inutiles). */
let applied: number | null = null;
let queue: Promise<void> = Promise.resolve();

async function writeBadge(count: number): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  if (applied === count) return;
  try {
    if (!Capacitor.isPluginAvailable("Badge")) return; // ancienne version native sans le plugin
    const { Badge } = await import("@capawesome/capacitor-badge");
    if (count > 0) {
      // Autorisation « pastilles » d'iOS : on ne la demande jamais ici (pas de fenêtre surprise), on respecte le choix.
      const perm = await Badge.checkPermissions().catch(() => null);
      if (perm && perm.display === "denied") return;
    }
    await Badge.set({ count });
    applied = count;
  } catch {
    /* plugin indisponible ou autorisation refusée : la pastille reste telle quelle */
  }
}

function setBadge(count: number) {
  const n = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  queue = queue.then(() => writeBadge(n));
}

/** Remet la pastille à la valeur connue, ou à 0 si personne n'est connecté. */
function syncNow() {
  const uid = peekSessionUserId();
  if (!uid) {
    lastUid = null;
    lastTotal = null;
    setBadge(0);
    return;
  }
  if (uid !== lastUid) {
    // Autre compte : on efface tout de suite la pastille de l'ancien, puis on attend le calcul du nouveau.
    lastUid = uid;
    lastTotal = null;
    setBadge(0);
    return;
  }
  if (lastTotal !== null) {
    applied = null; // une notification a pu changer la pastille pendant que l'app était fermée : on réécrit
    setBadge(lastTotal);
  }
}

/** Efface la pastille de l'icône (déconnexion). Ne lève jamais d'erreur. */
export function clearIconBadge(): void {
  if (!Capacitor.isNativePlatform()) return;
  lastUid = null;
  lastTotal = null;
  applied = null; // force l'écriture même si on croyait être déjà à 0
  setBadge(0);
}

export function installIconBadge(): void {
  if (installed || !Capacitor.isNativePlatform()) return;
  installed = true;

  window.addEventListener(TAB_BADGES_EVENT, (e) => {
    const detail = (e as CustomEvent<TabBadgesDetail>).detail;
    if (!detail) return;
    const uid = peekSessionUserId();
    if (!uid || !detail.uid) {
      lastUid = null;
      lastTotal = null;
      setBadge(0);
      return;
    }
    if (detail.uid !== uid) return; // calcul d'un ancien compte
    lastUid = uid;
    lastTotal = Math.max(0, Math.floor(detail.total || 0));
    setBadge(lastTotal);
  });

  // Ouverture : pas de compte connecté → 0 ; sinon on attend le premier calcul des pastilles.
  // (lastUid est vide au démarrage : la pastille laissée par la dernière notification est effacée tout de suite.)
  syncNow();

  const onForeground = () => {
    if (document.visibilityState === "visible") syncNow();
  };
  document.addEventListener("visibilitychange", onForeground);
  window.addEventListener("focus", onForeground);
  void import("@capacitor/app")
    .then(({ App }) => App.addListener("appStateChange", ({ isActive }) => { if (isActive) syncNow(); }))
    .catch(() => undefined);

  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") {
      clearIconBadge();
      return;
    }
    if (!session?.user) return;
    // setTimeout : onAuthStateChange ne doit pas être bloqué, et la session est alors écrite dans localStorage.
    window.setTimeout(syncNow, 0);
  });
}
