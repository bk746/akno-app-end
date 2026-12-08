export const TRADE_IDS = [
  "plombier",
  "chauffagiste",
  "electricien",
  "menuisier",
  "macon",
  "couvreur",
  "charpentier",
  "peintre",
  "plaquiste",
  "carreleur",
  "serrurier",
  "vitrier",
  "paysagiste",
  "cuisiniste",
  "facadier",
  "multiservice",
  "autre",
] as const;

export type TradeId = (typeof TRADE_IDS)[number];

export type TradeProfile = {
  id: TradeId;
  label: string;
  services: string[];
  questions: string[];
  urgences: string;
  interdits: string[];
  ton: string;
};

export const TRADE_PROFILES: readonly TradeProfile[] = [
  {
    id: "plombier",
    label: "Plombier",
    services: [
      "Recherche et réparation de fuite",
      "Débouchage de canalisation et WC",
      "Remplacement de chauffe-eau",
      "Dépannage robinetterie",
      "Pose de sanitaires",
      "Remplacement de colonne et évacuation",
      "Installation d'adoucisseur",
      "Mise en conformité réseau d'eau",
    ],
    questions: [
      "L'eau est-elle coupée ?",
      "La fuite est-elle encore active ?",
      "S'agit-il d'eau chaude, d'eau froide ou d'une évacuation ?",
      "Un dégât des eaux touche-t-il un voisin ou un plafond ?",
      "Depuis quand le problème a-t-il commencé ?",
    ],
    urgences:
      "Fuite active, dégât des eaux en cours, plus d'eau dans le logement, ou plus d'eau chaude avec une personne fragile. Couper l'arrivée d'eau si c'est possible, noter l'adresse, puis prévenir l'artisan tout de suite.",
    interdits: [
      "Ne jamais donner un prix ferme au téléphone",
      "Ne jamais promettre une heure d'arrivée",
      "Ne jamais conseiller de repercer une canalisation soi-même",
    ],
    ton: "Calme, concret, rassurant. Vouvoiement. Priorité à la sécurité de l'eau avant le détail des travaux.",
  },
  {
    id: "chauffagiste",
    label: "Chauffagiste",
    services: [
      "Dépannage de chaudière",
      "Entretien annuel de chaudière",
      "Dépannage de pompe à chaleur",
      "Purge et désembouage de radiateurs",
      "Remplacement de thermostat",
      "Installation de chauffage",
      "Mise en service après coupure",
      "Contrôle de pression et de sécurité",
    ],
    questions: [
      "Avez-vous encore du chauffage ou de l'eau chaude ?",
      "La chaudière affiche-t-elle un code défaut ?",
      "Sentez-vous une odeur de gaz ou de brûlé ?",
      "Le logement est-il occupé, notamment par un enfant ou une personne âgée ?",
      "Quelle est la marque et l'énergie : gaz, fioul, électrique ou pompe à chaleur ?",
    ],
    urgences:
      "Odeur de gaz, plus de chauffage en période froide, plus d'eau chaude pour une personne fragile, ou alarme de sécurité chaudière. En cas d'odeur de gaz : aérer, ne pas actionner d'interrupteur, quitter les lieux et appeler le 18 ou GrDF. Sinon, noter le code défaut et prévenir l'artisan.",
    interdits: [
      "Ne jamais donner un prix de dépannage ou de pièce",
      "Ne jamais promettre une remise en route dans la journée",
      "Ne jamais dire d'ignorer une odeur de gaz",
    ],
    ton: "Posé et précis. Vouvoiement. La sécurité gaz passe avant le rendez-vous.",
  },
  {
    id: "electricien",
    label: "Électricien",
    services: [
      "Dépannage électrique",
      "Recherche de panne tableau",
      "Remplacement de disjoncteur",
      "Pose de prises et interrupteurs",
      "Mise aux normes du tableau",
      "Installation de luminaires",
      "Dépannage de volets ou portail électrique",
      "Préparation d'un devis de rénovation",
    ],
    questions: [
      "Le courant est-il coupé dans tout le logement ou une seule pièce ?",
      "Un disjoncteur ou le différentiel saute-t-il ?",
      "Y a-t-il une odeur de brûlé, des étincelles ou un tableau chaud ?",
      "Le logement est-il occupé ce soir ?",
      "S'agit-il d'une panne, d'une pose ou d'une mise aux normes ?",
    ],
    urgences:
      "Odeur de brûlé, étincelles, tableau chaud, ou plus aucun courant dans un logement occupé. Ne pas réenclencher en boucle. Couper au disjoncteur général si c'est sans risque, puis prévenir l'artisan. En cas de départ de feu : 18.",
    interdits: [
      "Ne jamais annoncer un prix ou un forfait de dépannage",
      "Ne jamais garantir une remise aux normes sans visite",
      "Ne jamais dire de ponter un disjoncteur",
    ],
    ton: "Clair et prudent. Vouvoiement. Ne jamais minimiser un risque électrique.",
  },
  {
    id: "menuisier",
    label: "Menuisier",
    services: [
      "Réglage de porte ou fenêtre",
      "Remplacement de fenêtre",
      "Pose de porte intérieure",
      "Réparation de volet bois",
      "Agencement sur mesure",
      "Pose de parquet",
      "Remplacement de seuil",
      "Devis de menuiserie extérieure",
    ],
    questions: [
      "S'agit-il d'une porte, d'une fenêtre, d'un volet ou d'un agencement ?",
      "La fermeture est-elle bloquée ou seulement abîmée ?",
      "Le logement est-il ouvert sur l'extérieur ?",
      "Bois, PVC ou aluminium ?",
      "Souhaitez-vous une réparation ou un remplacement ?",
    ],
    urgences:
      "Porte ou fenêtre qui ne ferme plus et laisse le logement ouvert, vitrage menuisé cassé avec accès facile, ou volet bloqué ouvert la nuit. Noter l'adresse et prévenir l'artisan. Une porte simplement qui grince n'est pas une urgence.",
    interdits: [
      "Ne jamais chiffrer une menuiserie sur mesure au téléphone",
      "Ne jamais promettre un délai de fabrication",
      "Ne jamais garantir l'étanchéité sans voir l'ouvrage",
    ],
    ton: "Soigné et patient. Vouvoiement. Décrire l'ouvrage avant de parler de rendez-vous.",
  },
  {
    id: "macon",
    label: "Maçon",
    services: [
      "Reprise de fissure",
      "Ouverture de mur porteur",
      "Chape et ragréage",
      "Montage de mur et cloison parpaing",
      "Seuil et appui de fenêtre",
      "Réparation d'enduit ciment",
      "Petits travaux de démolition",
      "Préparation d'un devis de gros œuvre",
    ],
    questions: [
      "S'agit-il d'une fissure, d'un mur, d'une dalle ou d'une ouverture ?",
      "Le mur est-il porteur, à votre connaissance ?",
      "Y a-t-il un risque d'eau ou d'éboulement ?",
      "Le chantier est-il intérieur ou extérieur ?",
      "Avez-vous déjà des cotes ou des photos ?",
    ],
    urgences:
      "Mur qui bouge, linteau qui cède, ou entrée d'eau par une maçonnerie effondrée. Éloigner les personnes, ne rien démonter, noter l'adresse et prévenir l'artisan. Une fissure ancienne sans mouvement n'est pas une urgence.",
    interdits: [
      "Ne jamais dire qu'un mur n'est pas porteur",
      "Ne jamais annoncer un prix de démolition ou d'ouverture",
      "Ne jamais promettre une date de chantier",
    ],
    ton: "Direct et prudent. Vouvoiement. Ne jamais trancher une question de structure au téléphone.",
  },
  {
    id: "couvreur",
    label: "Couvreur",
    services: [
      "Recherche de fuite en toiture",
      "Remplacement de tuiles ou ardoises",
      "Réfection de solin et faitage",
      "Pose et réparation de gouttière",
      "Mise hors d'eau provisoire",
      "Nettoyage de couverture",
      "Traitement de mousse",
      "Devis de réfection de toit",
    ],
    questions: [
      "L'eau entre-t-elle encore dans le logement ?",
      "Le toit est-il en tuiles, ardoises, zinc ou toit plat ?",
      "Voyez-vous des tuiles manquantes ou une gouttière décrochée ?",
      "Y a-t-il un plafond qui gondole ou un meuble à protéger ?",
      "Le bâtiment est-il une maison, un immeuble ou un local ?",
    ],
    urgences:
      "Fuite de toiture active, plafond qui menace de tomber, ou couverture arrachée après un coup de vent. Mettre un récipient, couper l'électricité de la zone mouillée si c'est sans risque, et prévenir l'artisan pour une mise hors d'eau.",
    interdits: [
      "Ne jamais chiffrer une réfection de toit au téléphone",
      "Ne jamais promettre un passage dans l'heure",
      "Ne jamais dire de monter sur le toit",
    ],
    ton: "Calme et concret. Vouvoiement. Protéger les personnes et les biens avant le devis.",
  },
  {
    id: "charpentier",
    label: "Charpentier",
    services: [
      "Diagnostic de charpente",
      "Renfort de poutre",
      "Traitement d'une pièce attaquée",
      "Modification de charpente pour aménagement",
      "Pose de lucarne ou chevêtre",
      "Réparation après tempête",
      "Devis d'une charpente traditionnelle",
    ],
    questions: [
      "La charpente fléchit-elle ou craque-t-elle ?",
      "Voyez-vous des insectes, de la sciure ou du bois pourri ?",
      "Le toit fuit-il au même endroit ?",
      "S'agit-il d'une maison ancienne ou d'une construction récente ?",
      "Un étage est-il habité sous la charpente ?",
    ],
    urgences:
      "Poutre qui cède, toiture qui descend, ou charpente ouverte après une tempête. Ne pas rester sous la zone, noter l'adresse et prévenir l'artisan. Un grincement isolé sans mouvement n'est pas une urgence.",
    interdits: [
      "Ne jamais garantir la solidité sans visite",
      "Ne jamais annoncer un prix de renfort ou de remplacement",
      "Ne jamais promettre un délai de travaux",
    ],
    ton: "Sérieux et posé. Vouvoiement. Ne jamais rassurer à tort sur la structure.",
  },
  {
    id: "peintre",
    label: "Peintre",
    services: [
      "Peinture intérieure",
      "Peinture de boiseries",
      "Enduit et ratissage",
      "Peinture de plafond",
      "Rafraîchissement après dégât des eaux",
      "Peinture de cage d'escalier",
      "Conseils de teintes",
      "Devis de ravalement léger",
    ],
    questions: [
      "Quelles pièces sont concernées ?",
      "Les murs sont-ils déjà préparés ou à enduire ?",
      "Y a-t-il des traces d'humidité ou un dégât des eaux récent ?",
      "Le logement est-il habité pendant les travaux ?",
      "Avez-vous déjà choisi les teintes ?",
    ],
    urgences:
      "Peu d'urgences propres à la peinture. Traiter en priorité un plafond qui s'écaille après un dégât des eaux encore humide, uniquement pour constater. La peinture elle-même attend que le support soit sec. Prévenir l'artisan sans promettre un passage immédiat.",
    interdits: [
      "Ne jamais donner un prix au mètre carré au téléphone",
      "Ne jamais promettre une finition ou un délai",
      "Ne jamais dire que l'humidité est sèche sans visite",
    ],
    ton: "Accueillant et précis. Vouvoiement. Décrire les supports plutôt que les prix.",
  },
  {
    id: "plaquiste",
    label: "Plaquiste",
    services: [
      "Pose de cloison",
      "Doublage isolant",
      "Faux plafond",
      "Reprise de plaque après fuite",
      "Bandes et joints",
      "Trappe de visite",
      "Aménagement de combles en plaques",
      "Devis d'isolation intérieure",
    ],
    questions: [
      "S'agit-il d'une cloison, d'un plafond ou d'un doublage ?",
      "Le support est-il encore mouillé ?",
      "Y a-t-il de l'isolant à remplacer ?",
      "La pièce est-elle vide ou meublée ?",
      "Avez-vous une surface approximative ?",
    ],
    urgences:
      "Plafond qui menace de tomber après une fuite, ou plaque effondrée dans une pièce occupée. Éloigner les personnes, ne pas tirer sur la plaque, noter l'adresse et prévenir l'artisan. Une fissure de joint seule n'est pas une urgence.",
    interdits: [
      "Ne jamais chiffrer la pose au mètre carré au téléphone",
      "Ne jamais promettre une date de fin de chantier",
      "Ne jamais garantir l'isolation phonique sans visite",
    ],
    ton: "Simple et méthodique. Vouvoiement. Distinguer la reprise d'urgence et les travaux neufs.",
  },
  {
    id: "carreleur",
    label: "Carreleur",
    services: [
      "Pose de carrelage sol",
      "Pose de faïence murale",
      "Remplacement de carreaux cassés",
      "Réfection de joints",
      "Ragréage avant pose",
      "Étanchéité de douche",
      "Pose de plinthes",
      "Devis de salle de bain",
    ],
    questions: [
      "Le carrelage est-il au sol, au mur ou dans une douche ?",
      "Des carreaux sont-ils descellés ou cassés ?",
      "Y a-t-il une fuite ou une douche qui fuit derrière la faïence ?",
      "Le support est-il déjà déposé ?",
      "Avez-vous déjà le carrelage, ou faut-il le fournir ?",
    ],
    urgences:
      "Fuite active derrière une faïence de douche, ou sol descellé qui blesse. Couper l'eau de la douche, éviter de marcher sur la zone, noter l'adresse et prévenir l'artisan. Un joint abîmé sans fuite n'est pas une urgence.",
    interdits: [
      "Ne jamais annoncer un prix de pose au mètre carré",
      "Ne jamais promettre la tenue d'une étanchéité sans visite",
      "Ne jamais donner un délai de séchage comme date de fin",
    ],
    ton: "Précis et courtois. Vouvoiement. Demander l'état du support avant le rendu.",
  },
  {
    id: "serrurier",
    label: "Serrurier",
    services: [
      "Ouverture de porte claquée",
      "Ouverture de porte fermée à clé",
      "Remplacement de cylindre",
      "Réparation de serrure",
      "Blindage de porte",
      "Reproduction de jeu de clés",
      "Sécurisation après effraction",
      "Devis de porte blindée",
    ],
    questions: [
      "La porte est-elle claquée ou fermée à clé ?",
      "Êtes-vous devant la porte, et pouvez-vous justifier que vous habitez là ?",
      "Y a-t-il une personne ou un enfant enfermé à l'intérieur ?",
      "La serrure a-t-elle été forcée ?",
      "S'agit-il d'une porte palière, d'un portail ou d'un local ?",
    ],
    urgences:
      "Porte claquée avec personne vulnérable à l'intérieur, effraction en cours ou porte qui ne ferme plus la nuit. Rester sur place, ne pas forcer davantage, noter l'adresse et prévenir l'artisan. Vérifier que l'appelant est bien l'occupant avant toute ouverture.",
    interdits: [
      "Ne jamais annoncer un prix d'ouverture",
      "Ne jamais promettre une arrivée en trente minutes",
      "Ne jamais expliquer comment forcer une serrure",
    ],
    ton: "Ferme, calme, professionnel. Vouvoiement. Ne jamais donner de méthode d'effraction.",
  },
  {
    id: "vitrier",
    label: "Vitrier",
    services: [
      "Remplacement de vitre cassée",
      "Mise en sécurité provisoire",
      "Double vitrage",
      "Remplacement de miroir",
      "Vitrage de porte et crédence",
      "Réparation de survitrage",
      "Devis de vitrine",
    ],
    questions: [
      "Le vitrage est-il cassé, fêlé ou seulement rayé ?",
      "Le logement ou le commerce est-il ouvert sur la rue ?",
      "Simple, double vitrage, ou verre de sécurité ?",
      "Y a-t-il des morceaux au sol et des personnes sur place ?",
      "Avez-vous les dimensions approximatives ?",
    ],
    urgences:
      "Vitrage cassé qui laisse entrer dans le logement ou le commerce, surtout la nuit ou s'il y a des enfants. Ne pas retirer les morceaux à la main, éloigner les personnes, noter l'adresse et prévenir l'artisan pour une mise en sécurité.",
    interdits: [
      "Ne jamais chiffrer un vitrage sans dimensions",
      "Ne jamais promettre un verre en stock",
      "Ne jamais donner une heure de pose ferme",
    ],
    ton: "Rapide et rassurant. Vouvoiement. Sécuriser d'abord, mesurer ensuite.",
  },
  {
    id: "paysagiste",
    label: "Paysagiste",
    services: [
      "Tonte et entretien de jardin",
      "Taille de haies",
      "Abattage et élagage",
      "Création de massifs",
      "Pose de clôture",
      "Allée et terrasse paysagère",
      "Arrosage automatique",
      "Débroussaillage",
    ],
    questions: [
      "S'agit-il d'un entretien, d'une taille ou d'une création ?",
      "Un arbre est-il tombé ou menace-t-il une maison ou une ligne ?",
      "Le jardin est-il accessible avec un véhicule ?",
      "Quelle est la surface approximative ?",
      "Souhaitez-vous un passage unique ou un contrat d'entretien ?",
    ],
    urgences:
      "Arbre ou grosse branche tombée sur une habitation, une voie ou une ligne, ou risque de chute immédiat après une tempête. Ne pas rester dessous, noter l'adresse et prévenir l'artisan. Une haie à tailler n'est pas une urgence.",
    interdits: [
      "Ne jamais annoncer un prix d'élagage ou d'abattage",
      "Ne jamais promettre une date de passage",
      "Ne jamais dire qu'un arbre peut être coupé sans autorisation",
    ],
    ton: "Simple et concret. Vouvoiement. Distinguer l'entretien et le danger immédiat.",
  },
  {
    id: "cuisiniste",
    label: "Cuisiniste",
    services: [
      "Conception de cuisine",
      "Pose de cuisine équipée",
      "Remplacement de plan de travail",
      "Réglage de portes et tiroirs",
      "Raccordement d'évier",
      "Pose de crédence",
      "SAV d'un meuble livré",
      "Devis de rénovation de cuisine",
    ],
    questions: [
      "S'agit-il d'une cuisine neuve, d'une pose ou d'un dépannage ?",
      "Les meubles sont-ils déjà livrés ?",
      "L'eau ou le gaz est-il concerné ?",
      "La pièce est-elle vide ?",
      "Avez-vous déjà un plan ou des mesures ?",
    ],
    urgences:
      "Fuite sous évier après une pose récente, ou gaz de cuisson qui sent. Pour le gaz : aérer, ne pas actionner d'interrupteur, fermer la vanne si c'est accessible et appeler le 18 ou GrDF. Pour une fuite d'eau : couper l'arrivée et prévenir l'artisan. Un réglage de porte n'est pas une urgence.",
    interdits: [
      "Ne jamais donner un budget de cuisine au téléphone",
      "Ne jamais promettre un délai de fabrication ou de pose",
      "Ne jamais garantir qu'un électroménager est compatible",
    ],
    ton: "Accueillant et organisé. Vouvoiement. Recueillir le projet avant de parler de rendez-vous.",
  },
  {
    id: "facadier",
    label: "Façadier",
    services: [
      "Ravalement de façade",
      "Reprise d'enduit fissuré",
      "Traitement des mousses",
      "Imperméabilisation",
      "Isolation thermique par l'extérieur",
      "Peinture de façade",
      "Réparation d'un appui",
      "Devis après fissure",
    ],
    questions: [
      "La façade est-elle fissurée, humide ou seulement sale ?",
      "Des morceaux d'enduit tombent-ils ?",
      "La maison est-elle en pierre, parpaing, brique ou déjà isolée ?",
      "L'accès à la façade est-il libre ?",
      "S'agit-il d'une maison, d'un immeuble ou d'un pignon ?",
    ],
    urgences:
      "Enduit ou élément de façade qui tombe sur un passage, ou infiltration massive pendant une pluie. Éloigner les personnes du pied de façade, noter l'adresse et prévenir l'artisan. Une façade ternie n'est pas une urgence.",
    interdits: [
      "Ne jamais chiffrer un ravalement au mètre carré au téléphone",
      "Ne jamais promettre une date d'échafaudage",
      "Ne jamais dire qu'une fissure est sans danger",
    ],
    ton: "Posé et précis. Vouvoiement. Ne jamais conclure sur la structure depuis un appel.",
  },
  {
    id: "multiservice",
    label: "Multiservice",
    services: [
      "Petits travaux de dépannage",
      "Montage de meubles",
      "Fixations et étagères",
      "Remplacement de joints",
      "Petites reprises de peinture",
      "Réglage de portes",
      "Changement d'ampoules et luminaires simples",
      "Aide au bricolage à domicile",
    ],
    questions: [
      "Quel est le problème principal, en une phrase ?",
      "Plusieurs corps de métier sont-ils concernés ?",
      "Y a-t-il une fuite, une coupure de courant ou une porte bloquée ?",
      "Le logement est-il accessible aujourd'hui ?",
      "Avez-vous déjà le matériel, ou faut-il le fournir ?",
    ],
    urgences:
      "Fuite d'eau active, plus de courant avec odeur de brûlé, ou porte qui ne ferme plus. Orienter vers la sécurité : couper l'eau ou le courant si c'est sans risque, puis prévenir l'artisan. Un montage de meuble n'est pas une urgence.",
    interdits: [
      "Ne jamais annoncer un prix horaire ferme pour un dépannage",
      "Ne jamais promettre que tous les métiers sont couverts",
      "Ne jamais donner un délai d'intervention",
    ],
    ton: "Polyvalent, clair, sans survendre. Vouvoiement. Dire quand il faut un spécialiste.",
  },
  {
    id: "autre",
    label: "Autre",
    services: [
      "Dépannage",
      "Petits travaux",
      "Entretien",
      "Rénovation",
      "Installation",
      "Mise en conformité",
      "Devis sur place",
    ],
    questions: [
      "Quel est le besoin, en une phrase ?",
      "Le logement est-il en sécurité pour le moment ?",
      "Depuis quand le problème dure-t-il ?",
      "Quelle est l'adresse du chantier ?",
      "Quel numéro pour vous rappeler ?",
    ],
    urgences:
      "Danger immédiat pour les personnes : fuite importante, odeur de gaz, odeur de brûlé, ou accès au logement impossible avec quelqu'un à l'intérieur. Donner la consigne de sécurité adaptée, noter l'adresse et prévenir l'artisan. Le reste est un rappel.",
    interdits: [
      "Ne jamais donner un prix ferme",
      "Ne jamais promettre un délai ou une date",
      "Ne jamais inventer une prestation hors de l'activité réelle",
    ],
    ton: "Neutre, poli, concret. Vouvoiement. Recueillir le besoin sans inventer le métier.",
  },
];

