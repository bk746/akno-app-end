import { useRef, useState } from "react";
import "./MenuRow.css";

export type MenuRowOption = {
  value: string;
  label: string;
};

type MenuRowProps = {
  label: string;
  value: string | null;
  options: readonly MenuRowOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  error?: string | null;
  /** Libellé affiché si la valeur est absente des options (valeur contrôlée). */
  valueLabel?: string | null;
};

export function MenuRow({
  label,
  value,
  options,
  onChange,
  placeholder = "Choisir",
  ariaLabel,
  disabled,
  error,
  valueLabel,
}: MenuRowProps) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [focusWithin, setFocusWithin] = useState(false);
  const selected = options.find((option) => option.value === value);
  const hasValue = Boolean(value && value.length > 0);
  const resolvedLabel =
    selected?.label ?? (hasValue ? valueLabel?.trim() : undefined);
  const display = resolvedLabel || placeholder;
  const showPlaceholderStyle = !resolvedLabel;

  return (
    <div
      ref={rowRef}
      className={[
        "ui-menu-row",
        error ? "ui-menu-row--error" : "",
        focusWithin ? "ui-menu-row--focus" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-disabled={disabled ? "" : undefined}
    >
      <span className="ui-menu-row__label">{label}</span>
      <span
        className={`ui-menu-row__value${showPlaceholderStyle ? " ui-menu-row__value--placeholder" : ""}`}
      >
        {display}
      </span>
      <span className="ui-menu-row__chevrons" aria-hidden>
        <span className="ui-menu-row__chevron ui-menu-row__chevron--up" />
        <span className="ui-menu-row__chevron ui-menu-row__chevron--down" />
      </span>
      <select
        className="ui-menu-row__select"
        value={hasValue ? value! : ""}
        disabled={disabled}
        aria-label={ariaLabel ?? label}
        aria-invalid={error ? true : undefined}
        onFocus={() => setFocusWithin(true)}
        onBlur={() => setFocusWithin(false)}
        onChange={(event) => {
          const next = event.target.value;
          if (next) onChange(next);
          event.currentTarget.blur();
          setFocusWithin(false);
        }}
      >
        <option value="" disabled>
          {placeholder}
        </option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}