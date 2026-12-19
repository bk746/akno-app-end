import { useLayoutEffect, useRef, useState, type Ref } from "react";
import { Trash2 } from "lucide-react";
import "./EditableListRow.css";

export type EditableField = {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  ariaLabel: string;
  maxLength?: number;
  inputRef?: Ref<HTMLTextAreaElement>;
  faqRole?: "question" | "answer";
};

const SWIPE_REVEAL = 88;
const SWIPE_THRESHOLD = 44;

function syncTextareaHeight(textarea: HTMLTextAreaElement) {
  textarea.style.height = "0px";
  textarea.style.height = `${textarea.scrollHeight}px`;
}

function AutoGrowTextarea({
  value,
  onChange,
  onBlur,
  onFocus,
  placeholder,
  ariaLabel,
  maxLength,
  inputRef,
  faqRole,
  fieldName,
  singleLine,
}: EditableField & {
  onFocus: () => void;
  fieldName: string;
  singleLine: boolean;
}) {
  const localRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    if (singleLine) return;
    const el = localRef.current;
    if (el) syncTextareaHeight(el);
  }, [value, singleLine]);

  const className = [
    "ui-editable-list-row__field",
    singleLine ? " ui-editable-list-row__field--single" : "",
    faqRole === "question" ? " ui-editable-list-row__field--faq-q" : "",
    faqRole === "answer" ? " ui-editable-list-row__field--faq-a" : "",
  ]
    .join("")
    .trim();

  return (
    <textarea
      ref={(node) => {
        localRef.current = node;
        if (typeof inputRef === "function") inputRef(node);
        else if (inputRef && "current" in inputRef) {
          (inputRef as { current: HTMLTextAreaElement | null }).current = node;
        }
        if (node && !singleLine) syncTextareaHeight(node);
      }}
      className={className}
      rows={1}
      name={fieldName}
      value={value}
      maxLength={maxLength}
      placeholder={placeholder}
      autoComplete="off"
      autoCapitalize="sentences"
      autoCorrect="on"
      data-form-type="other"
      aria-label={ariaLabel}
      onFocus={onFocus}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}

type EditableListRowProps = {
  fieldKey: string;
  fields: EditableField[];
  onDelete: () => void;
  deleteAriaLabel: string;
  faq?: boolean;
  /** Icône poubelle visible à droite (1 tap), en plus du swipe iOS. */
  inlineDelete?: boolean;
};

export function EditableListRow({
  fieldKey,
  fields,
  onDelete,
  deleteAriaLabel,
  faq,
  inlineDelete = false,
}: EditableListRowProps) {
  const [focused, setFocused] = useState(false);
  const [offset, setOffset] = useState(0);
  const dragStartX = useRef<number | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const stacked = fields.length > 1 || faq;
  const singleLine = fields.length === 1 && !faq;

  const handleBlur = () => {
    window.setTimeout(() => {
      const root = wrapRef.current;
      if (root?.contains(document.activeElement)) return;
      setFocused(false);
      setOffset(0);
    }, 0);
  };

  const onFieldBlur = (fieldBlur?: () => void) => {
    fieldBlur?.();
    handleBlur();
  };

  const onTouchStart = (clientX: number) => {
    dragStartX.current = clientX;
  };

  const onTouchMove = (clientX: number) => {
    if (dragStartX.current === null) return;
    const delta = dragStartX.current - clientX;
    setOffset(Math.min(SWIPE_REVEAL, Math.max(0, delta)));
  };

  const onTouchEnd = () => {
    setOffset((current) => (current >= SWIPE_THRESHOLD ? SWIPE_REVEAL : 0));
    dragStartX.current = null;
  };

  const clearFields = () => {
    fields.forEach((field) => field.onChange(""));
  };

  const hasText = fields.some((field) => field.value.length > 0);

  const revealDelete = offset > 0;

  return (
    <div className="ui-editable-list-row-wrap" ref={wrapRef}>
      <div
        className="ui-editable-list-row__revealed"
        style={{
          transform: `translate3d(${SWIPE_REVEAL - offset}px, 0, 0)`,
          visibility: revealDelete ? "visible" : "hidden",
          pointerEvents: revealDelete ? "auto" : "none",
        }}
        aria-hidden={!revealDelete}
      >
        <button
          type="button"
          className="ui-editable-list-row__swipe-delete"
          aria-label={deleteAriaLabel}
          onClick={() => {
            setOffset(0);
            onDelete();
          }}
        >
          Supprimer
        </button>
      </div>
      <div
        className={`ui-editable-list-row${stacked ? " ui-editable-list-row--stacked" : ""}${faq ? " ui-editable-list-row--faq" : ""}${inlineDelete ? " ui-editable-list-row--inline-delete" : ""}`}
        style={{
          transform: offset > 0 ? `translate3d(-${offset}px, 0, 0)` : undefined,
        }}
        onTouchStart={(event) => onTouchStart(event.touches[0]?.clientX ?? 0)}
        onTouchMove={(event) => onTouchMove(event.touches[0]?.clientX ?? 0)}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
      >
        <div className="ui-editable-list-row__fields">
          {fields.map((field, index) => (
            <AutoGrowTextarea
              key={index}
              {...field}
              fieldName={`akno-f-${fieldKey}-${index}`}
              singleLine={singleLine}
              onFocus={() => setFocused(true)}
              onBlur={() => onFieldBlur(field.onBlur)}
            />
          ))}
        </div>
        {focused && hasText ? (
          <button
            type="button"
            className="ui-editable-list-row__clear"
            aria-label="Effacer"
            onMouseDown={(event) => event.preventDefault()}
            onClick={clearFields}
          >
            ×
          </button>
        ) : null}
        {inlineDelete ? (
          <button
            type="button"
            className="ui-editable-list-row__inline-delete"
            aria-label={deleteAriaLabel}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setOffset(0);
              onDelete();
            }}
          >
            <Trash2 size={17} strokeWidth={1.75} aria-hidden />
          </button>
        ) : null}
      </div>
    </div>
  );
}