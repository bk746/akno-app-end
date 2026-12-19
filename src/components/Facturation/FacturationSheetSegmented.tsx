import { useEffect, useMemo, useState } from "react";
import { hapticTap } from "../ClientFiche/haptics";
import "./FacturationSheetSegmented.css";
import "./FacturationSheetList.css";

export type FacturationSheetSegment<T extends string> = {
  id: T;
  label: string;
  count: number;
  newCount?: number;
};

export function useFacturationSegment<T extends string>(
  segments: readonly FacturationSheetSegment<T>[],
): [T, (id: T) => void] {
  const first = segments[0]?.id;
  const [picked, setPicked] = useState<T | null>(null);
  const value = useMemo(() => {
    if (picked && segments.some((s) => s.id === picked)) return picked;
    return first as T;
  }, [first, picked, segments]);

  useEffect(() => {
    if (picked && !segments.some((s) => s.id === picked)) {
      setPicked(null);
    }
  }, [picked, segments]);

  return [value, setPicked];
}

export function FacturationSheetSegmented<T extends string>({
  segments,
  value,
  onChange,
  ariaLabel,
}: {
  segments: readonly FacturationSheetSegment<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel: string;
}) {
  if (segments.length === 0) return null;
  const cols = segments.length;
  const index = Math.max(0, segments.findIndex((s) => s.id === value));

  return (
    <div
      className="facturation-sheet-seg"
      role="tablist"
      aria-label={ariaLabel}
      style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}
    >
      <span
        className="facturation-sheet-seg__thumb"
        aria-hidden
        style={{
          width: `calc((100% - 4px) / ${cols})`,
          transform: `translateX(${index * 100}%)`,
        }}
      />
      {segments.map((s) => (
        <button
          key={s.id}
          type="button"
          role="tab"
          aria-selected={s.id === value}
          className={
            "facturation-sheet-seg__btn facturation-sheet-seg__btn--nowrap" +
            (s.id === value ? " facturation-sheet-seg__btn--on" : "")
          }
          onClick={() => {
            if (s.id === value) return;
            void hapticTap("select");
            onChange(s.id);
          }}
        >
          <span className="facturation-sheet-seg__label">{s.label}</span>
          <span className="facturation-sheet-seg__count" aria-hidden>
            {s.count}
          </span>
          {(s.newCount ?? 0) > 0 ? (
            <span className="facturation-sheet-seg__new-badge" aria-label="Nouveaux">
              {s.newCount}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}