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
}: MenuRowProps) {
  const selected = options.find((option) => option.value === value);
  const display = selected?.label ?? placeholder;

  return (
    <div className={`ui-menu-row${error ? " ui-menu-row--error" : ""}`} data-disabled={disabled ? "" : undefined}>
      <span className="ui-menu-row__label">{label}</span>
      <span className={`ui-menu-row__value${selected ? "" : " ui-menu-row__value--placeholder"}`}>
        {display}
      </span>
      <span className="ui-menu-row__chevrons" aria-hidden>
        <span className="ui-menu-row__chevron ui-menu-row__chevron--up" />
        <span className="ui-menu-row__chevron ui-menu-row__chevron--down" />
      </span>
      <select
        className="ui-menu-row__select"
        value={value ?? ""}
        disabled={disabled}
        aria-label={ariaLabel ?? label}
        aria-invalid={error ? true : undefined}
        onChange={(event) => {
          const next = event.target.value;
          if (next) onChange(next);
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