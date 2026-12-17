/* AD-51 · Nettoyage local à la déconnexion et au changement de compte.
   Beaucoup de réglages et de caches Akno sont stockés dans localStorage SANS identifiant de compte
   (IBAN/SIRET, contacts, clients, notes, chantiers, compteurs de numérotation…). Sans purge, le compte
   suivant sur le même iPhone héritait des données du précédent. */
import { supabase } from "./supabase"
import { unsubscribeDeviceOnSignOut } from "./push"
import { clearIconBadge } from "./iconBadge"

/** Clé (globale) du dernier compte connecté sur cet appareil. */
export const LAST_UID_KEY = "akno-last-uid"

/** Clés d'appareil conservées : elles ne contiennent aucune donnée de compte. */
const KEEP = new Set<string>([LAST_UID_KEY, "akno-welcome-entered"])

/** Clés connues non scopées (documentation + tests). Toute clé « akno… » non conservée est purgée. */
export const UNSCOPED_KEYS = [
  "akno.facturationSettings.v2",
  "akno-user-contacts",
  "akno.client.profiles.v1",
  "akno.client.notes.v1",
  "akno-chantiers",
  "akno-agenda-tasks",
  "akno.prixCatalog.v1",
  "akno.facturation.numerotation.v1",
  "akno.facturation.defaultMentions.v1",
  "akno.agenda.reglages.v1",
  "akno.receptionniste.settings.v1",
  "akno.chantier.reglages.v1",
  "akno.chantier.demo-links.v1",
  "akno.reception-setup.resume",
  "akno_onboarding_phone",
  "akno_onboarding_checkout_session_id",
] as const

function isAknoKey(k: string) {
  return /^akno/i.test(k)
}

function purgeStore(store: Storage | undefined, keepUid?: string) {
  if (!store) return 0
  const doomed: string[] = []
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i)
    if (!k || !isAknoKey(k) || KEEP.has(k)) continue
    // Clés propres à un compte (« …:<uuid> ») : on garde seulement celles du compte qui reste connecté.
    if (keepUid && k.includes(keepUid)) continue
    doomed.push(k)
  }
  for (const k of doomed) store.removeItem(k)
  return doomed.length
}

/** Supprime toutes les données Akno locales (localStorage + sessionStorage). Renvoie le nombre de clés supprimées. */
export function purgeLocalAknoData(keepUid?: string): number {
  let n = 0
  try { n += purgeStore(globalThis.localStorage, keepUid) } catch { /* stockage indisponible */ }
  try { n += purgeStore(globalThis.sessionStorage, keepUid) } catch { /* stockage indisponible */ }
  return n
}

function rememberUid(uid: string) {
  try {
    if (uid) localStorage.setItem(LAST_UID_KEY, uid)
    else localStorage.removeItem(LAST_UID_KEY)
  } catch { /* ignore */ }
}

function lastUid() {
  try { return localStorage.getItem(LAST_UID_KEY) || "" } catch { return "" }
}

/** Déconnexion complète : désinscription push de l'appareil, déconnexion Supabase, purge locale, rechargement. */
export async function signOutAndCleanup(opts: { scope?: "local" | "global"; reload?: boolean } = {}) {
  const { data: { session } } = await supabase.auth.getSession()
  await unsubscribeDeviceOnSignOut(session?.access_token)
  clearIconBadge() // AD-129 · pastille de l'icône à 0 à la déconnexion
  const { error } = await supabase.auth.signOut(opts.scope === "global" ? { scope: "global" } : undefined)
  if (error && opts.scope === "global") return { ok: false as const, error: error.message }
  purgeLocalAknoData()
  rememberUid("")
  if (opts.reload !== false && typeof window !== "undefined") window.location.replace("/")
  return { ok: true as const }
}

/** Branché une fois dans main.tsx : purge sur SIGNED_OUT (session expirée, déconnexion d'un autre appareil)
    et quand un autre compte se connecte sur le même appareil. */
export function installSessionCleanup(reload: () => void = () => window.location.replace("/")) {
  void supabase.auth.getSession().then(({ data: { session } }) => {
    const uid = session?.user?.id || ""
    const prev = lastUid()
    if (uid && prev && prev !== uid) {
      clearIconBadge() // AD-129 · autre compte : pastille de l'ancien compte effacée
      purgeLocalAknoData(uid)
      rememberUid(uid)
      reload()
      return
    }
    if (uid) rememberUid(uid)
  })
  const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") {
      clearIconBadge() // AD-129
      void unsubscribeDeviceOnSignOut()
      const had = lastUid()
      purgeLocalAknoData()
      rememberUid("")
      if (had) reload()
      return
    }
    const uid = session?.user?.id || ""
    if (!uid) return
    const prev = lastUid()
    if (prev && prev !== uid) {
      clearIconBadge() // AD-129
      purgeLocalAknoData(uid)
      rememberUid(uid)
      reload()
      return
    }
    if (!prev) rememberUid(uid)
  })
  return () => subscription.unsubscribe()
}
