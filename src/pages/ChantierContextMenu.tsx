import { useMemo, type ReactNode } from "react";
import { Pencil, Star, Trash2 } from "lucide-react";
import type { Chantier } from "../store/chantiers";
import {
  IosContextMenu,
  IosDeleteConfirm,
  type IosContextMenuAnchor,
} from "../components/ui/IosContextMenu";
import "./ChantierContextMenu.css";

export type ChantierContextMenuAnchor = {
  chantier: Chantier;
  rect: DOMRect;
  card: ReactNode;
};

type ChantierContextMenuProps = {
  anchor: ChantierContextMenuAnchor | null;
  onClose: () => void;
  onExitComplete: () => void;
  onOpenChantier: (chantier: Chantier) => void;
  onEdit: (chantier: Chantier) => void;
  onToggleFavorite: (chantier: Chantier) => void;
  onDelete: (chantier: Chantier) => void;
};

/** Menu contextuel des cartes Chantier : s'appuie sur le menu iOS partagé. */
export function ChantierContextMenu({
  anchor,
  onClose,
  onExitComplete,
  onOpenChantier,
  onEdit,
  onToggleFavorite,
  onDelete,
}: ChantierContextMenuProps) {
  const menuAnchor = useMemo((): IosContextMenuAnchor | null => {
    if (!anchor) return null;
    const { chantier } = anchor;
    const favori = Boolean(chantier.favori);
    return {
      key: chantier.id,
      rect: anchor.rect,
      card: anchor.card,
      cardLabel: `Ouvrir ${chantier.title}`,
      menuLabel: "Actions chantier",
      onOpenCard: () => onOpenChantier(chantier),
      items: [
        {
          key: "edit",
          label: "Modifier",
          icon: <Pencil size={20} strokeWidth={2} aria-hidden />,
          onSelect: () => onEdit(chantier),
        },
        {
          key: "favorite",
          label: favori ? "Retirer des favoris" : "Ajouter aux favoris",
          icon: (
            <Star
              size={20}
              strokeWidth={2}
              fill={favori ? "currentColor" : "none"}
              aria-hidden
            />
          ),
          onSelect: () => onToggleFavorite(chantier),
        },
        {
          key: "delete",
          label: "Supprimer",
          destructive: true,
          icon: <Trash2 size={20} strokeWidth={2} aria-hidden />,
          onSelect: () => onDelete(chantier),
        },
      ],
    };
    // Les rappels sont figés à l'ouverture, comme l'ancien menu (session).
  }, [anchor]);

  return (
    <IosContextMenu
      anchor={menuAnchor}
      onClose={onClose}
      onExitComplete={onExitComplete}
    />
  );
}

type DeleteConfirmProps = {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export function ChantierDeleteConfirm({
  open,
  onCancel,
  onConfirm,
}: DeleteConfirmProps) {
  return (
    <IosDeleteConfirm
      open={open}
      title="Supprimer ce chantier ?"
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}
