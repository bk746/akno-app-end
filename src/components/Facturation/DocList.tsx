import {
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type PointerEvent,
} from "react";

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
  rootClassName: string;
  /** Masque le libellé feuille pour aligner avec l’onglet Devis (titre AppleSheet vide). */
  alignEmptySheetTitle?: boolean;
  sections: DocListSection[];
  onOpenItem: (id: string) => void;
};

const LIST_ROOT: CSSProperties = {
  paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 120px)",
  background: "#fff",
  overflow: "visible",
  touchAction: "pan-y",
  overscrollBehavior: "contain",
};

/**
 * Comme Réception : seul `.sheet-content` défile ; la liste ne crée pas de scroll imbriqué.
 * `overscroll-behavior: contain` évite le chaînage / rebond qui entraîne la feuille.
 */
const DOC_LIST_SHEET_SCROLL_CSS = `
.facturation-page-root .sheet-content.doc-list-scroll-host {
  overscroll-behavior: contain;
  overscroll-behavior-y: contain;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
}

.facturation-page-root .sheet-content.doc-list-scroll-host .doc-list-root {
  overflow: visible;
  touch-action: pan-y;
  overscroll-behavior: contain;
}
`;

const SECTION_TITLE: CSSProperties = {
  margin: 0,
  padding: "0 20px 10px",
  color: "#000",
  fontSize: 20,
  fontWeight: 700,
  lineHeight: 1.2,
  letterSpacing: -0.02,
};

const SECTION_TITLE_FIRST: CSSProperties = {
  ...SECTION_TITLE,
  marginTop: 20,
  paddingTop: 4,
};

const SECTION_TITLE_NEXT: CSSProperties = {
  ...SECTION_TITLE,
  marginTop: 36,
};

const LIST: CSSProperties = {
  margin: 0,
  padding: 0,
  listStyle: "none",
};

const TAP_SLOP_PX = 8;
const TAP_MAX_MS = 300;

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

/** Même hauteur qu’un `.recall-title` vide (onglet Devis) : padding seul, sans ligne « Factures ». */
const SHEET_TITLE_ALIGN_CSS = `
.facturation-page-root:has(.facturation-factures-list) .recall-title {
  margin: 0;
  padding: 16px 20px 8px;
  font-size: 0;
  line-height: 0;
  font-weight: 700;
  color: transparent;
  overflow: hidden;
  white-space: nowrap;
  box-sizing: border-box;
}
`;

function DocListRow({
  item,
  onOpen,
}: {
  item: DocListItem;
  onOpen: (id: string) => void;
}) {
  const tapRef = useRef<{
    x: number;
    y: number;
    t: number;
    pointerId: number;
    cancelled: boolean;
  } | null>(null);

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    tapRef.current = {
      x: e.clientX,
      y: e.clientY,
      t: performance.now(),
      pointerId: e.pointerId,
      cancelled: false,
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const start = tapRef.current;
    if (!start || start.cancelled || e.pointerId !== start.pointerId) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.hypot(dx, dy) >= TAP_SLOP_PX) {
      start.cancelled = true;
    }
  };

  const onPointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    const start = tapRef.current;
    tapRef.current = null;
    if (!start || e.pointerId !== start.pointerId) return;
    if (start.cancelled) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const dt = performance.now() - start.t;
    if (Math.hypot(dx, dy) < TAP_SLOP_PX && dt < TAP_MAX_MS) {
      e.stopPropagation();
      onOpen(item.id);
    }
  };

  const rightStyle: CSSProperties = item.rightAccentColor
    ? { ...DATE, color: item.rightAccentColor }
    : DATE;

  return (
    <li style={{ margin: 0, padding: 0, listStyle: "none" }}>
      <button
        type="button"
        className={item.rowClassName}
        style={ROW}
        aria-label={item.ariaLabel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          tapRef.current = null;
        }}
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
  onOpen,
}: {
  section: DocListSection;
  first: boolean;
  onOpen: (id: string) => void;
}) {
  if (section.items.length === 0) return null;
  const titleStyle: CSSProperties = {
    ...(first ? SECTION_TITLE_FIRST : SECTION_TITLE_NEXT),
    ...(section.titleColor ? { color: section.titleColor } : {}),
  };
  return (
    <>
      <h3 style={titleStyle}>{section.title}</h3>
      <ul style={LIST}>
        {section.items.map((item) => (
          <DocListRow key={item.id} item={item} onOpen={onOpen} />
        ))}
      </ul>
    </>
  );
}

export function DocList({
  rootClassName,
  alignEmptySheetTitle,
  sections,
  onOpenItem,
}: DocListProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const visible = sections.filter((s) => s.items.length > 0);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const scrollHost = root.closest<HTMLElement>(".sheet-content");
    if (!scrollHost) return;

    scrollHost.classList.add("doc-list-scroll-host");
    scrollHost.style.overscrollBehavior = "contain";
    scrollHost.style.touchAction = "pan-y";
    (scrollHost.style as CSSProperties & { webkitOverflowScrolling?: string })
      .webkitOverflowScrolling = "touch";

    return () => {
      scrollHost.classList.remove("doc-list-scroll-host");
      scrollHost.style.overscrollBehavior = "";
      scrollHost.style.touchAction = "";
      (scrollHost.style as CSSProperties & { webkitOverflowScrolling?: string })
        .webkitOverflowScrolling = "";
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className={`doc-list-root ${rootClassName}`}
      style={LIST_ROOT}
    >
      <style>{DOC_LIST_SHEET_SCROLL_CSS}</style>
      {alignEmptySheetTitle ? <style>{SHEET_TITLE_ALIGN_CSS}</style> : null}
      {visible.map((section, index) => (
        <DocListSectionBlock
          key={section.title}
          section={section}
          first={index === 0}
          onOpen={onOpenItem}
        />
      ))}
    </div>
  );
}