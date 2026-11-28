export function TopBar() {
  return (
    <header className="top-bar">
      <h1 className="top-bar__title">Réception</h1>
      <div className="top-bar__pill">
        <button type="button" className="top-bar__btn" aria-label="Ajouter">
          <svg
            className="top-bar__icon"
            viewBox="0 0 22 22"
            fill="none"
            aria-hidden
          >
            <path
              d="M11 5.5v11M5.5 11h11"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>
        <button type="button" className="top-bar__btn" aria-label="Contacts">
          <svg
            className="top-bar__icon"
            viewBox="0 0 22 22"
            fill="none"
            aria-hidden
          >
            <circle cx="7.25" cy="7" r="2.75" stroke="currentColor" strokeWidth="1.8" />
            <path
              d="M2.5 18.25c0-2.65 2.13-4.5 4.75-4.5s4.75 1.85 4.75 4.5"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <circle cx="15.75" cy="7.75" r="2.35" stroke="currentColor" strokeWidth="1.8" />
            <path
              d="M12.75 18.25c0-2.15 1.7-3.6 3.75-3.6 1.4 0 2.6.65 3.35 1.65"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>
        <button type="button" className="top-bar__btn" aria-label="Plus">
          <svg
            className="top-bar__icon"
            viewBox="0 0 22 22"
            fill="none"
            aria-hidden
          >
            <circle cx="5.5" cy="11" r="1.15" fill="currentColor" />
            <circle cx="11" cy="11" r="1.15" fill="currentColor" />
            <circle cx="16.5" cy="11" r="1.15" fill="currentColor" />
          </svg>
        </button>
      </div>
    </header>
  );
}