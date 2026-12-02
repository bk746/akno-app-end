import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import EllipsisIcon from "./assets/icons/ellipsis.svg?react";
import { AppleSheet } from "./components/AppleSheet/AppleSheet";
import { BotHeader } from "./components/BotHeader/BotHeader";
import ClientFiche, { clientFromRow } from "./components/ClientFiche/ClientFiche";
import { PushPage } from "./components/PushPage/PushPage";
import { ReglagesReceptionniste } from "./ReglagesReceptionniste";
import botReceptionImage from "./assets/bot-reception.png";

export type ClientLineData = {
  name: string;
  motif: string;
  time: string;
  initials: string;
};

const RECALL_ITEMS: ClientLineData[] = [
  {
    name: "Isabelle Roche",
    motif: "Panne électrique",
    time: "09:12",
    initials: "IR",
  },
  {
    name: "Julien Morel",
    motif: "Fuite sous évier",
    time: "10:40",
    initials: "JM",
  },
  { name: "Karim Haddad", motif: "WC bouché", time: "11:50", initials: "KH" },
  {
    name: "Inès Fontaine",
    motif: "Entretien chaudière",
    time: "Hier",
    initials: "IF",
  },
  {
    name: "Sophie Bernard",
    motif: "Radiateur froid",
    time: "08:05",
    initials: "SB",
  },
  {
    name: "Marc Legrand",
    motif: "Prise défectueuse",
    time: "14:22",
    initials: "ML",
  },
  {
    name: "Camille Petit",
    motif: "Installation lave-linge",
    time: "15:10",
    initials: "CP",
  },
  {
    name: "Thomas Girard",
    motif: "Dépannage urgence",
    time: "16:33",
    initials: "TG",
  },
  {
    name: "Léa Martin",
    motif: "Fuite chauffe-eau",
    time: "17:45",
    initials: "LM",
  },
  {
    name: "Omar Benali",
    motif: "Révision annuelle",
    time: "18:02",
    initials: "OB",
  },
  {
    name: "Nathalie Durand",
    motif: "Devis remplacement",
    time: "19:18",
    initials: "ND",
  },
  {
    name: "06 71 98 50 83",
    motif: "Demande d'intervention",
    time: "23 nov.",
    initials: "06",
  },
];

const RECENT_CALLS: ClientLineData[] = [
  {
    name: "Thomas Petit",
    motif: "Devis salle de bain",
    time: "08:42",
    initials: "TP",
  },
  {
    name: "Claire Dubois",
    motif: "RDV confirmé",
    time: "08:15",
    initials: "CD",
  },
  {
    name: "Marc Legrand",
    motif: "Question facture",
    time: "Hier",
    initials: "ML",
  },
  {
    name: "Sarah Martin",
    motif: "Urgence fuite",
    time: "Hier",
    initials: "SM",
  },
  {
    name: "Paul Garnier",
    motif: "Renseignement",
    time: "Lun.",
    initials: "PG",
  },
  {
    name: "Léa Bonnet",
    motif: "Demande de devis",
    time: "Lun.",
    initials: "LB",
  },
];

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

export function Reception({ headerRef }: ReceptionProps) {
  const [clientOpen, setClientOpen] = useState(false);
  const [reglagesOpen, setReglagesOpen] = useState(false);
  const [topBarPill, setTopBarPill] = useState<HTMLElement | null>(null);
  const [selectedClient, setSelectedClient] = useState<{
    row: ClientLineData;
    recall: boolean;
  } | null>(null);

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
        <ul className="recall-list">
          {RECALL_ITEMS.map((item) => (
            <RecallLine
              key={`${item.name}-${item.time}`}
              item={item}
              onInfo={openClient}
            />
          ))}
        </ul>
        <h3 className="recall-section-title">Appels récents</h3>
        <ul className="recall-list">
          {RECENT_CALLS.map((item) => (
            <RecallLine
              key={`${item.name}-${item.time}`}
              item={item}
              treated
              onInfo={openClient}
            />
          ))}
        </ul>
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