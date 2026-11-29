import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "akno-team-members";

/** Données de démo — à retirer quand l’API sera branchée. */
const DEMO_TEAM: TeamMember[] = [
  {
    id: "demo-lucas-martin",
    firstName: "Lucas",
    lastName: "Martin",
    role: "Chef d'équipe",
    phone: "06 00 00 00 01",
    email: "lucas@exemple.fr",
    hireDate: "2021-03-01",
    contractType: "CDI",
    hourlyRate: "18",
    skills: ["Maçonnerie", "Carrelage"],
    color: "#007AFF",
    notes: "",
  },
  {
    id: "demo-sarah-benali",
    firstName: "Sarah",
    lastName: "Benali",
    role: "Plombière",
    phone: "06 00 00 00 02",
    email: "sarah@exemple.fr",
    hireDate: "2022-09-01",
    contractType: "CDI",
    hourlyRate: "16,50",
    skills: ["Plomberie", "Chauffage"],
    color: "#FF9500",
    notes: "",
  },
  {
    id: "demo-thomas-garnier",
    firstName: "Thomas",
    lastName: "Garnier",
    role: "Électricien",
    phone: "06 00 00 00 03",
    email: "thomas@exemple.fr",
    hireDate: "2025-01-01",
    contractType: "CDD",
    hourlyRate: "15",
    skills: ["Électricité", "Domotique"],
    color: "#34C759",
    notes: "",
  },
  {
    id: "demo-enzo-petit",
    firstName: "Enzo",
    lastName: "Petit",
    role: "Apprenti",
    phone: "06 00 00 00 04",
    email: "enzo@exemple.fr",
    hireDate: "2025-09-01",
    contractType: "Apprenti",
    hourlyRate: "7",
    skills: ["Peinture", "Placo"],
    color: "#AF52DE",
    notes: "",
  },
];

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
    if (!raw) return [...DEMO_TEAM];
    const parsed = JSON.parse(raw) as TeamMember[];
    if (!Array.isArray(parsed) || parsed.length === 0) return [...DEMO_TEAM];
    return parsed;
  } catch {
    return [...DEMO_TEAM];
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