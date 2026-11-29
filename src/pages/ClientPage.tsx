import type { ReactNode } from "react";
import "./ClientPage.css";

export type ClientPageProps = {
  name: string;
  motif: string;
  time: string;
  initials: string;
};

const DEMO_PHONE = "06 12 34 56 78";
const DEMO_ADDRESS = "14 rue Pasteur, 69003 Lyon";

function PhoneIcon() {
  return (
    <svg
      className="client-page__action-icon"
      viewBox="0 0 24 24"
      aria-hidden
      focusable="false"
    >
      <path
        fill="currentColor"
        d="M17.4 15.5c-.5-.3-1.1-.3-1.6 0l-1.2.8c-2.3-1.2-3.8-2.7-5-5l.8-1.2c.3-.5.3-1.1 0-1.6l-1.9-3.3c-.3-.5-.8-.7-1.4-.5l-3.2 1.2c-.5.2-.8.7-.7 1.3.7 3.4 2.9 6.4 5.8 8.3 2.9 1.9 6.3 2.6 9.5 2.1.6-.1 1-.4 1.2-.9l1.2-3.2c.2-.5 0-1.1-.5-1.4l-3.2-1.9z"
      />
    </svg>
  );
}

function MessageIcon() {
  return (
    <svg
      className="client-page__action-icon"
      viewBox="0 0 24 24"
      aria-hidden
      focusable="false"
    >
      <path
        fill="currentColor"
        d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v7A2.5 2.5 0 0 1 17.5 15H9.7l-3.5 3v-3H6.5A2.5 2.5 0 0 1 4 12.5v-7z"
      />
    </svg>
  );
}

function DevisIcon() {
  return (
    <svg
      className="client-page__action-icon"
      viewBox="0 0 24 24"
      aria-hidden
      focusable="false"
    >
      <path
        fill="currentColor"
        d="M8 3.5h7.2L19 7.3V19.5A1.5 1.5 0 0 1 17.5 21h-11A1.5 1.5 0 0 1 5 19.5V5A1.5 1.5 0 0 1 6.5 3.5H8zm1.2 5.2h5.6v1.4H9.2V8.7zm0 3.2h5.6v1.4H9.2v-1.4zm0 3.2h3.8v1.4H9.2v-1.4z"
      />
    </svg>
  );
}

function ActionButton({
  label,
  icon,
}: {
  label: string;
  icon: ReactNode;
}) {
  return (
    <button type="button" className="client-page__action">
      <span className="client-page__action-circle">{icon}</span>
      <span className="client-page__action-label">{label}</span>
    </button>
  );
}

function DetailRow({
  label,
  value,
  isLast = false,
  valueClassName = "client-page__row-value",
}: {
  label: string;
  value: string;
  isLast?: boolean;
  valueClassName?: string;
}) {
  return (
    <div
      className={`client-page__row${isLast ? " client-page__row--last" : ""}`}
    >
      <span className="client-page__row-label">{label}</span>
      <span className={valueClassName}>{value}</span>
    </div>
  );
}

export function ClientPage({ name, motif, time, initials }: ClientPageProps) {
  return (
    <div className="client-page">
      <header className="client-page__hero">
        <div className="client-page__avatar" aria-hidden>
          {initials}
        </div>
        <h2 className="client-page__name">{name}</h2>
        <p className="client-page__call-motif">{motif}</p>
      </header>

      <div className="client-page__actions">
        <ActionButton label="Appeler" icon={<PhoneIcon />} />
        <ActionButton label="Message" icon={<MessageIcon />} />
        <ActionButton label="Devis" icon={<DevisIcon />} />
      </div>

      <div className="client-page__group">
        <DetailRow label="Téléphone" value={DEMO_PHONE} />
        <DetailRow
          label="Adresse"
          value={DEMO_ADDRESS}
          isLast
          valueClassName="client-page__row-value client-page__row-value--plain"
        />
      </div>

      <section className="client-page__group client-page__group--last">
        <h3 className="client-page__group-title">Dernier appel</h3>
        <div className="client-page__row client-page__row--stacked client-page__row--last">
          <span className="client-page__row-value">{time}</span>
          <span className="client-page__row-sub">{motif}</span>
        </div>
      </section>
    </div>
  );
}