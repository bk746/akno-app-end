import { useLayoutEffect, useRef, type Ref } from "react";
import "./EditableListRow.css";

type EditableField = {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  ariaLabel: string;
  maxLength?: number;
  inputRef?: Ref<HTMLTextAreaElement>;
};

function syncTextareaHeight(textarea: HTMLTextAreaElement) {
  textarea.style.height = "0px";
  textarea.style.height = `${textarea.scrollHeight}px`;
}

function AutoGrowTextarea({
  value,
  onChange,
  onBlur,
  placeholder,
  ariaLabel,
  maxLength,
  inputRef,
}: EditableField) {
  const localRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = localRef.current;
    if (el) syncTextareaHeight(el);
  }, [value]);

  return (
    <textarea
      ref={(node) => {
        localRef.current = node;
        if (typeof inputRef === "function") inputRef(node);
        else if (inputRef && "current" in inputRef) {
          (inputRef as { current: HTMLTextAreaElement | null }).current = node;
        }
        if (node) syncTextareaHeight(node);
      }}
      className="ui-editable-list-row__field"
      rows={1}
      value={value}
      maxLength={maxLength}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
    />
  );
}

type EditableListRowProps = {
  fields: EditableField[];
  onDelete: () => void;
  deleteAriaLabel: string;
};

export function EditableListRow({ fields, onDelete, deleteAriaLabel }: EditableListRowProps) {
  const stacked = fields.length > 1;

  return (
    <div className={`ui-editable-list-row${stacked ? " ui-editable-list-row--stacked" : ""}`}>
      <button
        type="button"
        className="ui-editable-list-row__delete"
        aria-label={deleteAriaLabel}
        onClick={onDelete}
      >
        <span aria-hidden>−</span>
      </button>
      <div className="ui-editable-list-row__fields">
        {fields.map((field, index) => (
          <AutoGrowTextarea key={index} {...field} />
        ))}
      </div>
    </div>
  );
}