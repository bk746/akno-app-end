import type { Ref } from "react";
import "./EditableListRow.css";

type EditableField = {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  ariaLabel: string;
  maxLength?: number;
  inputRef?: Ref<HTMLInputElement>;
  multiline?: boolean;
};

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
        {fields.map((field, index) =>
          field.multiline ? (
            <textarea
              key={index}
              className="ui-editable-list-row__field ui-editable-list-row__field--area"
              value={field.value}
              maxLength={field.maxLength}
              placeholder={field.placeholder}
              aria-label={field.ariaLabel}
              onChange={(event) => field.onChange(event.target.value)}
              onBlur={field.onBlur}
            />
          ) : (
            <input
              key={index}
              ref={field.inputRef}
              className="ui-editable-list-row__field"
              type="text"
              value={field.value}
              maxLength={field.maxLength}
              placeholder={field.placeholder}
              aria-label={field.ariaLabel}
              onChange={(event) => field.onChange(event.target.value)}
              onBlur={field.onBlur}
            />
          ),
        )}
      </div>
    </div>
  );
}