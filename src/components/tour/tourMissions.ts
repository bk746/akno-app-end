import type { MissionId } from "./missionsCatalog";
import {
  buildCreerFactureSteps,
  CREER_FACTURE_MISSION,
  CREER_RELANCE_MISSION,
  DEVIS_EN_FACTURE_MISSION,
  FAIRE_SIGNER_DEVIS_MISSION,
} from "./facturationMissions";
import {
  AJOUTER_EQUIPE_MISSION,
  AJOUTER_NOTE_RAPIDE_MISSION,
  CHANTIER_NOTE_PHOTO_MISSION,
  CREER_CHANTIER_MISSION,
  CREER_RDV_MISSION,
  ECOUTER_APPEL_MISSION,
  GERER_ABONNEMENT_MISSION,
  INFOS_ENTREPRISE_MISSION,
  MARQUER_A_RAPPELER_MISSION,
  REGLER_RECEPTIONNISTE_MISSION,
} from "./otherMissions";
import { NEW_CLIENT_BRANCH_STEPS } from "./missionShared";
import {
  MISSION_TARGET_WAIT_MS,
  type MissionDef,
  type MissionStepDef,
} from "./missionTypes";

export type {
  MissionAdvanceKind,
  MissionDef,
  MissionStepDef,
} from "./missionTypes";
export { MISSION_STALL_MESSAGE, MISSION_TARGET_WAIT_MS } from "./missionTypes";
export { dismissCompteOverlaysAndGoTo, isTargetUsable } from "./tourNav";

const MISSION_HEAD_STEPS: MissionStepDef[] = [
  {
    target: { type: "data-tour", value: "devis" },
    title: "Facturation",
    body: "Ouvre l’onglet Facturation pour gérer tes devis et factures.",
    advance: { kind: "click" },
  },
  {
    target: { type: "data-tour", value: "devis-create" },
    title: "Créer",
    body: "Tape ici pour ouvrir le menu de création d’un document.",
    advance: { kind: "click" },
  },
  {
    target: { type: "data-tour", value: "mission-devis-nouveau" },
    title: "Nouveau devis",
    body: "Choisis « Nouveau devis » pour composer ton premier devis.",
    advance: { kind: "click" },
    waitMs: MISSION_TARGET_WAIT_MS,
  },
  {
    target: { type: "data-tour", value: "mission-devis-client" },
    title: "Client",
    body: "Associe un client à ce devis. Tu peux en choisir un existant ou en créer un nouveau.",
    advance: { kind: "click" },
    waitMs: MISSION_TARGET_WAIT_MS,
  },
];

const CHOOSE_CLIENT_ROW_STEP: MissionStepDef = {
  target: { type: "data-tour", value: "mission-devis-client-row" },
  title: "Choisir",
  body: "Sélectionne le client concerné par ce devis.",
  advance: { kind: "click" },
  waitMs: MISSION_TARGET_WAIT_MS,
  branchIfEmptyClientPicker: true,
};

