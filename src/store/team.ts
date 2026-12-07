import { useCallback, useEffect, useState } from "react";
import { getAuthUser, supabase } from "../lib/supabase";

const STORAGE_KEY = "akno-team-members";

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

function isLegacyDemoMember(id: string): boolean {
  return id.startsWith("demo-");
}

function readLocalMembers(): TeamMember[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as TeamMember[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((m) => !isLegacyDemoMember(m.id));
  } catch {
    return [];
  }
}

function writeStorage(members: TeamMember[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(members));
  } catch {
    /* quota / private mode */
  }
}

function mapEmployeRow(row: Record<string, unknown>): TeamMember {
  const first = String(row.first_name ?? "").trim();
  const last = String(row.last_name ?? "").trim();
  return {
    id: String(row.id),
    firstName: first || "—",
    lastName: last,
    role: String(row.access_role ?? row.role ?? "Employé"),
    phone: String(row.phone ?? "").trim(),
    email: String(row.email ?? "").trim(),
    hireDate: "",
    contractType: "CDI",
    hourlyRate: "",
    skills: [],
    color: "#007AFF",
    notes: "",
  };
}

async function fetchTeamFromSupabase(): Promise<TeamMember[]> {
  const user = await getAuthUser();
  if (!user) return [];
  const { data, error } = await supabase
    .from("employes")
    .select("id, first_name, last_name, phone, email, access_role")
    .eq("artisan_id", user.id)
    .order("first_name", { ascending: true });
  if (error) {
    console.warn("[team] fetch", error.message);
    return [];
  }
  return (data ?? []).map((r) => mapEmployeRow(r as Record<string, unknown>));
}

export function useTeam() {
  const [members, setMembers] = useState<TeamMember[]>([]);

  useEffect(() => {
    let active = true;
    void fetchTeamFromSupabase().then((remote) => {
      if (!active) return;
      if (remote.length > 0) {
        setMembers(remote);
        return;
      }
      setMembers(readLocalMembers());
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (members.length > 0) writeStorage(members);
  }, [members]);

  const addMember = useCallback((draft: TeamMemberDraft) => {
    const next: TeamMember = {
      ...draft,
      id:
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `team-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    };
    setMembers((prev) => [...prev, next]);
    return next;
  }, []);

  return { members, addMember, setMembers };
}

export function memberFullName(m: Pick<TeamMember, "firstName" | "lastName">) {
  return `${m.firstName} ${m.lastName}`.trim();
}

export function memberInitials(m: Pick<TeamMember, "firstName" | "lastName">) {
  const a = m.firstName.trim().charAt(0);
  const b = m.lastName.trim().charAt(0);
  return `${a}${b}`.toUpperCase() || "?";
}