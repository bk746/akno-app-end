import { MISSION_TARGET_WAIT_MS, type MissionStepDef } from "./missionTypes";

export const NEW_CLIENT_BRANCH_STEPS: MissionStepDef[] = [
  {
    target: { type: "data-tour", value: "mission-devis-new-client-picker" },
    fallbackTarget: { type: "data-tour", value: "mission-devis-new-client" },
    title: "Nouveau client",
    body: "Crée un client puisque ta liste est encore vide.",
    advance: { kind: "click" },
    waitMs: MISSION_TARGET_WAIT_MS,
  },
  {
    target: {
      type: "css",
      value:
        ".nouveau-doc__push-panel--new-client input[autocomplete='family-name']",
    },
    title: "Nom",
    body: "Saisis le nom de famille du client.",
    advance: { kind: "field" },
    waitMs: MISSION_TARGET_WAIT_MS,
  },
  {
    target: {
      type: "css",
      value: ".nouveau-doc__push-panel--new-client .new-client__save",
    },
    title: "Enregistrer",
    body: "Valide la fiche client pour revenir au document.",
    advance: { kind: "click" },
    waitMs: MISSION_TARGET_WAIT_MS,
  },
];