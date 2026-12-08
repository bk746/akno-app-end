import type { InputHTMLAttributes, Ref } from "react";
import { ListGroup } from "./ListGroup";
import "./TextField.css";

type TextFieldProps = {
  label?: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  multiline?: boolean;
  maxLength?: number;
  showCount?: boolean;
  clearable?: boolean;
  placeholder?: string;
  type?: string;
  inputMode?: InputHTMLAttributes<HTMLInputElement>["inputMode"];
  autoComplete?: string;
  autoCapitalize?: "off" | "none" | "on" | "sentences" | "words" | "characters";
  autoCorrect?: string;
  spellCheck?: boolean;
  ariaLabel?: string;
  onBlur?: () => void;
  inputRef?: Ref<HTMLInputElement>;
  minRows?: number;
};

export function TextField({
  label,
  hint,
  value,
  onChange,
  error,
  multiline,
  maxLength,
  showCount,
  clearable = true,
  placeholder,
  type = "text",
  inputMode,
  autoComplete,
  autoCapitalize,
  autoCorrect,
  spellCheck,
  ariaLabel,
  onBlur,
  inputRef,
  minRows,
}: TextFieldProps) {
  const canClear = clearable && !multiline && value.length > 0;

  return (
    <div className="ui-textfield">
      {label ? <span className="ui-textfield__label">{label}</span> : null}
      {hint ? <p className="ui-textfield__hint">{hint}</p> : null}
      <ListGroup>
        <div className="ui-textfield__row">
          {multiline ? (
            <textarea
              className="ui-textfield__textarea"
              style={minRows ? { minHeight: `${minRows * 22}px` } : undefined}
              value={value}
              maxLength={maxLength}
              placeholder={placeholder}
              autoComplete={autoComplete}
              autoCapitalize={autoCapitalize}
              autoCorrect={autoCorrect}
              spellCheck={spellCheck}
              aria-label={ariaLabel ?? label}
              aria-invalid={error ? true : undefined}
              onChange={(event) => onChange(event.target.value)}
              onBlur={onBlur}
            />
          ) : (
            <input
              ref={inputRef}
              className="ui-textfield__input"
              type={type}
              inputMode={inputMode}
              autoComplete={autoComplete}
              autoCapitalize={autoCapitalize}
              autoCorrect={autoCorrect}
              spellCheck={spellCheck}
              value={value}
              maxLength={maxLength}
              placeholder={placeholder}
              aria-label={ariaLabel ?? label}
              aria-invalid={error ? true : undefined}
              onChange={(event) => onChange(event.target.value)}
              onBlur={onBlur}
            />
          )}
          {canClear ? (
            <button
              type="button"
              className="ui-textfield__clear"
              aria-label="Effacer"
              onClick={() => onChange("")}
            >
              ×
            </button>
          ) : null}
        </div>
      </ListGroup>
      {error ? (
        <p className="ui-textfield__error" role="alert">
          {error}
        </p>
      ) : null}
      {multiline && showCount && maxLength ? (
        <span className="ui-textfield__count">
          {value.length}/{maxLength}
        </span>
      ) : null}
    </div>
  );
}