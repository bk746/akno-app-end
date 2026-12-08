import "./ListAddRow.css";

type ListAddRowProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
};

export function ListAddRow({ label, onPress, disabled }: ListAddRowProps) {
  return (
    <button
      type="button"
      className="ui-list-add-row"
      disabled={disabled}
      onClick={onPress}
    >
      <span className="ui-list-add-row__icon" aria-hidden>
        +
      </span>
      {label}
    </button>
  );
}