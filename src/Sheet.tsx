import { useRef, type RefObject } from "react";
import { useSheetGesture } from "./hooks/useSheetGesture";

const RECALL_ITEMS: {
  name: string;
  motif: string;
  time: string;
  initials: string;
}[] = [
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

type SheetProps = {
  topBarRef: RefObject<HTMLElement | null>;
};

export function Sheet({ topBarRef }: SheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  useSheetGesture({
    sheetRef,
    veilRef,
    contentRef,
    topBarRef,
  });

  return (
    <>
      <div ref={veilRef} className="sheet-veil" />
      <div ref={sheetRef} className="sheet">
        <div className="sheet-grabber">
          <div className="sheet-handle" />
          <h2 className="recall-title">À rappeler</h2>
        </div>
        <div
          ref={contentRef}
          className="sheet-content sheet-content--locked"
        >
          <ul className="recall-list">
            {RECALL_ITEMS.map((item) => (
              <li key={`${item.name}-${item.time}`} className="recall-row">
                <div className="recall-avatar" aria-hidden>
                  {item.initials}
                </div>
                <div className="recall-body">
                  <p className="recall-name">{item.name}</p>
                  <p className="recall-motif">{item.motif}</p>
                </div>
                <div className="recall-side">
                  <span className="recall-time">{item.time}</span>
                  <span className="recall-info" aria-hidden>
                    i
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}