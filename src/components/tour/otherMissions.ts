import {
  MISSION_TARGET_WAIT_MS,
  type MissionDef,
  type MissionStepDef,
} from "./missionTypes";
import { MISSION_PREREQUISITES } from "./missionPrerequisites";

const W = MISSION_TARGET_WAIT_MS;

const TAB = {
  reception: {
    target: { type: "data-tour" as const, value: "reception" },
    title: "Réception",
    body: "Affiche les appels et notes de ta réceptionniste.",
    advance: { kind: "click" as const },
  },
  agenda: {
    target: { type: "data-tour" as const, value: "agenda" },
    title: "Agenda",
    body: "Ouvre l’onglet Agenda.",
    advance: { kind: "click" as const },
  },
  chantier: {
    target: { type: "data-tour" as const, value: "chantier" },
    title: "Chantier",
    body: "Ouvre l’onglet Chantier.",
    advance: { kind: "click" as const },
  },
  compte: {
    target: { type: "data-tour" as const, value: "compte" },
    title: "Compte",
    body: "Ouvre l’onglet Compte.",
    advance: { kind: "click" as const },
  },
};

export const AJOUTER_NOTE_RAPIDE_STEPS: MissionStepDef[] = [
  TAB.reception,
  {
    target: { type: "aria", value: "Ajouter", inHeader: true },
    title: "Ajouter",
    body: "Ouvre le formulaire de note rapide depuis le +.",
    advance: { kind: "click" },
    waitMs: W,
  },
  {
    target: { type: "css", value: ".new-note__field--name" },
    title: "Client",
    body: "Indique le nom du client concerné.",
    advance: { kind: "field" },
    waitMs: W,
  },
  {
    target: { type: "css", value: ".new-note__field--subject" },
    title: "Objet",
    body: "Résume en une ligne le motif de ta note.",
    advance: { kind: "field" },
    waitMs: W,
  },
  {
    target: { type: "css", value: ".new-note__field--description" },
    title: "Description",
    body: "Précise l’adresse, l’urgence ou ce qu’il faut rappeler au client.",
    advance: { kind: "field" },
    waitMs: W,
  },
  {
    target: { type: "data-tour", value: "mission-note-save" },
    title: "Enregistrer",
    body: "Valide la note : elle apparaît dans ta liste Réception.",
    advance: { kind: "click" },
    waitMs: W,
  },
];

export const ECOUTER_APPEL_STEPS: MissionStepDef[] = [
  TAB.reception,
  {
    target: { type: "css", value: ".recall-info" },
    title: "Fiche appel",
    body: "Ouvre la fiche d’un appel de la liste (nécessite au moins un appel affiché).",
    advance: { kind: "click" },
    waitMs: W,
  },
  {
    target: { type: "data-tour", value: "mission-call-play" },
    title: "Écouter",
    body: "Lance la lecture de l’enregistrement si la réceptionniste en a laissé un.",
    advance: { kind: "click" },
    waitMs: W,
  },
];

export const MARQUER_A_RAPPELER_STEPS: MissionStepDef[] = [
  TAB.reception,
  {
    target: { type: "css", value: ".recall-info" },
    title: "Fiche appel",
    body: "Ouvre la fiche d’un appel depuis la liste.",
    advance: { kind: "click" },
    waitMs: W,
  },
  {
    target: { type: "data-tour", value: "mission-call-recall-toggle" },
    title: "À rappeler",
    body: "Bascule entre « À rappeler » et « Rappelé » pour ce client.",
    advance: { kind: "click" },
    waitMs: W,
  },
];

export const REGLER_RECEPTIONNISTE_STEPS: MissionStepDef[] = [
  TAB.reception,
  {
    target: { type: "aria", value: "Réglages", inHeader: true },
    title: "Réglages",
    body: "Ouvre les réglages de ta réceptionniste Akno.",
    advance: { kind: "click" },
    waitMs: W,
  },
  {
    target: { type: "css", value: ".reception-reglages__nav-row" },
    title: "Message d’accueil",
    body: "Personnalise le script d’accueil téléphonique.",
    advance: { kind: "click" },
    waitMs: W,
  },
];

