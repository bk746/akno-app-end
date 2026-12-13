import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Plus, Search, X } from "lucide-react";
import { ClientFicheScreen } from "../Facturation/ClientFiche";
import { hapticTap } from "../ClientFiche/haptics";
import { NewClient, type NewClientDraft } from "../NewClient/NewClient";
import { PushPage } from "../StablePushPage";
import {
  FacturationSheetEmpty,
  sheetEmptyPresets,
} from "../Facturation/FacturationSheetEmpty";
import {
  appendUserContactRow,
  getClientSnapshotByContactId,
  refreshContactRowsFromSupabase,
  registerUserClientProfile,
  saveClientPro,
} from "../../store/devis";
import { collator } from "../../lib/intlCache";
import "./ContactsList.css";


const SEARCH_DOCK_FLOAT: CSSProperties = {
  position: "absolute",
  left: 0,
  right: 0,
  bottom: 0,
  zIndex: 4,
  flex: "none",
  pointerEvents: "none",
  background:
    "linear-gradient(to top, #fff 68%, rgba(255, 255, 255, 0.92) 84%, rgba(255, 255, 255, 0))",
};

const SEARCH_ROW_POINTER: CSSProperties = {
  pointerEvents: "auto",
};

const SEARCH_CLEAR_BTN: CSSProperties = {
  display: "flex",
  flex: "none",
  alignItems: "center",
  justifyContent: "center",
  width: 22,
  height: 22,
  margin: 0,
  padding: 0,
  border: "none",
  borderRadius: "50%",
  background: "rgba(120, 120, 128, 0.35)",
  color: "rgba(60, 60, 67, 0.75)",
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
};

const NO_RESULTS_STYLE: CSSProperties = {
  margin: 0,
  padding: "48px 24px",
  fontSize: 17,
  fontWeight: 400,
  lineHeight: 1.35,
  color: "#8E8E93",
  textAlign: "center",
};

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

/** Tri FR insensible à la casse/accents : un seul Collator au lieu d'un par comparaison. */
const FR_BASE_COMPARE = collator("fr", { sensitivity: "base" }).compare;

function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "");
}

function normalizeForSearch(s: string): string {
  return stripAccents(s).toLowerCase();
}

