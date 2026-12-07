import { hasAnyChantier } from "../../store/chantiers";
import { hasAnyCallInList } from "../../store/calls";
import type { MissionId } from "./missionsCatalog";
import type { MissionPrerequisite } from "./missionTypes";

export const MISSION_PREREQUISITES: Partial<
  Record<MissionId, MissionPrerequisite>
> = {
  "ecouter-appel": {
    message: "Il te faut d'abord un appel dans ta liste Réception.",
    launchLabel: "Ajouter une note rapide",
    launchMissionId: "ajouter-note-rapide",
    check: hasAnyCallInList,
  },
  "marquer-a-rappeler": {
    message: "Il te faut d'abord un appel dans ta liste Réception.",
    launchLabel: "Ajouter une note rapide",
    launchMissionId: "ajouter-note-rapide",
    check: hasAnyCallInList,
  },
  "chantier-note-photo": {
    message: "Il te faut d'abord un chantier.",
    launchLabel: "Créer un chantier",
    launchMissionId: "creer-chantier",
    check: hasAnyChantier,
  },
};