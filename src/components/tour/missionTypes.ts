import type { LucideIcon } from "lucide-react";
import type { MissionId } from "./missionsCatalog";
import type { TourSelector } from "./tourSteps";

export type MissionAdvanceKind =
  | { kind: "click" }
  | { kind: "field" }
  | { kind: "field-price" }
  | { kind: "terminer" };

export type MissionStepDef = {
  target: TourSelector;
  fallbackTarget?: TourSelector;
  title: string;
  body: string;
  icon?: LucideIcon;
  advance: MissionAdvanceKind;
  waitMs?: number;
  branchIfEmptyClientPicker?: boolean;
};

export type MissionPrerequisite = {
  message: string;
  launchMissionId?: MissionId;
  launchLabel?: string;
  check: () => boolean | Promise<boolean>;
};

export type MissionDef = {
  id: MissionId;
  title: string;
  intro: string;
  doneTitle: string;
  doneBody: string;
  steps: MissionStepDef[];
  prerequisite?: MissionPrerequisite;
};

export const MISSION_TARGET_WAIT_MS = 3000;

export const MISSION_STALL_MESSAGE =
  "Touche Quitter puis relance la mission";