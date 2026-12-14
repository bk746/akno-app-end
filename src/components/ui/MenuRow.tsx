/* AD-103 · le choix s'ouvre dans une feuille d'action iOS animée (entrée/sortie en ressort, voile en
   fondu, coche sur la valeur active) au lieu du <select> natif qui apparaissait d'un coup. */
import { useRef, useState } from "react";
import { IosActionSheet } from "./IosActionSheet";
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
  const [pickerOpen, setPickerOpen] = useState(false);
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
      <button
        type="button"
        className="ui-menu-row__select"
        disabled={disabled}
        aria-label={`${ariaLabel ?? label} : ${display}`}
        aria-haspopup="dialog"
        aria-expanded={pickerOpen}
        aria-invalid={error ? true : undefined}
        onClick={() => {
          if (disabled) return;
          const active = document.activeElement;
          if (active instanceof HTMLElement && active !== document.body) active.blur();
          setFocusWithin(true);
          setPickerOpen(true);
        }}
      />
      <IosActionSheet
        open={pickerOpen}
        variant="picker"
        title={label}
        actions={options.map((option) => ({
          label: option.label,
          checked: option.value === value,
          onSelect: () => {
            setPickerOpen(false);
            setFocusWithin(false);
            if (option.value !== value) onChange(option.value);
          },
        }))}
        onCancel={() => {
          setPickerOpen(false);
          setFocusWithin(false);
        }}
      />
    </div>
  );
}