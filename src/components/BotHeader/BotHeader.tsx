/*
 * VERROUILLÉ — validé sur iPhone par Keryan le 29/11/2026.
 * Ne pas modifier le bot, la mise en page, les tailles, les espacements ni les animations
 * sans son accord explicite. Réutiliser tel quel : seules les props label, status, value
 * et caption changent selon la page.
 */
import ReceptionBot from "./ReceptionBot";
import "./BotHeader.css";

export type BotHeaderStatus = "En ligne" | "Hors ligne";

export type BotHeaderProps = {
  image: string;
  status: BotHeaderStatus;
  label: string;
  value?: number;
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
          <ReceptionBot size={120} />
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
      <p className="bot-header__value">{value ?? "\u00a0"}</p>
      <p className="bot-header__caption">{caption}</p>
    </section>
  );
}