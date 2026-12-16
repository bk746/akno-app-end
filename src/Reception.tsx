import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { motion, useSpring } from "motion/react";
import { createPortal } from "react-dom";
import { hapticTap } from "./components/ClientFiche/haptics";
import "./pages/AgendaPage.css";
import EllipsisIcon from "./assets/icons/ellipsis.svg?react";
import { AppleSheet } from "./components/AppleSheet/AppleSheet";
import { BotHeader } from "./components/BotHeader/BotHeader";
import ClientFiche, { clientFromRow } from "./components/ClientFiche/ClientFiche";
import { PushPage } from "./components/PushPage/PushPage";
import {
  FacturationSheetEmpty,
  sheetEmptyPresets,
} from "./components/Facturation/FacturationSheetEmpty";
import { SetupGate } from "./components/setup/SetupGate";
import { ReglagesReceptionniste } from "./ReglagesReceptionniste";
import botReceptionImage from "./assets/bot-reception.png";
import { peekSessionUserId } from "./lib/sessionUser";
/* VERROUILLÉ — page Réception (exception compteur hebdo validée). Ne pas modifier sans « je déverrouille Reception.tsx ». */

import {
  fetchCalls,
  peekCachedCalls,
  peekWeekCallCountCache,
  subscribeCallsInserts,
  subscribeCallsWeekCount,
  type CallListRow,
} from "./store/calls";
import { loadReception } from "./store/reception";

const RECEPTION_SEGMENTS = ["Récents", "À rappeler"] as const;
const SEG_SPRING = { stiffness: 400, damping: 32 };

