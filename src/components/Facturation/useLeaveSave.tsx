/* AD-97 · Rien ne se perd en quittant un sous-écran de réglages.
   - Retour (flèche), retour par glissement, fermeture de la page, passage en arrière-plan :
     les modifications valides sont enregistrées automatiquement (comme Réglages iOS).
   - Saisie invalide (champ obligatoire vide…) : feuille d'action iOS « Enregistrer les modifications ? »
     avec Enregistrer / Ne pas enregistrer / Annuler, et le retour par glissement est retenu. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { IosActionSheet } from "../ui/IosActionSheet";
import { useReglagesLeaveGuard, useReglagesNav } from "./ReglagesInternalNav";

export type LeaveSaveOptions = {
  /** Valeur affichée (brouillon). Comparée en JSON. */
  value: unknown;
  /** Valeur enregistrée (à l'ouverture ou au début de « Modifier »). */
  baseline: unknown;
  /** false : rien à garder (ex. pas en mode Modifier). */
  active?: boolean;
  /** false : la saisie n'est pas enregistrable telle quelle (validation). */
  canSave?: boolean;
  /** Enregistre sans quitter l'écran. */
  save: () => void;
  /** « Ne pas enregistrer » : revient à la valeur enregistrée. */
  discard?: () => void;
  /** « Enregistrer » choisi alors que la saisie est invalide : afficher les erreurs. */
  onInvalid?: () => void;
};

export function useLeaveSave(o: LeaveSaveOptions): {
  /** À brancher sur la flèche Retour. */
  leave: () => void;
  /** À appeler après un enregistrement explicite (OK) pour ne pas réenregistrer en quittant. */
  markSaved: () => void;
  dirty: boolean;
  sheet: ReactNode;
} {
  const nav = useReglagesNav();
  const valueJson = JSON.stringify(o.value ?? null);
  const baselineJson = JSON.stringify(o.baseline ?? null);
  const lastSavedRef = useRef<string | null>(null);
  const discardedRef = useRef(false);
  const dirty =
    (o.active ?? true) && valueJson !== baselineJson && valueJson !== lastSavedRef.current;
  const stateRef = useRef({
    dirty,
    valueJson,
    canSave: o.canSave ?? true,
    save: o.save,
    discard: o.discard,
    onInvalid: o.onInvalid,
  });
  stateRef.current = {
    dirty,
    valueJson,
    canSave: o.canSave ?? true,
    save: o.save,
    discard: o.discard,
    onInvalid: o.onInvalid,
  };
  const [ask, setAsk] = useState(false);

  const pendingChanges = useCallback(() => {
    const s = stateRef.current;
    return s.dirty && lastSavedRef.current !== s.valueJson && !discardedRef.current;
  }, []);

  /** Enregistre si besoin ; renvoie false si la saisie est invalide. */
  const persist = useCallback((): boolean => {
    const s = stateRef.current;
    if (!pendingChanges()) return true;
    if (!s.canSave) return false;
    lastSavedRef.current = s.valueJson;
    s.save();
    return true;
  }, [pendingChanges]);

  const leave = useCallback(() => {
    if (persist()) {
      nav.pop();
      return;
    }
    setAsk(true);
  }, [nav, persist]);

  useReglagesLeaveGuard(() => {
    if (persist()) return true;
    setAsk(true);
    return false;
  });

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") persist();
    };
    const onPageHide = () => persist();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
      /* Démontage (page Réglages fermée, retour par glissement) : on garde ce qui est valide. */
      persist();
    };
  }, [persist]);

  const markSaved = useCallback(() => {
    lastSavedRef.current = stateRef.current.valueJson;
  }, []);

  const sheet = (
    <IosActionSheet
      open={ask}
      title="Enregistrer les modifications ?"
      actions={[
        {
          label: "Enregistrer",
          bold: true,
          onSelect: () => {
            setAsk(false);
            if (persist()) nav.pop();
            else stateRef.current.onInvalid?.();
          },
        },
        {
          label: "Ne pas enregistrer",
          destructive: true,
          onSelect: () => {
            setAsk(false);
            discardedRef.current = true;
            stateRef.current.discard?.();
            nav.pop();
          },
        },
      ]}
      onCancel={() => setAsk(false)}
    />
  );

  return { leave, markSaved, dirty, sheet };
}

/** « Annuler » avec des modifications : feuille iOS « Ignorer les modifications » / « Continuer la modification ». */
export function useDiscardConfirm(): {
  confirmDiscard: (dirty: boolean, onDiscard: () => void) => void;
  sheet: ReactNode;
} {
  const [pending, setPending] = useState<(() => void) | null>(null);
  const confirmDiscard = useCallback((dirty: boolean, onDiscard: () => void) => {
    if (!dirty) {
      onDiscard();
      return;
    }
    setPending(() => onDiscard);
  }, []);
  const sheet = (
    <IosActionSheet
      open={pending !== null}
      title="Ignorer les modifications ?"
      actions={[
        {
          label: "Ignorer les modifications",
          destructive: true,
          onSelect: () => {
            const fn = pending;
            setPending(null);
            fn?.();
          },
        },
      ]}
      cancelLabel="Continuer la modification"
      onCancel={() => setPending(null)}
    />
  );
  return { confirmDiscard, sheet };
}
