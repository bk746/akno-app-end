import type { LucideIcon } from "lucide-react";
import {
  Bell,
  Building2,
  Calendar,
  CheckSquare,
  FileText,
  HardHat,
  Phone,
  Receipt,
  UserRound,
  Users,
} from "lucide-react";
import "./FacturationSheetEmpty.css";

type EmptyPreset = {
  title: string;
  help: string;
  icon: LucideIcon;
};

const BY_SEGMENT: EmptyPreset[] = [
  {
    title: "Aucun devis",
    help: "Créez un devis avec le bouton + en haut de la feuille.",
    icon: FileText,
  },
  {
    title: "Aucune facture",
    help: "Émettez une facture depuis un devis signé ou le bouton +.",
    icon: Receipt,
  },
  {
    title: "Aucune relance",
    help: "Les relances automatiques et manuelles apparaîtront ici.",
    icon: Bell,
  },
];

export type FacturationSheetEmptyProps =
  | { segment: number; compact?: boolean }
  | {
      title: string;
      help: string;
      icon?: LucideIcon;
      compact?: boolean;
    };

export function FacturationSheetEmpty(props: FacturationSheetEmptyProps) {
  const compact = props.compact === true;
  const preset: EmptyPreset =
    "segment" in props
      ? (BY_SEGMENT[props.segment] ?? BY_SEGMENT[1]!)
      : {
          icon: props.icon ?? FileText,
          title: props.title,
          help: props.help,
        };
  const Icon = preset.icon;

  return (
    <div
      className={
        compact
          ? "facturation-sheet-empty facturation-sheet-empty--compact"
          : "facturation-sheet-empty"
      }
      role="status"
    >
      <Icon
        className="facturation-sheet-empty__icon"
        size={compact ? 22 : 28}
        strokeWidth={1.75}
        aria-hidden
      />
      <p className="facturation-sheet-empty__title">{preset.title}</p>
      <p className="facturation-sheet-empty__help">{preset.help}</p>
    </div>
  );
}

export const sheetEmptyPresets = {
  receptionRecent: {
    title: "Aucun appel",
    help: "Les appels pris par la réceptionniste s'afficheront ici.",
    icon: Phone,
  },
  receptionRecall: {
    title: "Aucun appel à rappeler",
    help: "Les demandes de rappel apparaîtront dans cet onglet.",
    icon: Phone,
  },
  chantier: {
    title: "Aucun chantier en cours",
    help: "Ajoutez un chantier depuis la carte ou le bouton +.",
    icon: HardHat,
  },
  client: {
    title: "Aucun client",
    help: "Ajoutez un client avec le bouton + en bas de la liste.",
    icon: UserRound,
  },
  agendaRdv: {
    title: "Aucun rendez-vous",
    help: "Planifiez un rendez-vous avec le bouton + de l'agenda.",
    icon: Calendar,
  },
  agendaTask: {
    title: "Aucune tâche",
    help: "Ajoutez une tâche pour structurer votre journée.",
    icon: CheckSquare,
  },
  team: {
    title: "Aucun membre d'équipe",
    help: "Invitez vos salariés avec le bouton ci-dessus.",
    icon: Users,
  },
  account: {
    title: "Complétez votre compte",
    help: "Renseignez votre entreprise dans Organisation → Entreprise.",
    icon: Building2,
  },
} as const;