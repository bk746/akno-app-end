import { useCallback, useEffect, useState } from "react";
import { getAuthUser, supabase } from "../lib/supabase";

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
  const aid = await artisanId();
  if (!aid) return [];
  const { data, error } = await supabase
    .from("employes")
    .select(
      "id, first_name, last_name, role, phone, email, access_role, hired_on",
    )
    .eq("artisan_id", aid)
    .order("first_name", { ascending: true });
  if (error) {
    console.warn("[team] fetch", error.message);
    return [];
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

export function useTeam() {
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [ready, setReady] = useState(false);

  const reloadMembers = useCallback(async () => {
    const remote = await fetchTeamFromSupabase();
    setMembers(remote);
    setReady(true);
    return remote;
  }, []);

  useEffect(() => {
    void reloadMembers();
  }, [reloadMembers]);

  const createMember = useCallback(async (draft: TeamMemberDraft) => {
    const r = await createEmploye(draft);
    if (r.ok) {
      setMembers((prev) =>
        [...prev, r.member].sort((a, b) =>
          memberFullName(a).localeCompare(memberFullName(b), "fr", {
            sensitivity: "base",
          }),
        ),
      );
    }
    return r;
  }, []);

  const updateMember = useCallback(async (id: string, draft: TeamMemberDraft) => {
    const r = await updateEmploye(id, draft);
    if (r.ok) {
      setMembers((prev) =>
        prev
          .map((m) => (m.id === id ? r.member : m))
          .sort((a, b) =>
            memberFullName(a).localeCompare(memberFullName(b), "fr", {
              sensitivity: "base",
            }),
          ),
      );
    }
    return r;
  }, []);

  const removeMember = useCallback(async (id: string) => {
    const r = await deleteEmploye(id);
    if (r.ok) setMembers((prev) => prev.filter((m) => m.id !== id));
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