import { useCallback, useEffect, useSyncExternalStore } from "react";
import { getAuthUser, supabase } from "../lib/supabase";
import { peekSessionUserId } from "../lib/sessionUser";

export type ContractType = "CDI" | "CDD" | "Apprenti" | "Intérim";

export type TeamMember = {
  id: string;
  firstName: string;
  lastName: string;
  role: string;
  phone: string;
  email: string;
  hireDate: string;
  contractType: ContractType;
  hourlyRate: string;
  skills: string[];
  color: string;
  notes: string;
};

export type TeamMemberDraft = Omit<TeamMember, "id">;

/* access_role = niveau d'accès à l'app (ouvrier / chef / admin, contrainte
   employes_access_role_check), pas le poste. Le poste va dans la colonne role.
   On n'écrit jamais access_role ici : NULL à la création, et une modification
   de fiche ne doit pas écraser un accès déjà accordé. */

function mapEmployeRow(row: Record<string, unknown>): TeamMember {
  const first = String(row.first_name ?? "").trim();
  const last = String(row.last_name ?? "").trim();
  const poste = String(row.role ?? "").trim();
  return {
    id: String(row.id),
    firstName: first || "—",
    lastName: last,
    role: poste || String(row.access_role ?? "Employé").trim(),
    phone: String(row.phone ?? "").trim(),
    email: String(row.email ?? "").trim(),
    hireDate: String(row.hired_on ?? "").trim().slice(0, 10),
    contractType: "CDI",
    hourlyRate: "",
    skills: [],
    color: "#007AFF",
    notes: "",
  };
}

function employePayload(draft: TeamMemberDraft) {
  const poste = draft.role.trim();
  return {
    first_name: draft.firstName.trim(),
    last_name: draft.lastName.trim(),
    role: poste || null,
    phone: draft.phone.trim() || null,
    email: draft.email.trim() || null,
    hired_on: draft.hireDate.trim() || null,
  };
}

async function artisanId(): Promise<string | null> {
  const user = await getAuthUser();
  return user?.id ?? null;
}

export async function fetchTeamFromSupabase(): Promise<TeamMember[]> {
  return (await fetchTeamRows()) ?? [];
}

/** null = lecture impossible (réseau, session) : on garde alors la liste déjà connue. */
async function fetchTeamRows(): Promise<TeamMember[] | null> {
  const aid = await artisanId();
  if (!aid) return null;
  const { data, error } = await supabase
    .from("employes")
    .select(
      "id, first_name, last_name, role, phone, email, access_role, hired_on",
    )
    .eq("artisan_id", aid)
    .order("first_name", { ascending: true });
  if (error) {
    console.warn("[team] fetch", error.message);
    return null;
  }
  return (data ?? []).map((r) => mapEmployeRow(r as Record<string, unknown>));
}

export type EmployeMutationResult =
  | { ok: true; member: TeamMember }
  | { ok: false; error: string };

export async function createEmploye(
  draft: TeamMemberDraft,
): Promise<EmployeMutationResult> {
  const aid = await artisanId();
  if (!aid) return { ok: false, error: "Non connecté." };
  const { data, error } = await supabase
    .from("employes")
    .insert({ artisan_id: aid, ...employePayload(draft) })
    .select(
      "id, first_name, last_name, role, phone, email, access_role, hired_on",
    )
    .maybeSingle();
  if (error || !data) {
    return {
      ok: false,
      error: error?.message || "Création impossible.",
    };
  }
  return { ok: true, member: mapEmployeRow(data as Record<string, unknown>) };
}

export async function updateEmploye(
  id: string,
  draft: TeamMemberDraft,
): Promise<EmployeMutationResult> {
  const aid = await artisanId();
  if (!aid) return { ok: false, error: "Non connecté." };
  const { data, error } = await supabase
    .from("employes")
    .update(employePayload(draft))
    .eq("id", id)
    .eq("artisan_id", aid)
    .select(
      "id, first_name, last_name, role, phone, email, access_role, hired_on",
    )
    .maybeSingle();
  if (error || !data) {
    return {
      ok: false,
      error: error?.message || "Mise à jour impossible.",
    };
  }
  return { ok: true, member: mapEmployeRow(data as Record<string, unknown>) };
}