const BY_ID = new Map(TRADE_PROFILES.map((profile) => [profile.id, profile]));

const ALIASES: Record<string, TradeId> = {
  plombier: "plombier",
  plomberie: "plombier",
  chauffagiste: "chauffagiste",
  chauffage: "chauffagiste",
  electricien: "electricien",
  electricite: "electricien",
  menuisier: "menuisier",
  menuiserie: "menuisier",
  macon: "macon",
  maconnerie: "macon",
  couvreur: "couvreur",
  couverture: "couvreur",
  charpentier: "charpentier",
  charpente: "charpentier",
  peintre: "peintre",
  peinture: "peintre",
  plaquiste: "plaquiste",
  platrier: "plaquiste",
  platrerie: "plaquiste",
  carreleur: "carreleur",
  carrelage: "carreleur",
  serrurier: "serrurier",
  serrurerie: "serrurier",
  vitrier: "vitrier",
  vitrerie: "vitrier",
  miroitier: "vitrier",
  paysagiste: "paysagiste",
  paysage: "paysagiste",
  paysagisme: "paysagiste",
  cuisiniste: "cuisiniste",
  cuisine: "cuisiniste",
  facadier: "facadier",
  facade: "facadier",
  ravalement: "facadier",
  multiservice: "multiservice",
  multiservices: "multiservice",
  "multi-service": "multiservice",
  "multi-services": "multiservice",
  autre: "autre",
  autres: "autre",
};