function ReceptionSegmented({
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
    segmentRef.current = track.clientWidth / RECEPTION_SEGMENTS.length;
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
    <div className="agenda-seg" role="tablist" aria-label="Vue réception">
      <div ref={trackRef} className="agenda-seg__track">
        <motion.div
          className="agenda-seg__capsule"
          style={{
            width: seg || `${100 / RECEPTION_SEGMENTS.length}%`,
            x,
          }}
        />
        {RECEPTION_SEGMENTS.map((label, index) => {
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

export type ClientLineData = CallListRow;

type ReceptionProps = {
  headerRef: RefObject<HTMLElement | null>;
};

function RecallLine({
  item,
  treated,
  onInfo,
}: {
  item: ClientLineData;
  treated?: boolean;
  onInfo: (item: ClientLineData) => void;
}) {
  return (
    <li className="recall-row">
      <div className="recall-avatar" aria-hidden>
        {item.initials}
      </div>
      <div className="recall-body">
        <p
          className={
            treated ? "recall-name recall-name--treated" : "recall-name"
          }
        >
          {item.name}
        </p>
        <p className="recall-motif">{item.motif}</p>
      </div>
      <div className="recall-side">
        <span className="recall-time">{item.time}</span>
        <button
          type="button"
          className="recall-info"
          aria-label={`Fiche de ${item.name}`}
          onPointerUp={(e) => {
            e.stopPropagation();
            onInfo(item);
          }}
        >
          i
        </button>
      </div>
    </li>
  );
}

function mergeCallAtHead(prev: CallListRow[], call: CallListRow): CallListRow[] {
  return [call, ...prev.filter((c) => c.id !== call.id)].slice(0, 100);
}

export function Reception({ headerRef }: ReceptionProps) {
  const [clientOpen, setClientOpen] = useState(false);
  const [reglagesOpen, setReglagesOpen] = useState(false);
  const [topBarPill, setTopBarPill] = useState<HTMLElement | null>(null);
  // AD-56 · retour d'onglet : liste déjà chargée affichée au 1er rendu, puis revalidée en fond.
  const [initialCalls] = useState(() => peekCachedCalls(peekSessionUserId()));
  const [calls, setCalls] = useState<CallListRow[]>(() => initialCalls ?? []);
  const [callsReady, setCallsReady] = useState(initialCalls !== null);
  const listPrimedRef = useRef(initialCalls !== null);
  const [segment, setSegment] = useState(0);
  const [selectedClient, setSelectedClient] = useState<{
    row: ClientLineData;
    recall: boolean;
  } | null>(null);
  const [callsThisWeek, setCallsThisWeek] = useState<number | undefined>(
    () => peekWeekCallCountCache(peekSessionUserId()),
  );
  const [receptionEnabled, setReceptionEnabled] = useState(true);

  const refreshReceptionEnabled = useCallback(() => {
    void loadReception().then((data) => {
      if (data) setReceptionEnabled(data.config.enabled);
    });
  }, []);

  useEffect(() => {
    refreshReceptionEnabled();
  }, [refreshReceptionEnabled]);

  useEffect(() => {
    if (!reglagesOpen) refreshReceptionEnabled();
  }, [reglagesOpen, refreshReceptionEnabled]);

  useEffect(() => {
    return subscribeCallsWeekCount((count) => {
      setCallsThisWeek(count);
    });
  }, []);

  useEffect(() => {
    let active = true;
    void fetchCalls().then((rows) => {
      if (!active || rows === null) return;
      setCalls(rows);
      setCallsReady(true);
      listPrimedRef.current = true;
    });
    const unsub = subscribeCallsInserts((call) => {
      if (!active || !listPrimedRef.current) return;
      setCalls((prev) => mergeCallAtHead(prev, call));
    });
    return () => {
      active = false;
      listPrimedRef.current = false;
      unsub();
    };
  }, []);

  const listItems = segment === 0 ? calls : calls.filter((c) => c.recall);

  useEffect(() => {
    const header = headerRef.current?.closest("header.top-bar");
    if (!header) return;
    const legacyBtn = header.querySelector('button[aria-label="Réglages"]');
    if (legacyBtn instanceof HTMLElement) legacyBtn.style.display = "none";
    const pill = header.querySelector(".top-bar__pill");
    if (pill instanceof HTMLElement) setTopBarPill(pill);
    return () => {
      if (legacyBtn instanceof HTMLElement) legacyBtn.style.display = "";
      setTopBarPill(null);
    };
  }, [headerRef]);

  const openClient = (item: ClientLineData) => {
    setSelectedClient({ row: item, recall: item.recall });
    setClientOpen(true);
  };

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
      <BotHeader
        image={botReceptionImage}
        label="Réceptionniste"
        status={receptionEnabled ? "En ligne" : "Hors ligne"}
        value={callsThisWeek}
        caption="appels reçus cette semaine"
      />
      <ReceptionSegmented active={segment} onChange={setSegment} />
      <AppleSheet
        title={segment === 0 ? "Récents" : "À rappeler"}
        headerRef={headerRef}
      >
        {!callsReady ? null : listItems.length === 0 ? (
          <FacturationSheetEmpty
            {...(calls.length === 0
              ? sheetEmptyPresets.receptionRecent
              : sheetEmptyPresets.receptionRecall)}
          />
        ) : (
          <ul className="recall-list">
            {listItems.map((item) => (
              <RecallLine
                key={item.id}
                item={item}
                treated={segment === 0 && !item.recall}
                onInfo={openClient}
              />
            ))}
          </ul>
        )}
      </AppleSheet>
      <PushPage
        open={clientOpen}
        onClose={() => {
          setClientOpen(false);
          setSelectedClient(null);
        }}
        title=""
        transparentHeader
      >
        {selectedClient ? (
          <ClientFiche
            callId={selectedClient.row.id}
            {...clientFromRow({
              name: selectedClient.row.name,
              motif: selectedClient.row.motif,
              time: selectedClient.row.time,
              recall: selectedClient.recall,
            })}
            showBack={false}
          />
        ) : null}
      </PushPage>
      <PushPage
        open={reglagesOpen}
        onClose={() => setReglagesOpen(false)}
        title=""
        transparentHeader
      >
        {reglagesOpen ? <ReglagesReceptionniste /> : null}
      </PushPage>
      <SetupGate page="reception" />
    </>
  );
}