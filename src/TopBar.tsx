const iconProps = {
  className: "top-bar__icon",
  viewBox: "0 0 24 24",
  fill: "none",
  "aria-hidden": true as const,
};

export function TopBar() {
  return (
    <header className="top-bar">
      <h1 className="top-bar__title">Réception</h1>
      <div className="top-bar__pill">
        <button type="button" className="top-bar__btn" aria-label="Ajouter">
          <svg {...iconProps}>
            <path
              d="M12 5v14M5 12h14"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <button type="button" className="top-bar__btn" aria-label="Contacts">
          <svg {...iconProps}>
            <circle
              cx="16.25"
              cy="8.25"
              r="2.35"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M12.75 19.25c0-2.85 1.85-4.75 3.5-4.75s3.5 1.9 3.5 4.75"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle
              cx="9.25"
              cy="9.75"
              r="2.75"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M4.25 19.75c0-3.65 2.55-5.75 5-5.75s5 2.1 5 5.75"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <button type="button" className="top-bar__btn" aria-label="Plus">
          <svg {...iconProps}>
            <circle cx="6" cy="12" r="1.2" fill="currentColor" />
            <circle cx="12" cy="12" r="1.2" fill="currentColor" />
            <circle cx="18" cy="12" r="1.2" fill="currentColor" />
          </svg>
        </button>
      </div>
    </header>
  );
}