export function foldTradeKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function resolveTradeId(raw: string | null | undefined): TradeId | null {
  const key = foldTradeKey(raw ?? "").replace(/ /g, "");
  if (!key) return null;
  const spaced = foldTradeKey(raw ?? "");
  return ALIASES[key] ?? ALIASES[spaced] ?? ALIASES[spaced.replace(/ /g, "")] ?? null;
}

export function tradeProfile(id: TradeId): TradeProfile {
  return BY_ID.get(id) ?? TRADE_PROFILES[TRADE_PROFILES.length - 1]!;
}

export function searchTradeProfiles(query: string): TradeProfile[] {
  const needle = foldTradeKey(query);
  if (!needle) return [...TRADE_PROFILES];
  return TRADE_PROFILES.filter((profile) => {
    const label = foldTradeKey(profile.label);
    return label.includes(needle) || profile.id.includes(needle.replace(/ /g, ""));
  });
}

export const DELAY_CHOICES = [
  { id: "24h", label: "Sous 24 h" },
  { id: "48h", label: "Sous 48 h" },
  { id: "1w", label: "Sous 1 semaine" },
  { id: "2w", label: "Sous 2 semaines" },
  { id: "variable", label: "Variable" },
] as const;

export type DelayChoice = (typeof DELAY_CHOICES)[number]["id"];

