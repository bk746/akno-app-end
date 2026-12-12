/* AD-74b · Enveloppe de PushPage (verrouillée, inchangée) : onClose rendu STABLE.
   PushPage relance son animation d'entrée dès que son effet principal se ré-exécute, et cet effet dépend
   de onClose. Un onClose en ligne (`() => setX(null)`) change à chaque rendu du parent : le moindre
   rendu (préchargement différé, identité, compte, session confirmée…) rejouait l'arrivée de la page
   ouverte. Ici, onClose garde la même identité pour toute la vie du composant et appelle toujours la
   dernière version reçue. Mêmes props, même rendu. */
import { useCallback, useLayoutEffect, useRef } from "react";
import { PushPage as BasePushPage, type PushPageProps } from "./PushPage/PushPage";

export type { PushPageProps };

export function PushPage({ onClose, ...rest }: PushPageProps) {
  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  });
  const stableOnClose = useCallback(() => {
    onCloseRef.current();
  }, []);
  return <BasePushPage {...rest} onClose={stableOnClose} />;
}
