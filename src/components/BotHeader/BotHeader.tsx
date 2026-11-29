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
  image,
  status,
  label,
  value,
  caption,
}: BotHeaderProps) {
  const isOnline = status === "En ligne";

  return (
    <section className="bot-header" aria-label={`${label} · ${status}`}>
      <div className="bot-header__image-wrap">
        <img
          className="bot-header__image"
          src={image}
          alt=""
          width={120}
          height={120}
          draggable={false}
        />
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