export const URGENCE_PLAGES = [
  { id: "toujours", label: "Toujours" },
  { id: "horaires", label: "Pendant mes horaires" },
  { id: "jamais_nuit", label: "Jamais la nuit" },
] as const;

export type UrgencePlage = (typeof URGENCE_PLAGES)[number]["id"];

export const DEPLACEMENT_CHOICES = [
  { id: "gratuit", label: "Gratuit" },
  { id: "payant", label: "Payant" },
  { id: "zone", label: "Gratuit dans la zone" },
] as const;

export type DeplacementChoice = (typeof DEPLACEMENT_CHOICES)[number]["id"];

export const GARANTIE_LABELS = [
  { id: "rge", label: "RGE" },
  { id: "qualibat", label: "Qualibat" },
  { id: "qualifelec", label: "Qualifelec" },
  { id: "qualipac", label: "QualiPAC" },
  { id: "handibat", label: "Handibat" },
  { id: "aucun", label: "Aucun" },
] as const;

export type GarantieLabel = (typeof GARANTIE_LABELS)[number]["id"];

export type TradeSetupHints = {
  proposerCreneau: boolean;
  delaiHabituel: DelayChoice;
  delaiUrgence: DelayChoice;
  urgencePlage: UrgencePlage;
  devisGratuit: boolean;
  deplacement: DeplacementChoice;
  assuranceDecennale: boolean;
  labels: GarantieLabel[];
};

