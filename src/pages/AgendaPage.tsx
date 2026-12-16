import {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { motion, useSpring } from "motion/react";
import { createPortal } from "react-dom";
import { Navigation, Pencil, Phone, Search, Trash2 } from "lucide-react";
import { PushPage } from "../components/PushPage/PushPage";
import { ReglagesAgenda } from "../ReglagesAgenda";
import { AppleSheet } from "../components/AppleSheet/AppleSheet";
import AgendaBot from "../components/BotHeader/AgendaBot";
import "../components/BotHeader/BotHeader.css";
import EllipsisIcon from "../assets/icons/ellipsis.svg?react";
import PlusIcon from "../assets/icons/plus.svg?react";
import { AgendaDay } from "../components/AgendaDay/AgendaDay";
import { AgendaMonth } from "../components/AgendaMonth/AgendaMonth";
import { AgendaTeam } from "../components/AgendaTeam/AgendaTeam";
import { MorphMenu } from "../components/MorphMenu/MorphMenu";
import { ModalSheet } from "../components/ModalSheet/ModalSheet";
import { NewAppointment } from "../components/NewAppointment/NewAppointment";
import { NewTask } from "../components/NewTask/NewTask";
import { AgendaSearch } from "../components/AgendaSearch/AgendaSearch";
import { AgendaProvider, useAgenda } from "../store/agenda";
import { prefetchTeam } from "../store/team";
import {
  AppointmentFicheProvider,
  openMaps,
  useAppointmentActions,
  useOpenAppointmentFiche,
} from "../components/AppointmentFiche/AppointmentFiche";
import { SetupGate } from "../components/setup/SetupGate";
import {
  LongPressMenuArea,
  type IosContextMenuItem,
  type LongPressMenuConfig,
} from "../components/ui/IosContextMenu";
import { hapticTap } from "../components/ClientFiche/haptics";
import "./AgendaPage.css";

const SEGMENTS = ["Jour", "Mois", "Équipe"] as const;
const SEG_SPRING = { stiffness: 400, damping: 32 };

/** Même verrouillage que Réception / Facturation : `.sheet-content--locked` piloté par AppleSheet. */
const AGENDA_SHEET_SCROLL_CSS = `
.sheet-content.agenda-sheet-scroll-host:not(.sheet-content--locked) {
  overflow-y: auto;
  overscroll-behavior: contain;
  overscroll-behavior-y: contain;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
}

.sheet-content.agenda-sheet-scroll-host.sheet-content--locked {
  overflow: hidden;
  touch-action: none;
}

.sheet-content.agenda-sheet-scroll-host.sheet-content--locked .agenda-sheet-body {
  overflow: hidden;
  touch-action: none;
}
`;

let agendaPlusOpenHandler: (() => void) | undefined;
let agendaPlusButtonEl: HTMLButtonElement | null = null;

function registerAgendaPlusOpenHandler(handler: () => void) {
  agendaPlusOpenHandler = handler;
  return () => {
    if (agendaPlusOpenHandler === handler) agendaPlusOpenHandler = undefined;
  };
}

function registerAgendaPlusButton(el: HTMLButtonElement | null) {
  agendaPlusButtonEl = el;
}

let agendaSearchOpenHandler: (() => void) | undefined;

function registerAgendaSearchOpenHandler(handler: () => void) {
  agendaSearchOpenHandler = handler;
  return () => {
    if (agendaSearchOpenHandler === handler) agendaSearchOpenHandler = undefined;
  };
}

function agendaDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function startOfWeekMonday(anchor: Date): Date {
  const d = new Date(anchor);
  const w = d.getDay();
  const delta = w === 0 ? -6 : 1 - w;
  d.setDate(d.getDate() + delta);
  d.setHours(0, 0, 0, 0);
  return d;
}

function weekOffsetForDate(date: Date, today: Date): number {
  const a = startOfWeekMonday(date).getTime();
  const b = startOfWeekMonday(today).getTime();
  return Math.round((a - b) / (7 * 86_400_000));
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

const MONTHS_FULL_FR = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
] as const;

function agendaBotMetrics(
  segment: number,
  appointments: { date: string }[],
  today: Date,
  selectedDate: Date,
): { value: number; caption: string } {
  const todayKey = agendaDateKey(today);
  const todayCount = appointments.filter((a) => a.date === todayKey).length;

  if (segment === 2) {
    return { value: todayCount, caption: "rendez-vous aujourd'hui" };
  }

  if (segment === 0) {
    const dayKey = agendaDateKey(selectedDate);
    const value = appointments.filter((a) => a.date === dayKey).length;
    const caption = isSameDay(selectedDate, today)
      ? "rendez-vous aujourd'hui"
      : "rendez-vous ce jour-là";
    return { value, caption };
  }

  const year = selectedDate.getFullYear();
  const month = selectedDate.getMonth();
  const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;
  const value = appointments.filter((a) => a.date.startsWith(monthPrefix)).length;
  const isCurrentMonth =
    year === today.getFullYear() && month === today.getMonth();
  const caption = isCurrentMonth
    ? "rendez-vous ce mois-ci"
    : `rendez-vous en ${MONTHS_FULL_FR[month]}`;
  return { value, caption };
}

export const AgendaTopBar = forwardRef<HTMLDivElement>(function AgendaTopBar(
  _props,
  ref,
) {
  return (
    <header className="top-bar">
      <h1 className="top-bar__title">Agenda</h1>
      <div ref={ref} className="top-bar__motion">
      <div className="top-bar__pill">
        <button
          ref={(node) => registerAgendaPlusButton(node)}
          type="button"
          className="top-bar__btn"
          aria-label="Ajouter"
          aria-haspopup="menu"
          onClick={(e) => {
            e.stopPropagation();
            agendaPlusOpenHandler?.();
          }}
        >
          <PlusIcon
            className="top-bar__icon top-bar__icon--plus"
            aria-hidden
          />
        </button>
        <button
          type="button"
          className="top-bar__btn"
          aria-label="Rechercher"
          onClick={(e) => {
            e.stopPropagation();
            agendaSearchOpenHandler?.();
          }}
        >
          <Search
            className="top-bar__icon top-bar__icon--plus"
            size={17}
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
              onClick={() => {
                if (index !== active) void hapticTap("select");
                onChange(index);
              }}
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

function AgendaPageContent({ headerRef }: AgendaPageProps) {
  const { appointments } = useAgenda();
  const openAppointmentFiche = useOpenAppointmentFiche();
  const sheetBodyRef = useRef<HTMLDivElement>(null);
  const [segment, setSegment] = useState(0);
  const [plusOpen, setPlusOpen] = useState(false);
  const [appointmentOpen, setAppointmentOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [reglagesOpen, setReglagesOpen] = useState(false);
  const [topBarPill, setTopBarPill] = useState<HTMLElement | null>(null);

  useEffect(() => {
    return registerAgendaPlusOpenHandler(() => {
      setPlusOpen((o) => !o);
    });
  }, []);

  useEffect(() => {
    return registerAgendaSearchOpenHandler(() => {
      setSearchOpen(true);
    });
  }, []);

  useEffect(() => {
    const header = headerRef.current?.closest("header.top-bar");
    if (!header) return;
    const ellipsis = header.querySelector(".top-bar__pill")?.lastElementChild;
    if (ellipsis instanceof HTMLElement) ellipsis.style.display = "none";
    const pill = header.querySelector(".top-bar__pill");
    if (pill instanceof HTMLElement) setTopBarPill(pill);
    return () => {
      if (ellipsis instanceof HTMLElement) ellipsis.style.display = "";
      setTopBarPill(null);
    };
  }, [headerRef]);
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const [selectedDate, setSelectedDate] = useState(() => new Date(today));
  const [weekOffset, setWeekOffset] = useState(0);

  const goToDay = (date: Date) => {
    setSelectedDate(date);
    setWeekOffset(weekOffsetForDate(date, today));
    setSegment(0);
  };

  const botMetrics = useMemo(
    () =>
      agendaBotMetrics(segment, appointments, today, selectedDate),
    [segment, appointments, today, selectedDate],
  );

  const appointmentActions = useAppointmentActions();
  const getRdvMenu = useCallback(
    (id: string): LongPressMenuConfig | null => {
      const rdv = appointments.find((a) => a.id === id);
      if (!rdv) return null;
      const phone = (rdv.clientPhone ?? "").trim();
      const address = rdv.address.trim();
      const items: IosContextMenuItem[] = [
        {
          key: "edit",
          label: "Modifier",
          icon: <Pencil size={20} strokeWidth={2} aria-hidden />,
          onSelect: () => appointmentActions.edit(id),
        },
      ];
      if (phone) {
        items.push({
          key: "call",
          label: "Appeler",
          icon: <Phone size={20} strokeWidth={2} aria-hidden />,
          onSelect: () => {
            window.location.href = `tel:${phone.replace(/\s/g, "")}`;
          },
        });
      }
      if (address) {
        items.push({
          key: "maps",
          label: "Itinéraire",
          icon: <Navigation size={20} strokeWidth={2} aria-hidden />,
          onSelect: () => openMaps(address),
        });
      }
      items.push({
        key: "delete",
        label: "Supprimer",
        destructive: true,
        icon: <Trash2 size={20} strokeWidth={2} aria-hidden />,
        onSelect: () => appointmentActions.requestDelete(id),
      });
      return {
        cardLabel: `Ouvrir le rendez-vous ${rdv.client}`,
        menuLabel: "Actions rendez-vous",
        onOpenCard: () => openAppointmentFiche(id),
        restRadius: 16,
        liftedRadius: 16,
        cardBackground: "transparent",
        items,
      };
    },
    [appointmentActions, appointments, openAppointmentFiche],
  );

  const openSearchAppointment = (id: string) => {
    openAppointmentFiche(id);
    setSearchOpen(false);
  };

  useLayoutEffect(() => {
    const root = sheetBodyRef.current;
    if (!root) return;
    const scrollHost = root.closest<HTMLElement>(".sheet-content");
    if (!scrollHost) return;

    scrollHost.classList.add("agenda-sheet-scroll-host");

    return () => {
      scrollHost.classList.remove("agenda-sheet-scroll-host");
    };
  }, []);

  const reglagesButton =
    topBarPill &&
    createPortal(
      <button
        type="button"
        className="top-bar__btn"
        aria-label="Réglages"
        onPointerUp={(e) => {
          e.stopPropagation();
          setReglagesOpen(true);
        }}
      >
        <EllipsisIcon
          className="top-bar__icon top-bar__icon--ellipsis"
          aria-hidden
        />
      </button>,
      topBarPill,
    );

  return (
    <>
      {reglagesButton}
      <style>{AGENDA_SHEET_SCROLL_CSS}</style>
      <AgendaBotHeader
        label="Agenda"
        value={botMetrics.value}
        caption={botMetrics.caption}
      />
      <AgendaSegmented active={segment} onChange={setSegment} />
      <AppleSheet title="Aujourd'hui" headerRef={headerRef}>
        <div ref={sheetBodyRef} className="agenda-sheet-body">
          <LongPressMenuArea getMenu={getRdvMenu}>
          {segment === 0 && (
            <AgendaDay
              selected={selectedDate}
              onSelectedChange={setSelectedDate}
              weekOffset={weekOffset}
              onWeekOffsetChange={setWeekOffset}
            />
          )}
          {segment === 1 && <AgendaMonth onPickDay={goToDay} />}
          {segment === 2 && <AgendaTeam />}
          </LongPressMenuArea>
        </div>
      </AppleSheet>
      <ModalSheet
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        title="Rechercher"
        headerBackground="#F2F2F7"
      >
        {searchOpen ? (
          <AgendaSearch onOpenAppointment={openSearchAppointment} />
        ) : null}
      </ModalSheet>
      <MorphMenu
        open={plusOpen}
        onClose={() => setPlusOpen(false)}
        getAnchor={() => agendaPlusButtonEl}
        onNewAppointment={() => setAppointmentOpen(true)}
        onNewTask={() => setTaskOpen(true)}
      />
      <ModalSheet
        open={appointmentOpen}
        onClose={() => setAppointmentOpen(false)}
        title=""
        headerBackground="#F2F2F7"
      >
        {appointmentOpen ? (
          <NewAppointment onClose={() => setAppointmentOpen(false)} />
        ) : null}
      </ModalSheet>
      <ModalSheet
        open={taskOpen}
        onClose={() => setTaskOpen(false)}
        title=""
        headerBackground="#F2F2F7"
      >
        {taskOpen ? <NewTask onClose={() => setTaskOpen(false)} /> : null}
      </ModalSheet>
      <PushPage
        open={reglagesOpen}
        onClose={() => setReglagesOpen(false)}
        title=""
        transparentHeader
      >
        {reglagesOpen ? <ReglagesAgenda /> : null}
      </PushPage>
    </>
  );
}

export function AgendaPage({ headerRef }: AgendaPageProps) {
  /* AD-96 · équipe chargée dès l'ouverture de l'Agenda : la vue Équipe s'affiche sans attente. */
  useEffect(() => {
    prefetchTeam();
  }, []);
  return (
    <AgendaProvider>
      <AppointmentFicheProvider>
        <AgendaPageContent headerRef={headerRef} />
        <SetupGate page="agenda" />
      </AppointmentFicheProvider>
    </AgendaProvider>
  );
}