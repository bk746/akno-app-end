import type { LucideIcon } from "lucide-react";
import { isNative } from "../../lib/native";

export type TourPageId =
  | "reception"
  | "agenda"
  | "chantier"
  | "devis"
  | "compte";

export type TourSelector =
  | { type: "data-tour"; value: string }
  | { type: "aria"; value: string; inHeader?: boolean }
  | { type: "css"; value: string }
  | { type: "tab"; tablistAria: string; name: string }
  | { type: "account-row"; label: string };

export type TourStepDef = {
  target: TourSelector;
  title: string;
  body: string;
  icon?: LucideIcon;
  /** Prépare l’UI avant de cibler l’élément (sans changer d’onglet). */
  prepare?: "facturation-relances";
};

export const TOUR_PAGE_ORDER: TourPageId[] = [
  "reception",
  "agenda",
  "chantier",
  "devis",
  "compte",
];

export const TOUR_STEPS_BY_PAGE: Record<TourPageId, TourStepDef[]> = {
  reception: [
    {
      target: { type: "aria", value: "Ajouter", inHeader: true },
      title: "Ajouter",
      body: "Ajoute une note rapide liée à un appel ou un contact. Par exemple, après un appel pour une fuite sous l'évier, tu notes l'adresse et l'urgence sans ouvrir la fiche client.",
    },
    {
      target: { type: "aria", value: "Contacts", inHeader: true },
      title: "Contacts",
      body: "Ouvre ta liste de contacts pour retrouver un numéro ou un client. Par exemple, quand un propriétaire te rappelle plusieurs semaines après un devis salle de bain, tu le repères tout de suite.",
    },
    {
      target: { type: "tab", tablistAria: "Vue réception", name: "Récents" },
      title: "Récents",
      body: "Affiche les derniers appels passés par ta réceptionniste. Par exemple, le matin tu parcours les appels de la veille avant de partir sur tes chantiers.",
    },
    {
      target: { type: "tab", tablistAria: "Vue réception", name: "À rappeler" },
      title: "À rappeler",
      body: "Filtre les clients que tu dois rappeler en priorité. Par exemple, si quelqu'un a laissé un message pour un chauffe-eau en panne, tu le retrouves ici sans tout rescroller.",
    },
    {
      target: { type: "css", value: ".app-pages .bot-header" },
      title: "Réceptionniste",
      body: "Montre l'activité de ta réceptionniste et combien d'appels tu as reçus sur la période. Par exemple, en fin de semaine tu vois si le standard a bien absorbé les pics d'appels.",
    },
    {
      target: { type: "css", value: "ul.recall-list" },
      title: "Liste d'appels",
      body: "Liste chaque appel avec le client, le motif et l'heure. Par exemple, tu tapes une ligne pour ouvrir la fiche et rappeler celui qui attend un créneau pour une rénovation électrique.",
    },
    {
      target: { type: "aria", value: "Réglages", inHeader: true },
      title: "Réglages",
      body: "Ouvre les réglages de ta réceptionniste Akno. Par exemple, tu y changes le message d'accueil avant une période de congés ou tu ajustes les horaires d'ouverture.",
    },
  ],
  agenda: [
    {
      target: { type: "aria", value: "Ajouter", inHeader: true },
      title: "Ajouter",
      body: "Ouvre le menu pour créer un rendez-vous ou une tâche. Par exemple, après un appel pour un dépannage plomberie, tu bloques tout de suite une visite chez le client jeudi matin.",
    },
    {
      target: { type: "aria", value: "Rechercher", inHeader: true },
      title: "Rechercher",
      body: "Cherche un rendez-vous ou une tâche dans tout ton agenda. Par exemple, un client te donne son nom au téléphone et tu retrouves son RDV de pose de chaudière en deux secondes.",
    },
    {
      target: { type: "tab", tablistAria: "Vue agenda", name: "Jour" },
      title: "Jour",
      body: "Affiche ta journée heure par heure avec les RDV et tâches du jour. Par exemple, tu regardes ce bloc avant de charger le camion pour ne rien oublier sur tes tournées locales.",
    },
    {
      target: { type: "tab", tablistAria: "Vue agenda", name: "Équipe" },
      title: "Équipe",
      body: "Passe à la vue équipe pour voir qui est sur le terrain et quand. Par exemple, tu vérifies que ton apprenti est bien noté sur le chantier carrelage pendant que tu es en visite devis.",
    },
    {
      target: { type: "css", value: ".app-pages .bot-header" },
      title: "Résumé",
      body: "Affiche un résumé des rendez-vous sur la période choisie. Par exemple, tu vois d'un coup d'œil que tu as trois visites devis avant midi vendredi.",
    },
    {
      target: { type: "css", value: "#agenda-rdv-title" },
      title: "Rendez-vous",
      body: "Regroupe ici les rendez-vous du jour ou de la période affichée. Par exemple, tu ouvres un créneau « contrôle PAC » pour lire l'adresse avant de prendre la route.",
    },
    {
      target: { type: "aria", value: "Réglages", inHeader: true },
      title: "Réglages",
      body: "Ouvre les réglages de l'agenda et de la prise de rendez-vous. Par exemple, tu y définis tes plages horaires quand tu enchaînes plusieurs chantiers la même journée.",
    },
  ],
  chantier: [
    {
      target: { type: "aria", value: "Ajouter", inHeader: true },
      title: "Ajouter",
      body: "Lance la création d'un nouveau chantier sur la carte. Par exemple, après une visite pour une extension, tu poses le pin avec l'adresse exacte du client.",
    },
    {
      target: { type: "aria", value: "Historique", inHeader: true },
      title: "Historique",
      body: "Ouvre l'historique de tes chantiers terminés ou archivés. Par exemple, tu retrouves les photos et dates d'un chantier toiture livré l'an dernier pour répondre à une garantie.",
    },
    {
      target: { type: "css", value: ".chantier-page__map" },
      title: "Carte",
      body: "Affiche tes chantiers en cours sur la carte autour de ta zone. Par exemple, tu choisis par où commencer ta tournée en regroupant deux interventions de menuiserie dans le même quartier.",
    },
    {
      target: { type: "css", value: ".chantier-list-host" },
      title: "Liste",
      body: "Montre la liste de tes chantiers avec avancement et statut. Par exemple, tu scrolles pour voir lequel est « en retard » avant d'appeler le client pour le joint de douche.",
    },
    {
      target: { type: "css", value: ".chantier-list__row-hit" },
      title: "Fiche chantier",
      body: "Ouvre la fiche détaillée du chantier que tu sélectionnes. Par exemple, un appui sur la rénovation cuisine affiche les infos client, l'adresse et la progression des travaux.",
    },
    {
      target: { type: "css", value: "header.chantier-page__top-bar" },
      title: "Accès rapides",
      body: "Regroupe en haut les actions principales de l'onglet Chantier. Par exemple, sur le parking d'un client tu ajoutes un chantier sans quitter la carte.",
    },
    {
      target: { type: "aria", value: "Réglages", inHeader: true },
      title: "Réglages",
      body: "Ouvre les réglages d'affichage et de suivi des chantiers. Par exemple, tu adaptes comment les statuts s'affichent quand tu gères plusieurs sites en parallèle.",
    },
  ],
  devis: [
    {
      target: { type: "data-tour", value: "devis-create" },
      title: "Créer",
      body: "Ouvre le menu pour créer un devis ou une facture. Par exemple, en sortant d'un appel pour une fuite, tu lances un devis dépannage avec les lignes habituelles déjà prêtes.",
    },
    {
      target: { type: "aria", value: "Historique", inHeader: true },
      title: "Historique",
      body: "Retrouve l'historique de tes documents récents. Par exemple, tu rouvres la facture d'acompte d'une installation clim pour l'envoyer à nouveau au client.",
    },
    {
      target: { type: "tab", tablistAria: "Vue facturation", name: "Devis" },
      title: "Devis",
      body: "Affiche la liste de tes devis et leur statut d'envoi ou de signature. Par exemple, tu repères le devis terrasse qui attend encore la signature avant de commander le bois.",
    },
    {
      target: { type: "tab", tablistAria: "Vue facturation", name: "Factures" },
      title: "Factures",
      body: "Montre tes factures émises et ce qu'il reste à encaisser. Par exemple, tu contrôles si la facture de fin de chantier peinture est bien partie après la réception client.",
    },
    {
      target: { type: "tab", tablistAria: "Vue facturation", name: "Relances" },
      title: "Relances",
      body: "Passe à l'onglet des relances automatiques sur les factures impayées. Par exemple, tu actives une relance quand un particulier tarde après des travaux de zinguerie.",
      prepare: "facturation-relances",
    },
    {
      target: { type: "css", value: ".facturation-sheet-list" },
      title: "Liste",
      body: "Liste les devis ou factures selon l'onglet choisi. Par exemple, tu ouvres une ligne pour modifier un devis isolation après que le client ait demandé une option supplémentaire.",
    },
    {
      target: { type: "aria", value: "Réglages", inHeader: true },
      title: "Réglages",
      body: "Ouvre les réglages de devis, factures et relances. Par exemple, tu y mets à jour tes mentions légales ou ton IBAN pour les prochains envois.",
    },
  ],
  compte: [
    {
      target: { type: "css", value: ".account-page__profile" },
      title: "Profil",
      body: "Montre ton nom, ton entreprise et accès rapide à ton identité artisan. Par exemple, tu vérifies que le bon nom s'affiche avant qu'un client ne reçoive un devis signé Akno.",
    },
    {
      target: { type: "account-row", label: "Abonnement" },
      title: "Abonnement",
      body: isNative()
        ? "Consulte ton forfait Akno et ton usage du mois. Par exemple, tu vérifies combien d'envois il te reste avant la fin du mois."
        : "Gère ton forfait Akno et ta facturation d'abonnement. Par exemple, tu ouvres cette section quand tu veux passer au forfait supérieur avant une grosse saison de chantiers.",
    },
    {
      target: { type: "account-row", label: "Entreprise" },
      title: "Entreprise",
      body: "Renseigne et mets à jour les informations légales et le logo de ton entreprise. Par exemple, après immatriculation au RCS tu complètes le SIRET pour des devis conformes.",
    },
    {
      target: { type: "account-row", label: "Réceptionniste" },
      title: "Réceptionniste",
      body: "Configure comment Akno répond au téléphone et qualifie les appels. Par exemple, tu changes le script d'accueil quand tu te spécialises davantage en rénovation énergétique.",
    },
    {
      target: { type: "account-row", label: "Équipe" },
      title: "Équipe",
      body: "Gère les membres de ton équipe et leur accès. Par exemple, tu ajoutes ton associé pour qu'il voie l'agenda partagé des interventions plomberie.",
    },
    {
      target: { type: "account-row", label: "Notifications" },
      title: "Notifications",
      body: "Choisis quelles alertes tu reçois sur ton téléphone ou par e-mail. Par exemple, tu actives les notifs de nouvel appel quand tu es sur un chantier bruyant sans voir l'écran.",
    },
    {
      target: { type: "account-row", label: "Sécurité et Face ID" },
      title: "Sécurité",
      body: "Protège ton compte avec mot de passe, Face ID et déconnexion à distance. Par exemple, tu actives Face ID quand tu consultes Akno entre deux clients chez eux.",
    },
  ],
};