import {
  forwardRef,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { motion, useSpring } from "motion/react";
import { ChevronLeft } from "lucide-react";
import { AppleSheet } from "../components/AppleSheet/AppleSheet";
import AgendaBot from "../components/BotHeader/AgendaBot";
import "../components/BotHeader/BotHeader.css";
import EllipsisIcon from "../assets/icons/ellipsis.svg?react";
import PlusIcon from "../assets/icons/plus.svg?react";
import { AgendaDay } from "../components/AgendaDay/AgendaDay";
import "./AgendaPage.css";

const SEGMENTS = ["Jour", "Semaine", "Mois", "Équipe"] as const;
const SEG_SPRING = { stiffness: 400, damping: 32 };

export const AgendaTopBar = forwardRef<HTMLElement>(function AgendaTopBar(
  _props,
  ref,
) {
  return (
    <header ref={ref} className="top-bar">
      <h1 className="top-bar__title">Agenda</h1>
      <div className="top-bar__pill">
        <button type="button" className="top-bar__btn" aria-label="Ajouter">
          <PlusIcon
            className="top-bar__icon top-bar__icon--plus"
            aria-hidden
          />
        </button>
        <button type="button" className="top-bar__btn" aria-label="Retour">
          <ChevronLeft
            className="agenda-top-bar__chevron"
            strokeWidth={2.5}
            aria-hidden
          />
        </button>
        <button type="button" className="top-bar__btn" aria-label="Plus">
          <EllipsisIcon
            className="top-bar__icon top-bar__icon--ellipsis"
            aria-hidden
          />
        </button>
      </div>
    </header>
  );
});

function AgendaBotHeader({
  label,
  value,
  caption,
}: {
  label: string;
  value: number;
  caption: string;
}) {
  return (
    <section className="bot-header" aria-label={label}>
      <div className="bot-header__avatar" aria-hidden>
        <div className="bot-header__image-wrap">
          <AgendaBot size={120} />
        </div>
      </div>
      <p className="bot-header__status-row agenda-page__label">
        <span>{label}</span>
      </p>
      <p className="bot-header__value">{value}</p>
      <p className="bot-header__caption">{caption}</p>
    </section>
  );
}

function AgendaSegmented({
  active,
  onChange,
}: {
  active: number;
  onChange: (index: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const segmentRef = useRef(0);
  const x = useSpring(0, SEG_SPRING);

  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    segmentRef.current = track.clientWidth / SEGMENTS.length;
    x.set(active * segmentRef.current);
  }, [active, x]);

  useLayoutEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  useLayoutEffect(() => {
    x.set(active * segmentRef.current);
  }, [active, x]);

  const seg = segmentRef.current;

  return (
    <div className="agenda-seg" role="tablist" aria-label="Vue agenda">
      <div ref={trackRef} className="agenda-seg__track">
        <motion.div
          className="agenda-seg__capsule"
          style={{
            width: seg || `${100 / SEGMENTS.length}%`,
            x,
          }}
        />
        {SEGMENTS.map((label, index) => {
          const isActive = index === active;
          return (
            <button
              key={label}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`agenda-seg__btn${isActive ? " agenda-seg__btn--active" : ""}`}
              onClick={() => onChange(index)}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

type AgendaPageProps = {
  headerRef: RefObject<HTMLElement | null>;
};

export function AgendaPage({ headerRef }: AgendaPageProps) {
  const [segment, setSegment] = useState(0);

  return (
    <>
      <AgendaBotHeader
        label="Agenda"
        value={0}
        caption="rendez-vous aujourd'hui"
      />
      <AgendaSegmented active={segment} onChange={setSegment} />
      <AppleSheet title="Aujourd'hui" headerRef={headerRef}>
        {segment === 0 ? <AgendaDay /> : null}
      </AppleSheet>
    </>
  );
}