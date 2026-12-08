import "./DayPillStrip.css";

export type DayPillItem = {
  id: string;
  label: string;
  on: boolean;
  ariaLabel: string;
};

type DayPillStripProps = {
  items: DayPillItem[];
  onToggle: (id: string) => void;
};

export function DayPillStrip({ items, onToggle }: DayPillStripProps) {
  return (
    <div className="ui-day-pill-strip" role="group" aria-label="Jours ouverts">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className={`ui-day-pill${item.on ? " ui-day-pill--on" : ""}`}
          aria-label={item.ariaLabel}
          aria-pressed={item.on}
          onClick={() => onToggle(item.id)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}