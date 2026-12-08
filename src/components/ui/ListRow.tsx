import type { ReactNode } from "react";
import "./ListRow.css";

export type ListRowAccessory = "chevron" | "check" | "switch" | "none";

type ListRowProps = {
  label?: ReactNode;
  sublabel?: ReactNode;
  value?: ReactNode;
  icon?: ReactNode;
  accessory?: ListRowAccessory;
  selected?: boolean;
  onPress?: () => void;
  destructive?: boolean;
  switchOn?: boolean;
  onSwitchChange?: (on: boolean) => void;
  switchAriaLabel?: string;
  trailing?: ReactNode;
  children?: ReactNode;
  className?: string;
};

export function ListRow({
  label,
  sublabel,
  value,
  icon,
  accessory = "none",
  selected,
  onPress,
  destructive,
  switchOn,
  onSwitchChange,
  switchAriaLabel,
  trailing,
  children,
  className,
}: ListRowProps) {
  const pressable = Boolean(onPress) && accessory !== "switch";
  const Tag = pressable ? "button" : "div";

  const showCheck = accessory === "check" && selected;

  return (
    <Tag
      type={pressable ? "button" : undefined}
      className={`ui-list-row${pressable ? " ui-list-row--pressable" : ""}${className ? ` ${className}` : ""}`}
      onClick={pressable ? onPress : undefined}
    >
      {icon ? <span className="ui-list-row__icon">{icon}</span> : null}
      <div className="ui-list-row__main">
        {children ??
          (label ? (
            <span
              className={`ui-list-row__label${destructive ? " ui-list-row__label--destructive" : ""}`}
            >
              {label}
            </span>
          ) : null)}
        {sublabel ? <span className="ui-list-row__sublabel">{sublabel}</span> : null}
      </div>
      {value ? <span className="ui-list-row__value">{value}</span> : null}
      {trailing ? <span className="ui-list-row__trailing">{trailing}</span> : null}
      {accessory === "switch" ? (
        <label className="ui-list-row__switch" onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={Boolean(switchOn)}
            aria-label={switchAriaLabel}
            onChange={(event) => onSwitchChange?.(event.target.checked)}
          />
          <span className="ui-list-row__switch-track" aria-hidden />
        </label>
      ) : null}
      {accessory === "chevron" ? (
        <span className="ui-list-row__accessory" aria-hidden>
          <span className="ui-list-row__chevron" />
        </span>
      ) : null}
      {showCheck ? (
        <span className="ui-list-row__accessory ui-list-row__check" aria-hidden>
          ✓
        </span>
      ) : null}
    </Tag>
  );
}