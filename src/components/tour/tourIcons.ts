import {
  Calendar,
  FileText,
  HardHat,
  Lightbulb,
  Phone,
  UserCircle,
  type LucideIcon,
} from "lucide-react";
import type { TourPageId } from "./tourSteps";

const PAGE_ICONS: Record<TourPageId, LucideIcon> = {
  reception: Phone,
  agenda: Calendar,
  chantier: HardHat,
  devis: FileText,
  compte: UserCircle,
};

export function tourStepIcon(
  page: TourPageId,
  stepIcon?: LucideIcon,
): LucideIcon {
  return stepIcon ?? PAGE_ICONS[page];
}

export function missionStepIcon(stepIcon?: LucideIcon): LucideIcon {
  return stepIcon ?? Lightbulb;
}