export const CREER_RDV_STEPS: MissionStepDef[] = [
  TAB.agenda,
  {
    target: { type: "aria", value: "Ajouter", inHeader: true },
    title: "Menu +",
    body: "Ouvre le menu de création.",
    advance: { kind: "click" },
    waitMs: W,
  },
  {
    target: { type: "data-tour", value: "mission-agenda-rdv" },
    title: "Nouveau rendez-vous",
    body: "Choisis de créer un rendez-vous.",
    advance: { kind: "click" },
    waitMs: W,
  },
  {
    target: { type: "data-tour", value: "mission-rdv-client" },
    title: "Client",
    body: "Saisis le nom du client pour ce créneau.",
    advance: { kind: "field" },
    waitMs: W,
  },
  {
    target: { type: "data-tour", value: "mission-rdv-save" },
    title: "Enregistrer",
    body: "Valide le rendez-vous dans ton agenda.",
    advance: { kind: "click" },
    waitMs: W,
  },
];

export const AJOUTER_EQUIPE_STEPS: MissionStepDef[] = [
  TAB.agenda,
  {
    target: { type: "tab", tablistAria: "Vue agenda", name: "Équipe" },
    title: "Équipe",
    body: "Passe à la vue équipe de l’agenda.",
    advance: { kind: "click" },
    waitMs: W,
  },
  {
    target: { type: "data-tour", value: "mission-equipe-add" },
    title: "Ajouter",
    body: "Ouvre le formulaire d’un nouveau salarié.",
    advance: { kind: "click" },
    waitMs: W,
  },
  {
    target: {
      type: "css",
      value: ".new-employee__field[autocomplete='given-name']",
    },
    title: "Prénom",
    body: "Indique le prénom du membre d’équipe.",
    advance: { kind: "field" },
    waitMs: W,
  },
  {
    target: { type: "data-tour", value: "mission-employe-save" },
    title: "Enregistrer",
    body: "Enregistre le salarié dans ton équipe.",
    advance: { kind: "click" },
    waitMs: W,
  },
];

export const CREER_CHANTIER_STEPS: MissionStepDef[] = [
  TAB.chantier,
  {
    target: { type: "data-tour", value: "mission-chantier-add" },
    title: "Nouveau chantier",
    body: "Lance la création d’un chantier.",
    advance: { kind: "click" },
    waitMs: W,
  },
  {
    target: {
      type: "css",
      value: ".chantier-form__field--solo",
    },
    title: "Objet",
    body: "Donne un titre à ton chantier.",
    advance: { kind: "field" },
    waitMs: W,
  },
  {
    target: { type: "data-tour", value: "mission-chantier-save" },
    title: "Ajouter",
    body: "Enregistre le chantier sur la carte.",
    advance: { kind: "click" },
    waitMs: W,
  },
];

export const CHANTIER_NOTE_PHOTO_STEPS: MissionStepDef[] = [
  TAB.chantier,
  {
    target: { type: "css", value: ".chantier-list__row-hit" },
    title: "Ouvrir",
    body: "Ouvre un chantier existant (il en faut au moins un).",
    advance: { kind: "click" },
    waitMs: W,
  },
  {
    target: { type: "data-tour", value: "mission-chantier-journal-note" },
    title: "Note",
    body: "Ajoute une entrée au journal de chantier.",
    advance: { kind: "click" },
    waitMs: W,
  },
  {
    target: { type: "data-tour", value: "mission-journal-text" },
    title: "Texte",
    body: "Décris ce qui s’est passé sur le chantier.",
    advance: { kind: "field" },
    waitMs: W,
  },
  {
    target: { type: "data-tour", value: "mission-journal-ajouter" },
    title: "Ajouter",
    body: "Publie la note (tu peux aussi joindre une photo avec le bouton Photo).",
    advance: { kind: "click" },
    waitMs: W,
  },
];

export const INFOS_ENTREPRISE_STEPS: MissionStepDef[] = [
  TAB.compte,
  {
    target: { type: "account-row", label: "Entreprise" },
    title: "Entreprise",
    body: "Ouvre la fiche entreprise (logo, SIRET, coordonnées).",
    advance: { kind: "click" },
    waitMs: W,
  },
  {
    target: { type: "data-tour", value: "mission-entreprise-edit" },
    title: "Modifier",
    body: "Passe en mode édition pour mettre à jour tes informations.",
    advance: { kind: "click" },
    waitMs: W,
  },
  {
    target: { type: "data-tour", value: "mission-entreprise-siret" },
    title: "SIRET",
    body: "Renseigne ou corrige ton numéro SIRET.",
    advance: { kind: "field" },
    waitMs: W,
  },
  {
    target: { type: "data-tour", value: "mission-entreprise-ok" },
    title: "Valider",
    body: "Enregistre les modifications légales.",
    advance: { kind: "click" },
    waitMs: W,
  },
];

