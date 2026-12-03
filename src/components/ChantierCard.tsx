import { getStatus, type Chantier } from "../store/chantiers";
import "./ChantierCard.css";

const STATUS_BAR_COLOR = {
  "En cours": "#007AFF",
  "En retard": "#FF9500",
  "À venir": "#8E8E93",
} as const;

type SheetStatus = keyof typeof STATUS_BAR_COLOR;

function cityFromAdresse(adresse: string) {
  const parts = adresse.split(",").map((s) => s.trim());
  if (parts.length < 2) return adresse.trim();
  const last = parts[parts.length - 1] ?? "";
  const city = last.replace(/^\d{5}\s*/, "").trim();
  return city || last;
}

function clientCityLine(chantier: Chantier) {
  const city = cityFromAdresse(chantier.adresse || chantier.address);
  return `${chantier.client} · ${city}`;
}

type ChantierSheetRowProps = {
  chantier: Chantier;
};

function ChantierSheetRow({ chantier }: ChantierSheetRowProps) {
  const status = getStatus(chantier);
  const barColor =
    status in STATUS_BAR_COLOR
      ? STATUS_BAR_COLOR[status as SheetStatus]
      : STATUS_BAR_COLOR["À venir"];
  const pct = Math.min(100, Math.max(0, chantier.progress));

  return (
    <li className="chantier-sheet-row">
      <button type="button" className="chantier-sheet-row__hit">
        <div className="chantier-sheet-row__line1">
          <p className="chantier-sheet-row__title">{chantier.title}</p>
          <span className="chantier-sheet-row__pct">{pct} %</span>
        </div>
        <div className="chantier-sheet-row__line2">
          <span className="chantier-sheet-row__meta">
            {clientCityLine(chantier)}
          </span>
          {status === "En retard" ? (
            <span className="chantier-sheet-row__late">En retard</span>
          ) : null}
        </div>
        <div className="chantier-sheet-row__line3">
          <span className="chantier-sheet-row__track" aria-hidden>
            {pct > 0 ? (
              <span
                className="chantier-sheet-row__fill"
                style={{ width: `${pct}%`, backgroundColor: barColor }}
              />
            ) : null}
          </span>
        </div>
      </button>
    </li>
  );
}

export type ChantierSheetListProps = {
  chantiers: Chantier[];
};

/** Liste épurée dans la feuille Chantier (sous « Chantiers en cours »). */
export function ChantierSheetList({ chantiers }: ChantierSheetListProps) {
  const rows = chantiers.filter((c) => getStatus(c) !== "Terminé");
  if (rows.length === 0) {
    return null;
  }
  return (
    <ul className="chantier-sheet-list">
      {rows.map((c) => (
        <ChantierSheetRow key={c.id} chantier={c} />
      ))}
    </ul>
  );
}