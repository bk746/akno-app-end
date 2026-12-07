import {
  MISSION_TARGET_WAIT_MS,
  type MissionDef,
  type MissionStepDef,
} from "./missionTypes";
import { NEW_CLIENT_BRANCH_STEPS } from "./missionShared";

const W = MISSION_TARGET_WAIT_MS;

const FACTURATION_TAB: MissionStepDef = {
  target: { type: "data-tour", value: "devis" },
  title: "Facturation",
  body: "Ouvre l’onglet Facturation.",
  advance: { kind: "click" },
};

const CREATE_MENU: MissionStepDef = {
  target: { type: "data-tour", value: "devis-create" },
  title: "Créer",
  body: "Ouvre le menu de création.",
  advance: { kind: "click" },
};

function docCreationTail(createTarget: string): MissionStepDef[] {
  return [
    {
      target: { type: "data-tour", value: "mission-devis-add-line" },
      title: "Ligne",
      body: "Ajoute une prestation.",
      advance: { kind: "click" },
      waitMs: W,
    },
    {
      target: { type: "data-tour", value: "mission-devis-line-free" },
      title: "Ligne libre",
      body: "Saisis toi-même la désignation et le prix.",
      advance: { kind: "click" },
      waitMs: W,
    },
    {
      target: { type: "data-tour", value: "mission-devis-designation" },
      title: "Désignation",
      body: "Décris la prestation.",
      advance: { kind: "field" },
      waitMs: W,
    },
    {
      target: { type: "data-tour", value: "mission-devis-qty" },
      title: "Quantité",
      body: "Indique la quantité.",
      advance: { kind: "field" },
    },
    {
      target: { type: "data-tour", value: "mission-devis-price" },
      title: "Prix HT",
      body: "Saisis le prix hors taxes.",
      advance: { kind: "field-price" },
    },
    {
      target: { type: "data-tour", value: "mission-devis-line-ok" },
      title: "Valider la ligne",
      body: "Enregistre la ligne.",
      advance: { kind: "click" },
      waitMs: W,
    },
    {
      target: { type: "data-tour", value: createTarget },
      title: "Enregistrer",
      body: "Valide le document pour le retrouver dans la liste.",
      advance: { kind: "click" },
      waitMs: W,
    },
  ];
}

const CLIENT_PICK: MissionStepDef = {
  target: { type: "data-tour", value: "mission-devis-client" },
  title: "Client",
  body: "Associe un client au document.",
  advance: { kind: "click" },
  waitMs: W,
};

const CLIENT_ROW: MissionStepDef = {
  target: { type: "data-tour", value: "mission-devis-client-row" },
  title: "Choisir",
  body: "Sélectionne un client.",
  advance: { kind: "click" },
  waitMs: W,
  branchIfEmptyClientPicker: true,
};

const CREER_FACTURE_HEAD: MissionStepDef[] = [
  FACTURATION_TAB,
  CREATE_MENU,
  {
    target: { type: "data-tour", value: "mission-facture-nouveau" },
    title: "Nouvelle facture",
    body: "Choisis « Nouvelle facture ».",
    advance: { kind: "click" },
    waitMs: W,
  },
  CLIENT_PICK,
];

const CREER_FACTURE_TAIL = docCreationTail("mission-devis-create");

export function buildCreerFactureSteps(newClientBranch: boolean): MissionStepDef[] {
  if (newClientBranch) {
    return [...CREER_FACTURE_HEAD, ...NEW_CLIENT_BRANCH_STEPS, ...CREER_FACTURE_TAIL];
  }
  return [...CREER_FACTURE_HEAD, CLIENT_ROW, ...CREER_FACTURE_TAIL];
}

export const CREER_FACTURE_STEPS: MissionStepDef[] = buildCreerFactureSteps(false);

export const DEVIS_EN_FACTURE_STEPS: MissionStepDef[] = [
  FACTURATION_TAB,
  {
    target: { type: "css", value: ".facturation-devis-row" },
    title: "Ouvrir un devis",
    body: "Ouvre un devis signé à facturer (statut « Signé »).",
    advance: { kind: "click" },
    waitMs: W,
  },
  {
    target: { type: "data-tour", value: "mission-devis-facturer" },
    title: "Facturer",
    body: "Crée la facture de solde liée à ce devis.",
    advance: { kind: "click" },
    waitMs: W,
  },
];

export const FAIRE_SIGNER_DEVIS_STEPS: MissionStepDef[] = [
  FACTURATION_TAB,
  {
    target: { type: "css", value: ".facturation-devis-row" },
    title: "Ouvrir un devis",
    body: "Ouvre un devis en brouillon ou en attente.",
    advance: { kind: "click" },
    waitMs: W,
  },
  {
    target: { type: "data-tour", value: "mission-devis-faire-signer" },
    title: "Faire signer",
    body: "Ouvre la feuille de signature sur place.",
    advance: { kind: "click" },
    waitMs: W,
  },
  {
    target: { type: "data-tour", value: "mission-signature-valider" },
    title: "Valider",
    body: "Ici tu valides la signature réelle : dans cette mission, ne valide pas — touche Terminer pour finir sans signer.",
    advance: { kind: "terminer" },
    waitMs: W,
  },
];

export const CREER_RELANCE_STEPS: MissionStepDef[] = [
  FACTURATION_TAB,
  {
    target: { type: "data-tour", value: "relances" },
    title: "Relances",
    body: "Affiche les relances programmées et envoyées.",
    advance: { kind: "click" },
    waitMs: W,
  },
  CREATE_MENU,
  {
    target: { type: "data-tour", value: "mission-relance-nouveau" },
    title: "Nouvelle relance",
    body: "Dans l’app actuelle, cette entrée n’ouvre une fiche que si un brouillon existe déjà : utilise Terminer pour clore la démonstration.",
    advance: { kind: "terminer" },
    waitMs: W,
  },
];

export const CREER_FACTURE_MISSION: MissionDef = {
  id: "creer-facture",
  title: "Créer une facture",
  intro: "On suit le même principe que pour un devis, avec le type facture.",
  doneTitle: "Bravo, ta facture est enregistrée",
  doneBody: "Tu la retrouveras dans l’onglet Factures de la Facturation.",
  steps: CREER_FACTURE_STEPS,
};

export const DEVIS_EN_FACTURE_MISSION: MissionDef = {
  id: "devis-en-facture",
  title: "Transformer un devis en facture",
  intro: "Il te faut un devis au statut Signé.",
  doneTitle: "Facture créée",
  doneBody: "La facture apparaît dans l’onglet Factures.",
  steps: DEVIS_EN_FACTURE_STEPS,
};

export const FAIRE_SIGNER_DEVIS_MISSION: MissionDef = {
  id: "faire-signer-devis",
  title: "Faire signer un devis",
  intro: "Signature électronique sur place, sans envoi e-mail.",
  doneTitle: "Parcours signature vu",
  doneBody: "Pour signer vraiment, relance la mission hors mode apprentissage.",
  steps: FAIRE_SIGNER_DEVIS_STEPS,
};

export const CREER_RELANCE_MISSION: MissionDef = {
  id: "creer-relance",
  title: "Créer une relance",
  intro: "Découverte de l’onglet Relances.",
  doneTitle: "Onglet Relances exploré",
  doneBody:
    "Les relances automatiques se créent aussi à partir des impayés ; l’écran brouillon « Nouvelle relance » n’est pas encore relié au +.",
  steps: CREER_RELANCE_STEPS,
};
