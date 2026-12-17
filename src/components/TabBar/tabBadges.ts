import { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { peekSessionUserId } from "../../lib/sessionUser";
import type { TabId } from "./TabBar";
import { TAB_BADGES_EVENT, type TabBadgesDetail } from "../../lib/iconBadge";

/* Pastilles rouges de la barre d'onglets (style Messagerie iOS) :
   - Réception : appels encore « à rappeler » (même règle que la liste Réception : rappel_souhaite = true
     ou statut = a_rappeler), hors notes rapides. Reste affiché tant qu'ils ne sont pas marqués rappelés.
   - Agenda / Chantier / Facturation : éléments nouveaux depuis la dernière ouverture de l'onglet
     (RDV créés, chantiers créés, devis signés). L'horodatage « vu » est mémorisé par compte dans localStorage. */

export type TabBadgeCounts = Partial<Record<TabId, number>>;

/* AD-129 · total des pastilles affichées (Réception + Agenda + Chantier + Facturation), envoyé à la pastille
   de l'icône de l'écran d'accueil (src/lib/iconBadge.ts). Aucun effet sur l'affichage de la barre. */
function publishTabBadges(uid: string | null, counts: TabBadgeCounts) {
  const total = uid
    ? (counts.reception ?? 0) + (counts.agenda ?? 0) + (counts.chantier ?? 0) + (counts.devis ?? 0)
    : 0;
  const detail: TabBadgesDetail = { uid, total };
  window.dispatchEvent(new CustomEvent<TabBadgesDetail>(TAB_BADGES_EVENT, { detail }));
}

type SeenTab = "agenda" | "chantier" | "devis";
const SEEN_TABS: readonly SeenTab[] = ["agenda", "chantier", "devis"];
const REFRESH_MS = 60_000;
const REALTIME_DEBOUNCE_MS = 400;

const seenKey = (uid: string, tab: SeenTab) => `akno:tab-badge-seen:${uid}:${tab}`;

function readSeen(uid: string, tab: SeenTab): number | null {
  try {
    const raw = localStorage.getItem(seenKey(uid, tab));
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

function writeSeen(uid: string, tab: SeenTab, at: number) {
  try {
    localStorage.setItem(seenKey(uid, tab), String(at));
  } catch {
    /* stockage indisponible : la pastille reste en mémoire */
  }
}

const after = (iso: string | null | undefined, since: number) => {
  if (!iso) return false;
  const t = Date.parse(iso);
  return Number.isFinite(t) && t > since;
};

function isSignedStatut(statut: string | null | undefined): boolean {
  const s = (statut ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
  return s === "val" || s === "accepte";
}

type SignedRow = {
  id: string;
  statut: string | null;
  signe_le: string | null;
  repondu_le: string | null;
};

async function countRecallCalls(uid: string): Promise<number | null> {
  const { data, error } = await supabase
    .from("calls")
    .select("statut, rappel_souhaite, source")
    .eq("artisan_id", uid)
    .or("rappel_souhaite.eq.true,statut.eq.a_rappeler");
  if (error || !Array.isArray(data)) return null;
  return (data as { statut: string | null; rappel_souhaite: boolean | null; source: string | null }[]).filter(
    (r) =>
      (r.source ?? "").toLowerCase() !== "note" &&
      (r.rappel_souhaite === true || (r.statut ?? "").toLowerCase() === "a_rappeler"),
  ).length;
}

async function countNewAppointments(uid: string, since: number): Promise<number | null> {
  const { count, error } = await supabase
    .from("appointments")
    .select("id", { count: "exact", head: true })
    .eq("artisan_id", uid)
    .neq("status", "annule")
    .gt("created_at", new Date(since).toISOString());
  return error ? null : (count ?? 0);
}

async function countNewChantiers(uid: string, since: number): Promise<number | null> {
  const { count, error } = await supabase
    .from("chantiers")
    .select("id", { count: "exact", head: true })
    .eq("artisan_id", uid)
    .gt("created_at", new Date(since).toISOString());
  return error ? null : (count ?? 0);
}

async function fetchSignedDevis(uid: string): Promise<SignedRow[] | null> {
  const { data, error } = await supabase
    .from("devis")
    .select("id, statut, signe_le, repondu_le")
    .eq("artisan_id", uid)
    .or("statut.in.(val,accepte),signe_le.not.is.null");
  if (error || !Array.isArray(data)) return null;
  return (data as SignedRow[]).filter((r) => r.signe_le || isSignedStatut(r.statut));
}

export function useTabBadges(active: TabId, receptionLocked: boolean): TabBadgeCounts {
  const [counts, setCounts] = useState<TabBadgeCounts>({});
  const activeRef = useRef(active);
  activeRef.current = active;
  const lockedRef = useRef(receptionLocked);
  lockedRef.current = receptionLocked;
  const refreshRef = useRef<() => void>(() => {});
  /* Devis signés sur place (statut « val » sans signe_le ni repondu_le) : date de signature inconnue en base,
     on retient la première fois qu'on les voit signés. */
  const undatedSignedRef = useRef(new Map<string, number>());
  const undatedPrimedRef = useRef(false);

  useEffect(() => {
    let disposed = false;
    let timer: number | undefined;
    let running = false;
    let again = false;

    const refresh = async () => {
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        const uid = peekSessionUserId();
        if (!uid) {
          if (!disposed) {
            setCounts({});
            publishTabBadges(null, {});
          }
          return;
        }
        const now = Date.now();
        const seen: Record<SeenTab, number> = { agenda: 0, chantier: 0, devis: 0 };
        for (const tab of SEEN_TABS) {
          let s = readSeen(uid, tab);
          // Premier lancement : on part de maintenant (pas d'historique affiché).
          if (s === null) {
            s = now;
            writeSeen(uid, tab, s);
          }
          // Onglet ouvert : tout ce qui est arrivé est considéré comme vu.
          if (activeRef.current === tab) {
            s = now;
            writeSeen(uid, tab, s);
          }
          seen[tab] = s;
        }
        const [recall, rdvs, chantiers, signed] = await Promise.all([
          lockedRef.current ? Promise.resolve(0) : countRecallCalls(uid),
          countNewAppointments(uid, seen.agenda),
          countNewChantiers(uid, seen.chantier),
          fetchSignedDevis(uid),
        ]);
        if (disposed || peekSessionUserId() !== uid) return;

        let devisCount: number | null = null;
        if (signed) {
          const undated = undatedSignedRef.current;
          const present = new Set<string>();
          let n = 0;
          for (const r of signed) {
            const at = r.signe_le ?? r.repondu_le;
            if (at) {
              if (after(at, seen.devis)) n++;
              continue;
            }
            present.add(r.id);
            if (!undated.has(r.id)) {
              // Déjà signé avant le premier chargement : pas une nouveauté.
              undated.set(r.id, undatedPrimedRef.current ? Date.now() : 0);
            }
            if ((undated.get(r.id) ?? 0) > seen.devis) n++;
          }
          for (const id of [...undated.keys()]) if (!present.has(id)) undated.delete(id);
          undatedPrimedRef.current = true;
          devisCount = activeRef.current === "devis" ? 0 : n;
        }

        setCounts((prev) => {
          const next: TabBadgeCounts = {
            reception: lockedRef.current ? 0 : (recall ?? prev.reception ?? 0),
            agenda: activeRef.current === "agenda" ? 0 : (rdvs ?? prev.agenda ?? 0),
            chantier: activeRef.current === "chantier" ? 0 : (chantiers ?? prev.chantier ?? 0),
            devis: activeRef.current === "devis" ? 0 : (devisCount ?? prev.devis ?? 0),
          };
          publishTabBadges(uid, next);
          return next;
        });
      } finally {
        running = false;
        if (again && !disposed) {
          again = false;
          void refresh();
        }
      }
    };

    const schedule = (delay = REALTIME_DEBOUNCE_MS) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void refresh(), delay);
    };
    refreshRef.current = () => schedule(0);

    void refresh();
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") schedule(0);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    // Temps réel Supabase : nouvel appel / appel marqué rappelé, RDV, chantier, devis signé.
    const channel = supabase.channel("tab-badges");
    for (const table of ["calls", "appointments", "chantiers", "devis"]) {
      channel.on("postgres_changes", { event: "*", schema: "public", table }, () => schedule());
    }
    channel.subscribe();
    const { data: authSub } = supabase.auth.onAuthStateChange(() => schedule(0));

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      void supabase.removeChannel(channel);
      authSub.subscription.unsubscribe();
    };
  }, []);

  // Changement d'onglet (ou déverrouillage) : l'onglet ouvert passe à 0 tout de suite, puis on recalcule.
  useEffect(() => {
    const uid = peekSessionUserId();
    if (uid && (SEEN_TABS as readonly string[]).includes(active)) {
      writeSeen(uid, active as SeenTab, Date.now());
    }
    setCounts((prev) => {
      const next =
        (SEEN_TABS as readonly string[]).includes(active) && prev[active]
          ? { ...prev, [active]: 0 }
          : prev;
      if (next !== prev) publishTabBadges(peekSessionUserId(), next);
      return next;
    });
    refreshRef.current();
  }, [active, receptionLocked]);

  // L'onglet quitté : on fige « vu » à l'instant où on le quitte.
  const prevActiveRef = useRef(active);
  useEffect(() => {
    const prev = prevActiveRef.current;
    prevActiveRef.current = active;
    const uid = peekSessionUserId();
    if (uid && prev !== active && (SEEN_TABS as readonly string[]).includes(prev)) {
      writeSeen(uid, prev as SeenTab, Date.now());
    }
  }, [active]);

  return counts;
}

export function tabBadgeLabel(tab: TabId, label: string, count: number): string {
  if (count <= 0) return label;
  const one = count === 1;
  switch (tab) {
    case "reception":
      return `${label}, ${count} ${one ? "appel" : "appels"} à rappeler`;
    case "agenda":
      return `${label}, ${count} ${one ? "nouveau rendez-vous" : "nouveaux rendez-vous"}`;
    case "chantier":
      return `${label}, ${count} ${one ? "nouveau chantier" : "nouveaux chantiers"}`;
    case "devis":
      return `${label}, ${count} ${one ? "devis signé" : "devis signés"}`;
    default:
      return label;
  }
}
