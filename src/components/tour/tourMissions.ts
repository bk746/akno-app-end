import type { TourSelector } from "./tourSteps";

export type MissionId = "premier-devis";

export type MissionAdvanceKind =
  | { kind: "click" }
  | { kind: "field" }
  | { kind: "field-price" };

export type MissionStepDef = {
  target: TourSelector;
  /** Si la cible principale est absente, essaie celle-ci (même délai). */
  fallbackTarget?: TourSelector;
  title: string;
  body: string;
  advance: MissionAdvanceKind;
  waitMs?: number;
  /** À l’étape « Choisir », bascule création client si la liste est vide. */
  branchIfEmptyClientPicker?: boolean;
};

export type MissionDef = {
  id: MissionId;
  title: string;
  intro: string;
  doneTitle: string;
  doneBody: string;
  steps: MissionStepDef[];
};

export const MISSION_TARGET_WAIT_MS = 3000;

export const MISSION_STALL_MESSAGE =
  "Touche Quitter puis relance la mission";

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
    body: "Valide la fiche client pour revenir au devis.",
    advance: { kind: "click" },
    waitMs: MISSION_TARGET_WAIT_MS,
  },
];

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

/** Liste clients vide dans le sélecteur (écran « Choisir »). */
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
  "premier-devis": PREMIER_DEVIS_MISSION,
};