const MISSION_TAIL_STEPS: MissionStepDef[] = [
  {
    target: { type: "data-tour", value: "mission-devis-add-line" },
    title: "Ligne",
    body: "Ajoute une prestation à ton devis.",
    advance: { kind: "click" },
    waitMs: MISSION_TARGET_WAIT_MS,
  },
  {
    target: { type: "data-tour", value: "mission-devis-line-free" },
    title: "Ligne libre",
    body: "Une ligne libre te permet de saisir toi-même la désignation et le prix.",
    advance: { kind: "click" },
    waitMs: MISSION_TARGET_WAIT_MS,
  },
  {
    target: { type: "data-tour", value: "mission-devis-designation" },
    title: "Désignation",
    body: "Décris la prestation (ex. recherche de fuite et fourniture joints).",
    advance: { kind: "field" },
    waitMs: MISSION_TARGET_WAIT_MS,
  },
  {
    target: { type: "data-tour", value: "mission-devis-qty" },
    title: "Quantité",
    body: "Indique la quantité pour cette ligne (forfait, heures, m²…).",
    advance: { kind: "field" },
  },
  {
    target: { type: "data-tour", value: "mission-devis-price" },
    title: "Prix HT",
    body: "Saisis ton prix unitaire hors taxes pour cette prestation.",
    advance: { kind: "field-price" },
  },
  {
    target: { type: "data-tour", value: "mission-devis-line-ok" },
    title: "Valider la ligne",
    body: "Enregistre la ligne dans ton devis.",
    advance: { kind: "click" },
    waitMs: MISSION_TARGET_WAIT_MS,
  },
  {
    target: { type: "data-tour", value: "mission-devis-create" },
    title: "Créer le devis",
    body: "Enregistre le devis : tu pourras ensuite l’apercevoir et l’envoyer.",
    advance: { kind: "click" },
    waitMs: MISSION_TARGET_WAIT_MS,
  },
];

export function buildPremierDevisSteps(newClientBranch: boolean): MissionStepDef[] {
  if (newClientBranch) {
    return [...MISSION_HEAD_STEPS, ...NEW_CLIENT_BRANCH_STEPS, ...MISSION_TAIL_STEPS];
  }
  return [...MISSION_HEAD_STEPS, CHOOSE_CLIENT_ROW_STEP, ...MISSION_TAIL_STEPS];
}

export function isClientPickerEmpty(): boolean {
  const empty = document.querySelector(".nouveau-doc__clients-empty");
  if (!empty || !isVisibleEl(empty as HTMLElement)) return false;
  return !resolveRowInPicker();
}

function isVisibleEl(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return false;
  const style = getComputedStyle(el);
  return (
    style.display !== "none" &&
    style.visibility !== "hidden" &&
    Number(style.opacity) >= 0.05
  );
}

function resolveRowInPicker(): HTMLElement | null {
  const el = document.querySelector(
    '[data-tour="mission-devis-client-row"]',
  ) as HTMLElement | null;
  if (!el || !isVisibleEl(el)) return null;
  return el;
}

export const PREMIER_DEVIS_MISSION: MissionDef = {
  id: "premier-devis",
  title: "Fais ton premier devis",
  intro:
    "On te guide pas à pas dans Akno. Cette mission compte plusieurs étapes : suis les zones surlignées.",
  doneTitle: "Bravo, ton premier devis est prêt",
  doneBody:
    "Tu peux l’envoyer au client ou le retrouver dans l’onglet Devis de la Facturation.",
  get steps() {
    return buildPremierDevisSteps(false);
  },
};

export const MISSIONS: Record<MissionId, MissionDef> = {
  "ajouter-note-rapide": AJOUTER_NOTE_RAPIDE_MISSION,
  "ecouter-appel": ECOUTER_APPEL_MISSION,
  "marquer-a-rappeler": MARQUER_A_RAPPELER_MISSION,
  "regler-receptionniste": REGLER_RECEPTIONNISTE_MISSION,
  "creer-rdv": CREER_RDV_MISSION,
  "ajouter-equipe": AJOUTER_EQUIPE_MISSION,
  "creer-chantier": CREER_CHANTIER_MISSION,
  "chantier-note-photo": CHANTIER_NOTE_PHOTO_MISSION,
  "premier-devis": PREMIER_DEVIS_MISSION,
  "creer-facture": CREER_FACTURE_MISSION,
  "devis-en-facture": DEVIS_EN_FACTURE_MISSION,
  "faire-signer-devis": FAIRE_SIGNER_DEVIS_MISSION,
  "creer-relance": CREER_RELANCE_MISSION,
  "infos-entreprise": INFOS_ENTREPRISE_MISSION,
  "gerer-abonnement": GERER_ABONNEMENT_MISSION,
};

export type { MissionId } from "./missionsCatalog";
export { buildCreerFactureSteps } from "./facturationMissions";