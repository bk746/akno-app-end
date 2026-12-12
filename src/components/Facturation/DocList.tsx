import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { useHoistedSheetTitle } from "./sheetTitle";

export type DocListItem = {
  id: string;
  rowClassName: string;
  avatarBackground: string;
  initials: string;
  name: string;
  amount: string;
  subtitle: string;
  rightText: string;
  rightAccentColor?: string;
  ariaLabel: string;
};

export type DocListSection = {
  title: string;
  titleColor?: string;
  items: DocListItem[];
};

export type DocListProps = {
  sections: DocListSection[];
  onOpenItem: (id: string) => void;
};

/** Le 1er titre est dans l'en-tête de la feuille (comme « Récents » sur Réception) : la liste démarre sous l'en-tête. */
const LIST_TOP_PAD = 0;

const LIST_ROOT: CSSProperties = {
  margin: 0,
  paddingTop: LIST_TOP_PAD,
  paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 120px)",
  background: "#fff",
  overflow: "visible",
  overscrollBehavior: "contain",
};

/**
 * Comme Réception : seul `.sheet-content` défile ; styles passifs, pas de listeners scroll en JS.
 */
const DOC_LIST_SHEET_SCROLL_CSS = `
.facturation-page-root .sheet-content.doc-list-scroll-host:not(.sheet-content--locked) {
  overflow-y: auto;
  overscroll-behavior: contain;
  overscroll-behavior-y: contain;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
}

.facturation-page-root .sheet-content.doc-list-scroll-host.sheet-content--locked {
  overflow: hidden;
  touch-action: none;
}

.facturation-page-root
  .sheet-content.doc-list-scroll-host:not(.sheet-content--locked)
  .doc-list-root {
  overflow: visible;
  touch-action: pan-y;
  overscroll-behavior: contain;
}

.facturation-page-root
  .sheet-content.doc-list-scroll-host.sheet-content--locked
  .doc-list-root {
  overflow: hidden;
  touch-action: none;
}

.facturation-devis-row:active,
.facturation-facture-row:active,
.facturation-relance-row:active {
  background: #e5e5ea;
  transform: none;
}
`;

/** Titre de section : même style que `.recall-section-title` de Réception (22 pt gras, noir). */
const SECTION_TITLE: CSSProperties = {
  margin: 0,
  padding: "0 20px 8px",
  color: "#000",
  fontSize: 22,
  fontWeight: 700,
};

const SECTION_TITLE_FIRST: CSSProperties = {
  ...SECTION_TITLE,
  marginTop: 0,
};

const SECTION_TITLE_NEXT: CSSProperties = {
  ...SECTION_TITLE,
  marginTop: 28,
};

const LIST: CSSProperties = {
  margin: 0,
  padding: 0,
  listStyle: "none",
};

const ROW: CSSProperties = {
  position: "relative",
  display: "flex",
  alignItems: "center",
  gap: 12,
  boxSizing: "border-box",
  width: "100%",
  height: 68,
  margin: 0,
  padding: "12px 20px",
  border: "none",
  background: "#fff",
  textAlign: "left",
  font: "inherit",
  color: "inherit",
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
  WebkitAppearance: "none",
  appearance: "none",
  contain: "content",
};

const SEPARATOR: CSSProperties = {
  position: "absolute",
  right: 20,
  bottom: 0,
  left: 72,
  height: 0.5,
  background: "#e5e5ea",
};

const AVATAR: CSSProperties = {
  display: "flex",
  flexShrink: 0,
  alignItems: "center",
  justifyContent: "center",
  width: 40,
  height: 40,
  borderRadius: "50%",
  color: "#fff",
  fontSize: 15,
  fontWeight: 600,
};

const COL: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: 2,
};

const LINE: CSSProperties = {
  display: "flex",
  alignItems: "baseline",
  justifyContent: "space-between",
  gap: 12,
  minWidth: 0,
};

const NAME: CSSProperties = {
  margin: 0,
  overflow: "hidden",
  color: "#000",
  fontSize: 17,
  fontWeight: 600,
  lineHeight: 1.2,
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const AMOUNT: CSSProperties = {
  flexShrink: 0,
  color: "#000",
  fontSize: 17,
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
  lineHeight: 1.2,
};

const SUBJECT: CSSProperties = {
  margin: 0,
  flex: 1,
  minWidth: 0,
  overflow: "hidden",
  color: "#8e8e93",
  fontSize: 15,
  fontWeight: 400,
  lineHeight: 1.2,
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const DATE: CSSProperties = {
  flexShrink: 0,
  color: "#8e8e93",
  fontSize: 15,
  fontWeight: 400,
  lineHeight: 1.2,
};

const ROW_WRAPPER: CSSProperties = {
  margin: 0,
  padding: 0,
  listStyle: "none",
  contain: "content",
};

function DocListRow({
  item,
  onOpen,
}: {
  item: DocListItem;
  onOpen: (id: string) => void;
}) {
  const rightStyle: CSSProperties = item.rightAccentColor
    ? { ...DATE, color: item.rightAccentColor }
    : DATE;

  return (
    <li style={ROW_WRAPPER}>
      <button
        type="button"
        data-ctx-id={item.id}
        className={item.rowClassName}
        style={ROW}
        aria-label={item.ariaLabel}
        onClick={() => onOpen(item.id)}
      >
        <span
          style={{ ...AVATAR, background: item.avatarBackground }}
          aria-hidden
        >
          {item.initials}
        </span>
        <span style={COL}>
          <span style={LINE}>
            <span style={NAME}>{item.name}</span>
            <span style={AMOUNT}>{item.amount}</span>
          </span>
          <span style={LINE}>
            <span style={SUBJECT}>{item.subtitle}</span>
            <span style={rightStyle}>{item.rightText}</span>
          </span>
        </span>
        <span style={SEPARATOR} aria-hidden />
      </button>
    </li>
  );
}

function DocListSectionBlock({
  section,
  first,
  hoisted,
  onOpen,
}: {
  section: DocListSection;
  first: boolean;
  hoisted: boolean;
  onOpen: (id: string) => void;
}) {
  if (section.items.length === 0) return null;
  return (
    <>
      {first && hoisted ? null : (
        <h3 style={first ? SECTION_TITLE_FIRST : SECTION_TITLE_NEXT}>{section.title}</h3>
      )}
      <ul style={LIST}>
        {section.items.map((item) => (
          <DocListRow key={item.id} item={item} onOpen={onOpen} />
        ))}
      </ul>
    </>
  );
}

export function DocList({
  sections,
  onOpenItem,
}: DocListProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const visible = sections.filter((s) => s.items.length > 0);
  const hoisted = useHoistedSheetTitle(visible[0]?.title ?? null);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const scrollHost = root.closest<HTMLElement>(".sheet-content");
    if (!scrollHost) return;

    scrollHost.classList.add("doc-list-scroll-host");

    return () => {
      scrollHost.classList.remove("doc-list-scroll-host");
    };
  }, []);

  return (
    <div ref={rootRef} className="doc-list-root facturation-doc-list" style={LIST_ROOT}>
      <style>{DOC_LIST_SHEET_SCROLL_CSS}</style>
      {visible.map((section, index) => (
        <DocListSectionBlock
          key={section.title}
          section={section}
          first={index === 0}
          hoisted={hoisted}
          onOpen={onOpenItem}
        />
      ))}
    </div>
  );
}