function sectionLetter(name: string): string {
  const base = stripAccents(name).trim();
  const c = base.charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : "#";
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

function contactSearchHaystack(contactId: string, fallbackName: string): string {
  const snap = getClientSnapshotByContactId(contactId);
  if (!snap) return fallbackName;
  return [snap.name, snap.phone ?? "", snap.email ?? ""].filter(Boolean).join(" ");
}

function groupByLetter(
  contacts: { id: string; name: string }[],
): { letter: string; items: { id: string; name: string }[] }[] {
  const sorted = [...contacts].sort((a, b) =>
    FR_BASE_COMPARE(a.name, b.name),
  );
  const map = new Map<string, { id: string; name: string }[]>();
  for (const c of sorted) {
    const letter = sectionLetter(c.name);
    const list = map.get(letter) ?? [];
    list.push(c);
    map.set(letter, list);
  }
  const letters = [...map.keys()].sort((a, b) =>
    FR_BASE_COMPARE(a, b),
  );
  return letters.map((letter) => ({ letter, items: map.get(letter)! }));
}

function measureModalSheetHeader(scrollEl: HTMLElement): number {
  const sheet = scrollEl.closest(".modal-sheet");
  if (!sheet) return 88;
  const floated = sheet.querySelector<HTMLElement>(".modal-sheet-header-float");
  if (floated) {
    return floated.getBoundingClientRect().height;
  }
  const grabber = sheet.querySelector<HTMLElement>(".modal-sheet-grabber");
  const header = sheet.querySelector<HTMLElement>(".modal-sheet-header");
  if (grabber && header) {
    const top = grabber.getBoundingClientRect().top;
    const bottom = header.getBoundingClientRect().bottom;
    return bottom - top;
  }
  return 88;
}

type ContactRowItem = { id: string; name: string };

/** Ligne mémoïsée : ouvrir une fiche ou taper dans la recherche ne re-rend plus toutes les lignes. */
const ContactRow = memo(function ContactRow({
  contact,
  onOpen,
}: {
  contact: ContactRowItem;
  onOpen: (contact: ContactRowItem) => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="contacts-list__row"
        onClick={() => onOpen(contact)}
      >
        <span className="contacts-list__avatar" aria-hidden>
          {initials(contact.name)}
        </span>
        <span className="contacts-list__name">{contact.name}</span>
      </button>
    </li>
  );
});

export function ContactsList() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const indexRef = useRef<HTMLDivElement>(null);
  const indexLetterRef = useRef<string | null>(null);
  const [headerHeight, setHeaderHeight] = useState(88);
  const [contacts, setContacts] = useState<{ id: string; name: string }[]>([]);
  const [query, setQuery] = useState("");
  const [clientOpen, setClientOpen] = useState(false);
  const [newClientOpen, setNewClientOpen] = useState(false);
  const [selectedContactId, setSelectedContactId] = useState<string | null>(
    null,
  );

  const filtered = useMemo(() => {
    const q = normalizeForSearch(query.trim());
    if (!q) return contacts;
    return contacts.filter((c) =>
      normalizeForSearch(contactSearchHaystack(c.id, c.name)).includes(q),
    );
  }, [contacts, query]);

  const sections = useMemo(() => groupByLetter(filtered), [filtered]);
  const isSearching = query.trim().length > 0;
  const noSearchResults = isSearching && filtered.length === 0;
  const noContactsAtAll = !isSearching && contacts.length === 0;

  useEffect(() => {
    let active = true;
    void refreshContactRowsFromSupabase().then((rows) => {
      if (active) setContacts(rows);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;

    const syncHeader = (resetScroll: boolean) => {
      const height = measureModalSheetHeader(scrollEl);
      setHeaderHeight(height);
      if (resetScroll) {
        requestAnimationFrame(() => {
          scrollEl.scrollTop = 0;
        });
      }
    };

    syncHeader(true);
    const afterOpen = window.setTimeout(() => syncHeader(true), 550);

    const sheet = scrollEl.closest(".modal-sheet");
    const observeTarget =
      sheet?.querySelector<HTMLElement>(".modal-sheet-header-float") ??
      sheet?.querySelector<HTMLElement>(".modal-sheet-grabber") ??
      sheet;

    const resizeObserver = new ResizeObserver(() => syncHeader(false));
    if (observeTarget) resizeObserver.observe(observeTarget);

    const onWindowResize = () => syncHeader(false);
    window.addEventListener("resize", onWindowResize);

    return () => {
      window.clearTimeout(afterOpen);
      resizeObserver.disconnect();
      window.removeEventListener("resize", onWindowResize);
    };
  }, []);

  const scrollToLetter = (letter: string) => {
    const root = scrollRef.current;
    if (!root) return;
    const section = root.querySelector<HTMLElement>(
      `[data-contacts-section="${letter}"]`,
    );
    if (section) {
      section.scrollIntoView({ block: "start", behavior: "auto" });
      if (indexLetterRef.current !== letter) {
        indexLetterRef.current = letter;
        void hapticTap("select");
      }
    }
  };

  const letterFromPointer = (clientY: number): string | null => {
    const el = indexRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (clientY < rect.top || clientY > rect.bottom) return null;
    const ratio = (clientY - rect.top) / rect.height;
    const i = Math.min(
      LETTERS.length - 1,
      Math.max(0, Math.floor(ratio * LETTERS.length)),
    );
    return LETTERS[i];
  };

  const onIndexPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const letter = letterFromPointer(e.clientY);
    if (letter) scrollToLetter(letter);
    indexRef.current?.setPointerCapture(e.pointerId);
  };

  const onIndexPointerMove = (e: React.PointerEvent) => {
    if (!indexRef.current?.hasPointerCapture(e.pointerId)) return;
    const letter = letterFromPointer(e.clientY);
    if (letter) scrollToLetter(letter);
  };

  const onIndexPointerEnd = () => {
    indexLetterRef.current = null;
  };

  const openClient = useCallback((contact: { id: string; name: string }) => {
    setSelectedContactId(contact.id);
    setClientOpen(true);
  }, []);

  const handleSaveNewClient = (draft: NewClientDraft) => {
    const name = `${draft.firstName} ${draft.lastName}`.trim();
    const id = `contact-${Date.now()}`;
    appendUserContactRow({ id, name });
    registerUserClientProfile({
      contactId: id,
      name,
      phone: draft.phone.trim() || undefined,
      email: draft.email.trim() || undefined,
      address: draft.address.trim() || undefined,
      ...(draft.pro ? { pro: true } : {}),
      ...(draft.pro && draft.siren ? { siren: draft.siren } : {}),
    });
    if (draft.pro) void saveClientPro(id, { pro: true, siren: draft.siren });
    setContacts((prev) => [...prev, { id, name }]);
  };

  const openNewClient = () => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
    setNewClientOpen(true);
  };

  return (
    <div
      className="contacts-list"
      style={
        {
          "--contacts-sheet-header-height": `${headerHeight}px`,
        } as React.CSSProperties
      }
    >
      <div className="contacts-list__main">
        <div
          ref={scrollRef}
          className="contacts-list__scroll"
          style={{
            paddingBottom:
              "calc(env(safe-area-inset-bottom, 0px) + 62px)",
          }}
        >
          <div
            className="contacts-list__scroll-spacer"
            style={{ height: headerHeight }}
            aria-hidden
          />
          {noContactsAtAll ? (
            <FacturationSheetEmpty {...sheetEmptyPresets.client} />
          ) : noSearchResults ? (
            <p style={NO_RESULTS_STYLE}>Aucun résultat</p>
          ) : (
            sections.map(({ letter, items }) => (
              <section
                key={letter}
                className="contacts-list__section"
                data-contacts-section={letter}
              >
                <h3 className="contacts-list__section-title">{letter}</h3>
                <ul className="contacts-list__rows">
                  {items.map((contact) => (
                    <ContactRow
                      key={contact.id}
                      contact={contact}
                      onOpen={openClient}
                    />
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>

        {!isSearching && !noContactsAtAll ? (
          <div
            ref={indexRef}
            className="contacts-list__index"
            aria-label="Index alphabétique"
            onPointerDown={onIndexPointerDown}
            onPointerMove={onIndexPointerMove}
            onPointerUp={onIndexPointerEnd}
            onPointerCancel={onIndexPointerEnd}
          >
            {LETTERS.map((letter) => (
              <span key={letter} className="contacts-list__index-letter">
                {letter}
              </span>
            ))}
          </div>
        ) : null}

        <div className="contacts-list__search-wrap" style={SEARCH_DOCK_FLOAT}>
          <div
            className="contacts-list__search-row"
            style={SEARCH_ROW_POINTER}
          >
            <label className="contacts-list__search">
              <Search
                className="contacts-list__search-icon"
                size={17}
                strokeWidth={2.2}
                aria-hidden
              />
              <input
                type="search"
                className="contacts-list__search-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Recherche"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
              />
              {query.length > 0 ? (
                <button
                  type="button"
                  style={SEARCH_CLEAR_BTN}
                  aria-label="Effacer la recherche"
                  onClick={() => setQuery("")}
                >
                  <X size={12} strokeWidth={2.5} aria-hidden />
                </button>
              ) : null}
            </label>
            <button
              type="button"
              className="contacts-list__add"
              aria-label="Nouveau client"
              onClick={openNewClient}
            >
              <Plus size={22} strokeWidth={2.4} aria-hidden />
            </button>
          </div>
        </div>
      </div>

      <PushPage
        open={clientOpen}
        onClose={() => {
          setClientOpen(false);
          setSelectedContactId(null);
        }}
        title=""
        transparentHeader
      >
        {selectedContactId ? (
          <ClientFicheScreen contactId={selectedContactId} />
        ) : null}
      </PushPage>

      <PushPage
        open={newClientOpen}
        onClose={() => setNewClientOpen(false)}
        title=""
        transparentHeader
      >
        {newClientOpen ? (
          <NewClient
            onClose={() => setNewClientOpen(false)}
            onSave={handleSaveNewClient}
          />
        ) : null}
      </PushPage>
    </div>
  );
}

export default ContactsList;