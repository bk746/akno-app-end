/* AD-102 · Onglet Clients : tous les clients (liste groupée par lettre, comme Contacts) et, au toucher,
   leur fiche complète (coordonnées, devis, factures, chantiers, rendez-vous, historique).
   La fiche réutilise ClientFicheScreen (mode « complet »), les autres usages restent inchangés. */
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ChevronRight, Pencil, Plus, Search, Trash2, Users, X } from "lucide-react";
import {
  CLIENT_DELETE_MESSAGE,
  ClientFicheScreen,
} from "../components/Facturation/ClientFiche";
import {
  LongPressMenuArea,
  type LongPressMenuConfig,
} from "../components/ui/IosContextMenu";
import { showToast } from "../components/AppToast";
import { NewClient, type NewClientDraft } from "../components/NewClient/NewClient";
import { PushPage } from "../components/StablePushPage";
import { hapticTap } from "../components/ClientFiche/haptics";
import { formatPhonePairs } from "../components/ClientFiche/phone";
import { ChantiersProvider, useChantiers } from "../store/chantiers";
import {
  getAllClientSnapshots,
  listAllContactRows,
  loadDevisFromSupabase,
  refreshContactRowsFromSupabase,
  saveNewClientContact,
  deleteClient,
  getClientEditInitial,
  updateClient,
  subscribeDevisStore,
  type DevisClientSnapshot,
} from "../store/devis";
import { ensureFacturesLoaded, subscribeUserFactures } from "../store/factures";
import { collator } from "../lib/intlCache";
import "./ClientsPage.css";

type ContactRowItem = { id: string; name: string };

const FR_BASE_COMPARE = collator("fr", { sensitivity: "base" }).compare;

function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "");
}

function normalizeForSearch(s: string): string {
  return stripAccents(s).toLowerCase();
}

function sectionLetter(name: string): string {
  const c = stripAccents(name).trim().charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : "#";
}

function initials(name: string): string {
  const parts = name
    .replace(/^(m\.|mme|mr|monsieur|madame)\s+/i, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0]!.charAt(0) + parts[parts.length - 1]!.charAt(0)).toUpperCase();
  }
  return (parts[0] ?? name).slice(0, 2).toUpperCase() || "?";
}

function secondaryLine(snap: DevisClientSnapshot | undefined): string {
  if (!snap) return "";
  const phone = snap.phone ? formatPhonePairs(snap.phone) || snap.phone : "";
  const city = snap.city?.trim() ?? "";
  const line = [phone, city].filter(Boolean).join(" · ");
  return line || snap.email?.trim() || "";
}

function groupByLetter(
  contacts: ContactRowItem[],
): { letter: string; items: ContactRowItem[] }[] {
  const sorted = [...contacts].sort((a, b) => FR_BASE_COMPARE(a.name, b.name));
  const map = new Map<string, ContactRowItem[]>();
  for (const c of sorted) {
    const letter = sectionLetter(c.name);
    const list = map.get(letter) ?? [];
    list.push(c);
    map.set(letter, list);
  }
  return [...map.keys()]
    .sort((a, b) => (a === "#" ? 1 : b === "#" ? -1 : FR_BASE_COMPARE(a, b)))
    .map((letter) => ({ letter, items: map.get(letter)! }));
}

const ClientRow = memo(function ClientRow({
  contact,
  detail,
  onOpen,
}: {
  contact: ContactRowItem;
  detail: string;
  onOpen: (contact: ContactRowItem) => void;
}) {
  return (
    /* AD-134 · data-ctx-id : appui long → menu contextuel iOS (Modifier / Supprimer). */
    <li className="clients-page__item" data-ctx-id={contact.id}>
      <button
        type="button"
        className="clients-page__row"
        onClick={() => onOpen(contact)}
      >
        <span className="clients-page__avatar" aria-hidden>
          {initials(contact.name)}
        </span>
        <span className="clients-page__row-text">
          <span className="clients-page__row-name">{contact.name}</span>
          {detail ? (
            <span className="clients-page__row-detail">{detail}</span>
          ) : null}
        </span>
        <ChevronRight
          className="clients-page__chevron"
          size={14}
          strokeWidth={2.4}
          aria-hidden
        />
      </button>
    </li>
  );
});

const SKELETON_WIDTHS = [58, 44, 66, 50, 38, 62, 46, 54] as const;