export async function deleteEmploye(id: string): Promise<{ ok: boolean; error?: string }> {
  const aid = await artisanId();
  if (!aid) return { ok: false, error: "Non connecté." };
  const { error } = await supabase
    .from("employes")
    .delete()
    .eq("id", id)
    .eq("artisan_id", aid);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/* ── AD-96 · Équipe partagée en cache ──
   Avant : chaque useTeam() (vue Équipe, chaque carte de RDV du mois/semaine, formulaires…) relançait sa
   propre lecture Supabase et partait d'une liste vide : en passant sur Équipe, on voyait « Aucun membre
   d'équipe » ~2 s puis la carte apparaissait d'un coup. Maintenant : une seule liste en mémoire (et en
   localStorage par compte) affichée tout de suite, une seule lecture réseau à la fois, rafraîchie au plus
   toutes les 30 s, et « ready » ne passe à vrai qu'une fois la liste réellement connue. */
type TeamState = { uid: string; members: TeamMember[]; ready: boolean };

const TEAM_CACHE_PREFIX = "akno.team.cache.v1:";
const TEAM_REFRESH_MS = 30_000;
const EMPTY_STATE: TeamState = { uid: "", members: [], ready: false };

let teamState: TeamState = EMPTY_STATE;
let teamFetchedAt = 0;
let teamInflight: Promise<TeamMember[] | null> | null = null;
const teamListeners = new Set<() => void>();

function sortMembers(list: TeamMember[]): TeamMember[] {
  return [...list].sort((a, b) =>
    memberFullName(a).localeCompare(memberFullName(b), "fr", {
      sensitivity: "base",
    }),
  );
}

function readTeamCache(uid: string): TeamMember[] | null {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(TEAM_CACHE_PREFIX + uid);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as TeamMember[]) : null;
  } catch {
    return null;
  }
}

function writeTeamCache(uid: string, members: TeamMember[]): void {
  if (!uid) return;
  try {
    localStorage.setItem(TEAM_CACHE_PREFIX + uid, JSON.stringify(members));
  } catch {
    /* quota */
  }
}

function setTeamState(next: TeamState): void {
  teamState = next;
  if (next.ready) writeTeamCache(next.uid, next.members);
  for (const l of teamListeners) l();
}

/** État courant pour le compte connecté (hydraté depuis le cache local au premier appel). */
function getTeamState(): TeamState {
  const uid = peekSessionUserId();
  if (teamState.uid !== uid) {
    const cached = readTeamCache(uid);
    teamState = cached
      ? { uid, members: cached, ready: true }
      : { uid, members: [], ready: false };
    teamFetchedAt = 0;
  }
  return teamState;
}

function subscribeTeam(listener: () => void): () => void {
  teamListeners.add(listener);
  return () => {
    teamListeners.delete(listener);
  };
}

/** Recharge l'équipe (une seule requête à la fois). force = ignorer le délai de 30 s. */
export function refreshTeam(force = false): Promise<TeamMember[] | null> {
  const state = getTeamState();
  if (teamInflight) return teamInflight;
  if (!force && state.ready && Date.now() - teamFetchedAt < TEAM_REFRESH_MS) {
    return Promise.resolve(state.members);
  }
  const uid = state.uid;
  teamInflight = fetchTeamRows()
    .then((remote) => {
      if (remote && getTeamState().uid === uid) {
        teamFetchedAt = Date.now();
        setTeamState({ uid, members: sortMembers(remote), ready: true });
      }
      return remote;
    })
    .finally(() => {
      teamInflight = null;
    });
  return teamInflight;
}

/** À appeler à l'ouverture de l'Agenda : la vue Équipe s'affiche ensuite sans attente. */
export function prefetchTeam(): void {
  void refreshTeam();
}

export function useTeam() {
  const state = useSyncExternalStore(subscribeTeam, getTeamState, getTeamState);
  const members = state.members;
  const ready = state.ready;

  useEffect(() => {
    void refreshTeam();
  }, []);

  const reloadMembers = useCallback(async () => {
    const remote = await refreshTeam(true);
    return remote ?? getTeamState().members;
  }, []);

  const createMember = useCallback(async (draft: TeamMemberDraft) => {
    const r = await createEmploye(draft);
    if (r.ok) {
      const cur = getTeamState();
      setTeamState({
        uid: cur.uid,
        members: sortMembers([...cur.members.filter((m) => m.id !== r.member.id), r.member]),
        ready: true,
      });
    }
    return r;
  }, []);

  const updateMember = useCallback(async (id: string, draft: TeamMemberDraft) => {
    const r = await updateEmploye(id, draft);
    if (r.ok) {
      const cur = getTeamState();
      setTeamState({
        uid: cur.uid,
        members: sortMembers(cur.members.map((m) => (m.id === id ? r.member : m))),
        ready: true,
      });
    }
    return r;
  }, []);

  const removeMember = useCallback(async (id: string) => {
    const r = await deleteEmploye(id);
    if (r.ok) {
      const cur = getTeamState();
      setTeamState({
        uid: cur.uid,
        members: cur.members.filter((m) => m.id !== id),
        ready: true,
      });
    }
    return r;
  }, []);

  return {
    members,
    ready,
    reloadMembers,
    createMember,
    updateMember,
    removeMember,
  };
}

export function memberFullName(m: Pick<TeamMember, "firstName" | "lastName">) {
  return `${m.firstName} ${m.lastName}`.trim();
}

export function memberInitials(m: Pick<TeamMember, "firstName" | "lastName">) {
  const a = m.firstName.trim().charAt(0);
  const b = m.lastName.trim().charAt(0);
  return `${a}${b}`.toUpperCase() || "?";
}