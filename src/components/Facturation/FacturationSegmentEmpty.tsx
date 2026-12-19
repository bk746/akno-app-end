/** Ligne vide sous un segment Facturation (compteur à 0). */
export function FacturationSegmentEmpty({ label }: { label: string }) {
  return (
    <p
      style={{
        margin: 0,
        padding: "32px 20px 12px",
        textAlign: "center",
        color: "#8e8e93",
        fontSize: 15,
        lineHeight: 1.35,
      }}
      role="status"
    >
      {label}
    </p>
  );
}