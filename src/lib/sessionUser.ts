/* AD-56 · Utilisateur de la session Supabase lu de façon SYNCHRONE (localStorage), sans réseau.
   Sert uniquement à afficher tout de suite les données en cache du bon compte au premier rendu.
   Les requêtes, elles, restent authentifiées par supabase-js. */

export type SessionUserPeek = {
  id: string;
  email: string;
  metadata: Record<string, unknown>;
};

const AUTH_KEY_RE = /^sb-.+-auth-token$/;

type RawUser = { id?: unknown; email?: unknown; user_metadata?: unknown };

export function peekSessionUser(): SessionUserPeek | null {
  try {
    const store = globalThis.localStorage;
    if (!store) return null;
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (!k || !AUTH_KEY_RE.test(k)) continue;
      const raw = store.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { user?: RawUser; currentSession?: { user?: RawUser } };
      const user = parsed?.user ?? parsed?.currentSession?.user;
      if (user && typeof user.id === "string" && user.id) {
        return {
          id: user.id,
          email: typeof user.email === "string" ? user.email : "",
          metadata:
            user.user_metadata && typeof user.user_metadata === "object"
              ? (user.user_metadata as Record<string, unknown>)
              : {},
        };
      }
    }
  } catch {
    /* stockage indisponible ou JSON invalide */
  }
  return null;
}

/** AD-74 · Session Supabase complète stockée en local (lecture synchrone, sans réseau), ou null.
    Sert uniquement au premier rendu optimiste de l'app ; supabase-js la confirme (ou l'invalide) ensuite. */
export function peekStoredSession<T = unknown>(): T | null {
  try {
    const store = globalThis.localStorage;
    if (!store) return null;
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (!k || !AUTH_KEY_RE.test(k)) continue;
      const raw = store.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as {
        access_token?: unknown;
        refresh_token?: unknown;
        user?: RawUser;
      } | null;
      if (
        parsed &&
        typeof parsed.access_token === "string" &&
        typeof parsed.refresh_token === "string" &&
        parsed.refresh_token &&
        parsed.user &&
        typeof parsed.user.id === "string" &&
        parsed.user.id
      ) {
        return parsed as T;
      }
    }
  } catch {
    /* stockage indisponible ou JSON invalide */
  }
  return null;
}

export function peekSessionUserId(): string {
  return peekSessionUser()?.id ?? "";
}