function ClientsPageContent() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const indexRef = useRef<HTMLDivElement>(null);
  const indexLetterRef = useRef<string | null>(null);
  const { chantiers } = useChantiers();
  const [contacts, setContacts] = useState<ContactRowItem[]>(() => listAllContactRows());
  const [loaded, setLoaded] = useState(false);
  /* AD-103 · le squelette a-t-il été affiché ? Si oui, la vraie liste arrive en fondu. */
  const [skeletonShown] = useState(() => contacts.length === 0);
  const revealClass = skeletonShown ? " clients-page__reveal" : "";
  const [profilesTick, setProfilesTick] = useState(0);
  const [docsRevision, setDocsRevision] = useState(0);
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newClientOpen, setNewClientOpen] = useState(false);
  /* AD-134 · modification / suppression d'un client. */
  const [selectedEdit, setSelectedEdit] = useState(false);
  const [editContact, setEditContact] = useState<ContactRowItem | null>(null);
  const [deleteContact, setDeleteContact] = useState<ContactRowItem | null>(null);
  const deletingRef = useRef(false);

  useEffect(() => {
    let active = true;
    void refreshContactRowsFromSupabase()
      .then((rows) => {
        if (!active) return;
        setContacts(rows);
        setProfilesTick((t) => t + 1);
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  /* Devis et factures : chargés ici aussi (la fiche doit être complète même si Facturation n'a pas été ouverte). */
  useEffect(() => {
    const bump = () => setDocsRevision((r) => r + 1);
    void loadDevisFromSupabase().then(bump);
    void ensureFacturesLoaded().then(bump);
    const offDevis = subscribeDevisStore(bump);
    const offFactures = subscribeUserFactures(bump);
    return () => {
      offDevis();
      offFactures();
    };
  }, []);

  const profiles = useMemo(() => {
    void profilesTick;
    return getAllClientSnapshots();
  }, [profilesTick, contacts]);

  const filtered = useMemo(() => {
    const q = normalizeForSearch(query.trim());
    if (!q) return contacts;
    return contacts.filter((c) => {
      const snap = profiles[c.id];
      const hay = [c.name, snap?.phone ?? "", snap?.email ?? "", snap?.city ?? ""].join(" ");
      if (normalizeForSearch(hay).includes(q)) return true;
      const qDigits = q.replace(/\D/g, "");
      return (
        qDigits.length >= 2 &&
        (snap?.phone ?? "").replace(/\D/g, "").includes(qDigits)
      );
    });
  }, [contacts, profiles, query]);

  const sections = useMemo(() => groupByLetter(filtered), [filtered]);
  const isSearching = query.trim().length > 0;
  const showIndex = !isSearching && !searchFocused && sections.length >= 5;

  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const next = el.scrollTop > 38;
    setCollapsed((prev) => (prev === next ? prev : next));
  }, []);

  const openClient = useCallback((contact: ContactRowItem) => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
    setSelectedId(contact.id);
  }, []);

  const openNewClient = () => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
    void hapticTap("light");
    setNewClientOpen(true);
  };

  const handleSaveNewClient = (draft: NewClientDraft) => {
    const snap = saveNewClientContact(draft);
    setContacts((prev) => [...prev, { id: snap.contactId, name: snap.name }]);
    setProfilesTick((t) => t + 1);
  };

  const cancelSearch = () => {
    setQuery("");
    setSearchFocused(false);
    searchRef.current?.blur();
  };

  const scrollToLetter = (letter: string) => {
    const root = scrollRef.current;
    if (!root) return;
    const section = root.querySelector<HTMLElement>(
      '[data-clients-section="' + letter + '"]',
    );
    if (!section) return;
    section.scrollIntoView({ block: "start", behavior: "auto" });
    if (indexLetterRef.current !== letter) {
      indexLetterRef.current = letter;
      void hapticTap("select");
    }
  };

  const letterFromPointer = (clientY: number): string | null => {
    const el = indexRef.current;
    if (!el || sections.length === 0) return null;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(0.999, Math.max(0, (clientY - rect.top) / rect.height));
    return sections[Math.floor(ratio * sections.length)]?.letter ?? null;
  };

  const onIndexPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    indexRef.current?.setPointerCapture(e.pointerId);
    const letter = letterFromPointer(e.clientY);
    if (letter) scrollToLetter(letter);
  };

  const onIndexPointerMove = (e: React.PointerEvent) => {
    if (!indexRef.current?.hasPointerCapture(e.pointerId)) return;
    const letter = letterFromPointer(e.clientY);
    if (letter) scrollToLetter(letter);
  };

  const onIndexPointerEnd = () => {
    indexLetterRef.current = null;
  };

  const reloadContacts = useCallback(() => {
    setContacts(listAllContactRows());
    setProfilesTick((t) => t + 1);
    void refreshContactRowsFromSupabase().then((rows) => {
      setContacts(rows);
      setProfilesTick((t) => t + 1);
    });
  }, []);

  const getClientMenu = useCallback(
    (id: string): LongPressMenuConfig | null => {
      const contact = contacts.find((c) => c.id === id);
      if (!contact) return null;
      return {
        cardLabel: `Ouvrir la fiche de ${contact.name}`,
        menuLabel: "Actions client",
        cardBackground: "#ffffff",
        onOpenCard: () => {
          setSelectedEdit(false);
          setSelectedId(contact.id);
        },
        items: [
          {
            key: "edit",
            label: "Modifier",
            icon: <Pencil size={20} strokeWidth={2} aria-hidden />,
            onSelect: () => setEditContact(contact),
          },
          {
            key: "delete",
            label: "Supprimer",
            destructive: true,
            icon: <Trash2 size={20} strokeWidth={2} aria-hidden />,
            onSelect: () => setDeleteContact(contact),
          },
        ],
      };
    },
    [contacts],
  );

  const confirmDeleteContact = () => {
    const target = deleteContact;
    setDeleteContact(null);
    if (!target || deletingRef.current) return;
    deletingRef.current = true;
    setContacts((prev) => prev.filter((c) => c.id !== target.id));
    void deleteClient(target.id, target.name).then((res) => {
      deletingRef.current = false;
      if (!res.ok) showToast(res.error, "error");
      reloadContacts();
    });
  };

  const countLabel =
    contacts.length === 1 ? "1 client" : contacts.length + " clients";

  return (
    <div className="clients-page">
      <header
        className={"clients-page__nav" + (collapsed ? " clients-page__nav--collapsed" : "")}
      >
        <span className="clients-page__nav-title" aria-hidden={!collapsed}>
          Clients
        </span>
        <button
          type="button"
          className="clients-page__add"
          aria-label="Nouveau client"
          onClick={openNewClient}
        >
          <Plus size={20} strokeWidth={2.2} aria-hidden />
        </button>
      </header>

      <div ref={scrollRef} className="clients-page__scroll" onScroll={onScroll}>
        <h1 className="clients-page__title">Clients</h1>

        <div className="clients-page__search-row">
          <label className="clients-page__search">
            <Search
              className="clients-page__search-icon"
              size={16}
              strokeWidth={2.4}
              aria-hidden
            />
            <input
              ref={searchRef}
              type="search"
              className="clients-page__search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => {
                if (!query.trim()) setSearchFocused(false);
              }}
              placeholder="Rechercher"
              aria-label="Rechercher un client"
              enterKeyHint="search"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
            />
            {query.length > 0 ? (
              <button
                type="button"
                className="clients-page__search-clear"
                aria-label="Effacer la recherche"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => setQuery("")}
              >
                <X size={10} strokeWidth={3.2} aria-hidden />
              </button>
            ) : null}
          </label>
          {searchFocused ? (
            <button
              type="button"
              className="clients-page__search-cancel"
              onPointerDown={(e) => e.preventDefault()}
              onClick={cancelSearch}
            >
              Annuler
            </button>
          ) : null}
        </div>

        {contacts.length === 0 ? (
          loaded ? (
            <div className={"clients-page__empty" + revealClass}>
              <Users
                className="clients-page__empty-icon"
                size={44}
                strokeWidth={1.6}
                aria-hidden
              />
              <p className="clients-page__empty-title">Aucun client</p>
              <p className="clients-page__empty-help">
                Tes clients apparaissent ici dès que tu crées un devis, un chantier ou un
                client avec le bouton +.
              </p>
            </div>
          ) : (
            /* AD-103 · chargement : squelette discret au lieu d'une page blanche. */
            <div className="clients-page__skeleton" aria-busy="true" aria-label="Chargement des clients">
              <ul className="clients-page__group">
                {SKELETON_WIDTHS.map((w, i) => (
                  <li key={i} className="clients-page__item">
                    <div className="clients-page__row clients-page__skeleton-row">
                      <span className="clients-page__avatar clients-page__skeleton-avatar" />
                      <span className="clients-page__row-text">
                        <span className="clients-page__skeleton-line" style={{ width: `${w}%` }} />
                        <span
                          className="clients-page__skeleton-line clients-page__skeleton-line--small"
                          style={{ width: `${Math.round(w * 0.6)}%` }}
                        />
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )
        ) : isSearching && filtered.length === 0 ? (
          <div className="clients-page__empty clients-page__empty--search">
            <Search
              className="clients-page__empty-icon"
              size={40}
              strokeWidth={1.8}
              aria-hidden
            />
            <p className="clients-page__empty-title">Aucun résultat</p>
            <p className="clients-page__empty-help">
              Aucun client ne correspond à « {query.trim()} ».
            </p>
          </div>
        ) : (
          <LongPressMenuArea getMenu={getClientMenu}>
            {sections.map(({ letter, items }) => (
              <section
                key={letter}
                className={"clients-page__section" + revealClass}
                data-clients-section={letter}
                aria-label={letter}
              >
                <h2 className="clients-page__section-title">{letter}</h2>
                <ul className="clients-page__group">
                  {items.map((contact) => (
                    <ClientRow
                      key={contact.id}
                      contact={contact}
                      detail={secondaryLine(profiles[contact.id])}
                      onOpen={openClient}
                    />
                  ))}
                </ul>
              </section>
            ))}
            {!isSearching ? (
              <p className="clients-page__count">{countLabel}</p>
            ) : null}
          </LongPressMenuArea>
        )}
      </div>

      {showIndex ? (
        <div
          ref={indexRef}
          className="clients-page__index"
          aria-label="Index alphabétique"
          onPointerDown={onIndexPointerDown}
          onPointerMove={onIndexPointerMove}
          onPointerUp={onIndexPointerEnd}
          onPointerCancel={onIndexPointerEnd}
        >
          {sections.map(({ letter }) => (
            <span key={letter} className="clients-page__index-letter">
              {letter}
            </span>
          ))}
        </div>
      ) : null}

      <PushPage
        open={selectedId != null}
        onClose={() => {
          setSelectedId(null);
          setSelectedEdit(false);
          reloadContacts();
        }}
        title=""
        transparentHeader
      >
        {selectedId ? (
          <ClientFicheScreen
            key={selectedId + (selectedEdit ? "-edit" : "")}
            contactId={selectedId}
            listRevision={docsRevision}
            complet
            chantiersSource={chantiers}
            startEditing={selectedEdit}
            onClientChanged={reloadContacts}
            onClientDeleted={() => {
              setSelectedId(null);
              setSelectedEdit(false);
              reloadContacts();
            }}
          />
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
            saveCelebration
            onClose={() => setNewClientOpen(false)}
            onSave={handleSaveNewClient}
          />
        ) : null}
      </PushPage>
      <PushPage
        open={editContact != null}
        onClose={() => {
          setEditContact(null);
          reloadContacts();
        }}
        title=""
        transparentHeader
      >
        {editContact ? (
          <NewClient
            key={editContact.id}
            edit
            initial={(() => {
              const init = getClientEditInitial(editContact.id);
              return {
                firstName: init.name || editContact.name,
                lastName: "",
                phone: init.phone,
                email: init.email,
                address: init.address,
                notes: init.notes,
                pro: init.pro,
                siren: init.siren,
              };
            })()}
            onClose={() => setEditContact(null)}
            onSave={(draft: NewClientDraft) => {
              const target = editContact;
              void updateClient(target.id, {
                name: `${draft.firstName} ${draft.lastName}`.trim(),
                phone: draft.phone,
                email: draft.email,
                address: draft.address,
                notes: draft.notes,
                pro: draft.pro,
                siren: draft.siren,
              }).then((res) => {
                if (!res.ok) showToast(res.error, "error");
                reloadContacts();
              });
            }}
          />
        ) : null}
      </PushPage>

      {deleteContact ? (
        <div
          role="alertdialog"
          aria-modal
          aria-labelledby="clients-delete-title"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 30000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            background: "rgba(0, 0, 0, 0.4)",
            boxSizing: "border-box",
          }}
          onClick={() => setDeleteContact(null)}
        >
          <div
            style={{
              width: "min(270px, 100%)",
              borderRadius: 14,
              background: "rgba(255, 255, 255, 0.96)",
              overflow: "hidden",
              textAlign: "center",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ padding: "20px 16px 16px" }}>
              <p
                id="clients-delete-title"
                style={{ margin: "0 0 6px", fontSize: 17, fontWeight: 600, lineHeight: 1.25 }}
              >
                Supprimer ce client ?
              </p>
              <p style={{ margin: 0, fontSize: 13, lineHeight: 1.35, color: "rgba(60, 60, 67, 0.85)" }}>
                {CLIENT_DELETE_MESSAGE}
              </p>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                borderTop: "0.5px solid rgba(60, 60, 67, 0.16)",
              }}
            >
              <button
                type="button"
                onClick={() => setDeleteContact(null)}
                style={{ margin: 0, padding: "12px 8px", border: "none", borderRight: "0.5px solid rgba(60, 60, 67, 0.16)", background: "transparent", font: "inherit", fontSize: 17, color: "#007aff", cursor: "pointer" }}
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={confirmDeleteContact}
                style={{ margin: 0, padding: "12px 8px", border: "none", background: "transparent", font: "inherit", fontSize: 17, fontWeight: 600, color: "#ff3b30", cursor: "pointer" }}
              >
                Supprimer
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ClientsPage() {
  return (
    <ChantiersProvider>
      <ClientsPageContent />
    </ChantiersProvider>
  );
}

export default ClientsPage;
