import "./BotHeader.css";

export type BotHeaderStatus = "En ligne" | "Hors ligne";

export type BotHeaderProps = {
  image: string;
  status: BotHeaderStatus;
  label: string;
  value: number;
  caption: string;
};

export function BotHeader({
  image: _image,
  status,
  label,
  value,
  caption,
}: BotHeaderProps) {
  void _image;

  const isOnline = status === "En ligne";

  return (
    <section className="bot-header" aria-label={`${label} · ${status}`}>
      <div className="bot-header__avatar" aria-hidden>
        <div className="bot-header__image-wrap">
          <div className="bot-header__sphere">
            <div className="bot-header__blobs">
              <div className="bot-header__blob bot-header__blob--lavande" />
              <div className="bot-header__blob bot-header__blob--peche" />
              <div className="bot-header__blob bot-header__blob--bleu" />
            </div>
          </div>
        </div>
      </div>
      <p className="bot-header__status-row">
        <span
          className={`bot-header__dot ${isOnline ? "bot-header__dot--online" : "bot-header__dot--offline"}`}
          aria-hidden
        />
        <span>
          {label} · {status}
        </span>
      </p>
      <p className="bot-header__value">{value}</p>
      <p className="bot-header__caption">{caption}</p>
    </section>
  );
}