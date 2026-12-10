import { createContext, useContext, useLayoutEffect } from "react";

/**
 * Le titre du 1er bloc d'une liste Facturation est affiché dans l'en-tête de la feuille
 * (comme « Récents » sur Réception), pas dans le contenu qui défile.
 */
const SheetTitleSetterContext = createContext<((title: string | null) => void) | null>(null);

export const SheetTitleProvider = SheetTitleSetterContext.Provider;

/** Publie `title` dans l'en-tête de la feuille. Renvoie true si l'en-tête l'affiche (le 1er titre du contenu est alors omis). */
export function useHoistedSheetTitle(title: string | null): boolean {
  const setTitle = useContext(SheetTitleSetterContext);
  useLayoutEffect(() => {
    if (!setTitle || title === null) return;
    setTitle(title);
    return () => setTitle(null);
  }, [setTitle, title]);
  return setTitle !== null && title !== null;
}