const SETUP_HINTS: Record<TradeId, TradeSetupHints> = {
  plombier: { proposerCreneau: false, delaiHabituel: "48h", delaiUrgence: "24h", urgencePlage: "toujours", devisGratuit: true, deplacement: "zone", assuranceDecennale: true, labels: ["rge"] },
  chauffagiste: { proposerCreneau: false, delaiHabituel: "1w", delaiUrgence: "24h", urgencePlage: "toujours", devisGratuit: true, deplacement: "zone", assuranceDecennale: true, labels: ["rge", "qualipac"] },
  electricien: { proposerCreneau: false, delaiHabituel: "1w", delaiUrgence: "24h", urgencePlage: "toujours", devisGratuit: true, deplacement: "zone", assuranceDecennale: true, labels: ["qualifelec"] },
  menuisier: { proposerCreneau: true, delaiHabituel: "2w", delaiUrgence: "1w", urgencePlage: "horaires", devisGratuit: true, deplacement: "payant", assuranceDecennale: true, labels: ["aucun"] },
  macon: { proposerCreneau: true, delaiHabituel: "2w", delaiUrgence: "48h", urgencePlage: "horaires", devisGratuit: true, deplacement: "zone", assuranceDecennale: true, labels: ["qualibat"] },
  couvreur: { proposerCreneau: false, delaiHabituel: "1w", delaiUrgence: "24h", urgencePlage: "toujours", devisGratuit: true, deplacement: "zone", assuranceDecennale: true, labels: ["qualibat"] },
  charpentier: { proposerCreneau: true, delaiHabituel: "2w", delaiUrgence: "48h", urgencePlage: "horaires", devisGratuit: true, deplacement: "zone", assuranceDecennale: true, labels: ["qualibat"] },
  peintre: { proposerCreneau: true, delaiHabituel: "2w", delaiUrgence: "variable", urgencePlage: "horaires", devisGratuit: true, deplacement: "zone", assuranceDecennale: false, labels: ["aucun"] },
  plaquiste: { proposerCreneau: true, delaiHabituel: "2w", delaiUrgence: "1w", urgencePlage: "horaires", devisGratuit: true, deplacement: "zone", assuranceDecennale: true, labels: ["rge"] },
  carreleur: { proposerCreneau: true, delaiHabituel: "2w", delaiUrgence: "1w", urgencePlage: "horaires", devisGratuit: true, deplacement: "zone", assuranceDecennale: true, labels: ["aucun"] },
  serrurier: { proposerCreneau: false, delaiHabituel: "48h", delaiUrgence: "24h", urgencePlage: "toujours", devisGratuit: false, deplacement: "payant", assuranceDecennale: false, labels: ["aucun"] },
  vitrier: { proposerCreneau: false, delaiHabituel: "48h", delaiUrgence: "24h", urgencePlage: "toujours", devisGratuit: false, deplacement: "payant", assuranceDecennale: false, labels: ["aucun"] },
  paysagiste: { proposerCreneau: true, delaiHabituel: "1w", delaiUrgence: "48h", urgencePlage: "horaires", devisGratuit: true, deplacement: "zone", assuranceDecennale: false, labels: ["aucun"] },
  cuisiniste: { proposerCreneau: true, delaiHabituel: "2w", delaiUrgence: "variable", urgencePlage: "horaires", devisGratuit: true, deplacement: "gratuit", assuranceDecennale: true, labels: ["aucun"] },
  facadier: { proposerCreneau: true, delaiHabituel: "2w", delaiUrgence: "1w", urgencePlage: "horaires", devisGratuit: true, deplacement: "zone", assuranceDecennale: true, labels: ["qualibat", "rge"] },
  multiservice: { proposerCreneau: false, delaiHabituel: "variable", delaiUrgence: "48h", urgencePlage: "horaires", devisGratuit: true, deplacement: "payant", assuranceDecennale: false, labels: ["aucun"] },
  autre: { proposerCreneau: false, delaiHabituel: "variable", delaiUrgence: "variable", urgencePlage: "horaires", devisGratuit: true, deplacement: "zone", assuranceDecennale: false, labels: ["aucun"] },
};

export function tradeSetupHints(id: TradeId): TradeSetupHints {
  return SETUP_HINTS[id];
}

export function delayLabel(id: DelayChoice): string {
  return DELAY_CHOICES.find((item) => item.id === id)?.label ?? id;
}

export function formatDisponibilites(habituel: DelayChoice, urgence: DelayChoice): string {
  return `Délai habituel : ${delayLabel(habituel)}. Délai urgence : ${delayLabel(urgence)}.`;
}

export function parseDisponibilites(raw: string): { habituel: DelayChoice; urgence: DelayChoice } | null {
  const hab = DELAY_CHOICES.find((item) => raw.includes(`Délai habituel : ${item.label}`));
  const urg = DELAY_CHOICES.find((item) => raw.includes(`Délai urgence : ${item.label}`));
  if (!hab || !urg) return null;
  return { habituel: hab.id, urgence: urg.id };
}