export const GERER_ABONNEMENT_STEPS: MissionStepDef[] = [
  TAB.compte,
  {
    target: { type: "account-row", label: "Abonnement" },
    title: "Abonnement",
    body: "Accède à la gestion de ton forfait Akno.",
    advance: { kind: "click" },
    waitMs: W,
  },
];

export const AJOUTER_NOTE_RAPIDE_MISSION: MissionDef = {
  id: "ajouter-note-rapide",
  title: "Ajouter une note rapide",
  intro: "Crée une fiche depuis le + quand tu n’as pas encore d’appel en liste.",
  doneTitle: "Note enregistrée",
  doneBody: "Tu la retrouves dans Récents et, si marquée, dans À rappeler.",
  steps: AJOUTER_NOTE_RAPIDE_STEPS,
};

export const ECOUTER_APPEL_MISSION: MissionDef = {
  id: "ecouter-appel",
  title: "Écouter un appel enregistré",
  intro: "Il te faut au moins un appel avec enregistrement dans la liste.",
  doneTitle: "Bravo",
  doneBody: "Tu peux réécouter les appels depuis la fiche client.",
  steps: ECOUTER_APPEL_STEPS,
  prerequisite: MISSION_PREREQUISITES["ecouter-appel"],
};

export const MARQUER_A_RAPPELER_MISSION: MissionDef = {
  id: "marquer-a-rappeler",
  title: "Marquer un appel à rappeler",
  intro: "Depuis la fiche d’un appel, mets le client en « À rappeler ».",
  doneTitle: "Rappel mis à jour",
  doneBody: "Retrouve-le dans l’onglet « À rappeler » de Réception.",
  steps: MARQUER_A_RAPPELER_STEPS,
  prerequisite: MISSION_PREREQUISITES["marquer-a-rappeler"],
};

export const REGLER_RECEPTIONNISTE_MISSION: MissionDef = {
  id: "regler-receptionniste",
  title: "Régler sa réceptionniste",
  intro: "Accède aux réglages depuis l’onglet Réception.",
  doneTitle: "Réglages trouvés",
  doneBody: "Tu peux aussi les ouvrir depuis Compte → Réceptionniste.",
  steps: REGLER_RECEPTIONNISTE_STEPS,
};

export const CREER_RDV_MISSION: MissionDef = {
  id: "creer-rdv",
  title: "Créer un rendez-vous",
  intro: "Ajoute un créneau dans ton agenda.",
  doneTitle: "Rendez-vous ajouté",
  doneBody: "Retrouve-le dans la vue Jour ou Semaine.",
  steps: CREER_RDV_STEPS,
};

export const AJOUTER_EQUIPE_MISSION: MissionDef = {
  id: "ajouter-equipe",
  title: "Ajouter un membre d’équipe",
  intro: "Gère ton équipe depuis l’agenda.",
  doneTitle: "Salarié ajouté",
  doneBody: "Il apparaît dans la vue Équipe et sur les chantiers.",
  steps: AJOUTER_EQUIPE_STEPS,
};

export const CREER_CHANTIER_MISSION: MissionDef = {
  id: "creer-chantier",
  title: "Créer un chantier",
  intro: "Pose un nouveau chantier sur la carte.",
  doneTitle: "Chantier créé",
  doneBody: "Tu peux l’ouvrir depuis la liste ou la carte.",
  steps: CREER_CHANTIER_STEPS,
};

export const CHANTIER_NOTE_PHOTO_MISSION: MissionDef = {
  id: "chantier-note-photo",
  title: "Ajouter une photo ou une note",
  intro: "Journal de bord d’un chantier déjà créé.",
  doneTitle: "Entrée ajoutée",
  doneBody: "Le journal garde l’historique du chantier.",
  steps: CHANTIER_NOTE_PHOTO_STEPS,
  prerequisite: MISSION_PREREQUISITES["chantier-note-photo"],
};

export const INFOS_ENTREPRISE_MISSION: MissionDef = {
  id: "infos-entreprise",
  title: "Remplir les infos de l’entreprise",
  intro: "Logo, raison sociale et mentions légales.",
  doneTitle: "Entreprise à jour",
  doneBody: "Ces données alimentent tes devis et factures.",
  steps: INFOS_ENTREPRISE_STEPS,
};

export const GERER_ABONNEMENT_MISSION: MissionDef = {
  id: "gerer-abonnement",
  title: "Gérer son abonnement",
  intro: "Forfait Lite, Standard ou Pro.",
  doneTitle: "Section Abonnement ouverte",
  doneBody:
    "Le portail Stripe ou le choix de forfait s’ouvre ensuite hors mission (pas d’envoi e-mail ici).",
  steps: GERER_ABONNEMENT_STEPS,
};