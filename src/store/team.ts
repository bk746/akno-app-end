import { useCallback, useEffect, useState } from "react";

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

function readStorage(): TeamMember[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as TeamMember[];
    return Array.isArray(parsed) ? parsed : [];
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

export function useTeam() {
  const [members, setMembers] = useState<TeamMember[]>(() => readStorage());

  useEffect(() => {
    writeStorage(members);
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