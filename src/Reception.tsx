import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import EllipsisIcon from "./assets/icons/ellipsis.svg?react";
import { AppleSheet } from "./components/AppleSheet/AppleSheet";
import { BotHeader } from "./components/BotHeader/BotHeader";
import ClientFiche, { clientFromRow } from "./components/ClientFiche/ClientFiche";
import { PushPage } from "./components/PushPage/PushPage";
import { ReglagesReceptionniste } from "./ReglagesReceptionniste";
import botReceptionImage from "./assets/bot-reception.png";
import {
  fetchCalls,
  subscribeCallsInserts,
  type CallListRow,
} from "./store/calls";

export type ClientLineData = {
  name: string;
  motif: string;
  time: string;
  initials: string;
};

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
  onInfo: (item: ClientLineData, recall: boolean) => void;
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
            onInfo(item, !treated);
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
  const [calls, setCalls] = useState<CallListRow[]>([]);
  const [selectedClient, setSelectedClient] = useState<{
    row: ClientLineData;
    recall: boolean;
  } | null>(null);

  useEffect(() => {
    let active = true;
    void fetchCalls().then((rows) => {
      if (active) setCalls(rows);
    });
    const unsub = subscribeCallsInserts((call) => {
      if (!active) return;
      setCalls((prev) => mergeCallAtHead(prev, call));
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const recallItems = calls.filter((c) => c.recall);
  const recentItems = calls.filter((c) => !c.recall);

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

  const openClient = (item: ClientLineData, recall: boolean) => {
    setSelectedClient({ row: item, recall });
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
        status="En ligne"
        value={8}
        caption="appels reçus cette semaine"
      />
      <AppleSheet title="À rappeler" headerRef={headerRef}>
        {calls.length === 0 ? (
          <p
            className="recall-motif"
            style={{ textAlign: "center", padding: "16px 20px", margin: 0 }}
          >
            Aucun appel pour l&apos;instant
          </p>
        ) : (
          <>
            <ul className="recall-list">
              {recallItems.map((item) => (
                <RecallLine
                  key={item.id}
                  item={item}
                  onInfo={openClient}
                />
              ))}
            </ul>
            <h3 className="recall-section-title">Appels récents</h3>
            <ul className="recall-list">
              {recentItems.map((item) => (
                <RecallLine
                  key={item.id}
                  item={item}
                  treated
                  onInfo={openClient}
                />
              ))}
            </ul>
          </>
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
    </>
  );
}