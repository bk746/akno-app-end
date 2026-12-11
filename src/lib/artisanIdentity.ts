/* AD-56 · Identité de l'artisan (prénom + entreprise) disponible dès le premier rendu.
   Ordre : cache mémoire → localStorage (clé par compte, purgée à la déconnexion) → user_metadata de
   la session déjà en mémoire. Puis revalidation en arrière-plan (artisans), sans jamais afficher « ? ». */
import { useEffect, useState } from "react";
import { supabase } from "./supabase";
import { peekSessionUser } from "./sessionUser";

export type ArtisanIdentity = {
  prenom: string;
  entreprise: string;
  /** true si la valeur vient de la base (cache compris) ; false = simple repli user_metadata. */
  fromDb: boolean;
};

export type ArtisanIdentitySnapshot = {
  uid: string;
  email: string;
  identity: ArtisanIdentity | null;
};

const storageKey = (uid: string) => `akno-identity-v1:${uid}`;

let mem: { uid: string; identity: ArtisanIdentity } | null = null;
let inflight: Promise<void> | null = null;
const subs = new Set<() => void>();

function readStored(uid: string): ArtisanIdentity | null {
  try {
    const raw = globalThis.localStorage?.getItem(storageKey(uid));
    if (!raw) return null;
    const p = JSON.parse(raw) as { prenom?: unknown; entreprise?: unknown };
    return {
      prenom: typeof p.prenom === "string" ? p.prenom : "",
      entreprise: typeof p.entreprise === "string" ? p.entreprise : "",
      fromDb: true,
    };
  } catch {
    return null;
  }
}

export function identityFromMetadata(meta: Record<string, unknown>): ArtisanIdentity | null {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const prenom =
    str(meta.prenom) || str(meta.first_name) || str(meta.full_name).split(/\s+/)[0] || "";
  const entreprise =
    str(meta.entreprise_nom) || str(meta.nom_entreprise) || str(meta.entreprise);
  if (!prenom && !entreprise) return null;
  return { prenom, entreprise, fromDb: false };
}

/** Lecture synchrone, sans réseau. */
export function peekArtisanIdentity(): ArtisanIdentitySnapshot {
  const user = peekSessionUser();
  if (!user) return { uid: "", email: "", identity: mem?.identity ?? null };
  if (mem && mem.uid === user.id) {
    return { uid: user.id, email: user.email, identity: mem.identity };
  }
  const stored = readStored(user.id);
  if (stored) {
    mem = { uid: user.id, identity: stored };
    return { uid: user.id, email: user.email, identity: stored };
  }
  return { uid: user.id, email: user.email, identity: identityFromMetadata(user.metadata) };
}

export function artisanEntrepriseFromRow(row: {
  entreprise_nom?: string | null;
  nom_entreprise?: string | null;
}): string {
  return (row.entreprise_nom || row.nom_entreprise || "").trim();
}

/** Revalide depuis la table artisans (getSession = local, pas d'aller-retour /auth/v1/user). */
export function refreshArtisanIdentity(): Promise<void> {
  if (inflight) return inflight;
  inflight = (async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const uid = session?.user?.id;
    if (!uid) return;
    const { data, error } = await supabase
      .from("artisans")
      .select("prenom, nom_entreprise, entreprise_nom")
      .eq("id", uid)
      .maybeSingle();
    if (error) return;
    const row = (data ?? {}) as {
      prenom?: string | null;
      entreprise_nom?: string | null;
      nom_entreprise?: string | null;
    };
    const identity: ArtisanIdentity = {
      prenom: (row.prenom ?? "").trim(),
      entreprise: artisanEntrepriseFromRow(row),
      fromDb: true,
    };
    mem = { uid, identity };
    try {
      globalThis.localStorage?.setItem(
        storageKey(uid),
        JSON.stringify({ prenom: identity.prenom, entreprise: identity.entreprise }),
      );
    } catch {
      /* quota / mode privé */
    }
    subs.forEach((f) => f());
  })()
    .catch(() => {})
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

if (typeof window !== "undefined") {
  supabase.auth.onAuthStateChange((_e, session) => {
    if (!session || (mem && mem.uid !== session.user.id)) {
      mem = null;
      subs.forEach((f) => f());
    }
  });
  addEventListener("akno-refresh", () => {
    void refreshArtisanIdentity();
  });
}

/** Identité affichable immédiatement + revalidation silencieuse au montage. */
export function useArtisanIdentity(): ArtisanIdentitySnapshot {
  const [snap, setSnap] = useState(peekArtisanIdentity);
  useEffect(() => {
    const f = () =>
      setSnap((prev) => {
        const next = peekArtisanIdentity();
        return next.uid ? next : { ...next, uid: prev.uid, email: prev.email };
      });
    subs.add(f);
    void refreshArtisanIdentity();
    // Repli rare (stockage indisponible) : identifiant de session lu via supabase-js (local).
    void supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session?.user) return;
      setSnap((prev) =>
        prev.uid ? prev : { ...prev, uid: session.user.id, email: session.user.email ?? "" },
      );
    });
    return () => {
      subs.delete(f);
    };
  }, []);
  return snap;
}
