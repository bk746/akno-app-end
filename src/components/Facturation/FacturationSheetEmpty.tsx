import "./FacturationSheetEmpty.css";

const MESSAGES = [
  "Aucun devis pour l'instant",
  "Aucune facture pour l'instant",
  "Aucune relance pour l'instant",
] as const;

export function FacturationSheetEmpty({ segment }: { segment: number }) {
  const message = MESSAGES[segment] ?? MESSAGES[1];
  return <p className="facturation-sheet-empty">{message}</p>;
}