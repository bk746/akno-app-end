import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEventHandler,
} from "react";
import {
  Check,
  ChevronRight,
  MapPin,
  Phone,
  Search,
  X,
} from "lucide-react";
import {
  memberFullName,
  memberInitials,
  useTeam,
} from "../../store/team";
import type {
  ChantierStatusInput,
  NewChantierInput,
} from "../../store/chantiers";
import type { Chantier } from "../../store/chantiers";
import {
  DEVIS_STATUS_COLOR,
  DEVIS_STATUS_LABEL,
  formatClientSnapshotAddress,
  formatDevisAmountTtc,
  getClientSnapshotByContactId,
  listAllContactRows,
  listDevisForClientContact,
  registerUserClientProfile,
  type ClientDevisListItem,
  type DevisClientSnapshot,
} from "../../store/devis";
import { NewClient, type NewClientDraft } from "../NewClient/NewClient";
import { PushPage } from "../PushPage/PushPage";
import { AddressAutocomplete, type AddressPickResult } from "./AddressAutocomplete";
import "./NewChantier.css";
import "./AddressAutocomplete.css";

const STATUS_OPTIONS: ChantierStatusInput[] = [
  "En cours",
  "À venir",
  "Terminé",
  "En retard",
];

const AKNO_USER_CONTACTS_KEY = "akno-user-contacts";
const CHANTIER_DEMO_LINKS_KEY = "akno.chantier.demo-links.v1";

export type ChantierDemoLink = {
  title: string;
  client: string;
  clientId: string;
  devisId?: string;
  lat?: number;
  lng?: number;
  createdAt: string;
};

export type NewChantierDraft = Omit<NewChantierInput, "lat" | "lng"> & {
  clientId?: string;
  devisId?: string;
  lat?: number;
  lng?: number;
};

export type NewChantierProps = {
  onClose: () => void;
  onSave: (draft: NewChantierDraft) => Promise<void>;
  initial?: Chantier;
  heading?: string;
  submitLabel?: string;
  savingLabel?: string;
};

function isoToday(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "");
}

function normalizeForSearch(s: string): string {
  return stripAccents(s).toLowerCase();
}

function contactSearchHaystack(contactId: string, fallbackName: string): string {
  const snap = getClientSnapshotByContactId(contactId);
  if (!snap) return fallbackName;
  return [snap.name, snap.phone ?? "", snap.email ?? "", snap.city ?? ""]
    .filter(Boolean)
    .join(" ");
}

function parseFrenchAddress(full: string): {
  address?: string;
  postalCode?: string;
  city?: string;
} {
  const t = full.trim();
  const m = t.match(/^(.+?),\s*(\d{5})\s+(.+)$/);
  if (m) {
    return { address: m[1]?.trim(), postalCode: m[2], city: m[3]?.trim() };
  }
  const m2 = t.match(/(\d{5})\s+(.+)$/);
  if (m2) {
    return {
      address: t.slice(0, m2.index).replace(/,\s*$/, "").trim() || undefined,
      postalCode: m2[1],
      city: m2[2]?.trim(),
    };
  }
  return { address: t || undefined };
}

function readUserContactsStore(): { id: string; name: string }[] {
  try {
    const raw = localStorage.getItem(AKNO_USER_CONTACTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { id: string; name: string }[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function appendUserContactFromDraft(draft: NewClientDraft): {
  id: string;
  name: string;
} {
  const name = `${draft.firstName} ${draft.lastName}`.trim();
  const id = `contact-${Date.now()}`;
  const rows = readUserContactsStore();
  rows.push({ id, name });
  localStorage.setItem(AKNO_USER_CONTACTS_KEY, JSON.stringify(rows));
  const parsed = parseFrenchAddress(draft.address);
  registerUserClientProfile({
    contactId: id,
    name,
    phone: draft.phone.trim() || undefined,
    email: draft.email.trim() || undefined,
    address: parsed.address,
    postalCode: parsed.postalCode,
    city: parsed.city,
  });
  return { id, name };
}

function persistChantierDemoLink(link: ChantierDemoLink) {
  try {
    const raw = localStorage.getItem(CHANTIER_DEMO_LINKS_KEY);
    const parsed = raw ? (JSON.parse(raw) as ChantierDemoLink[]) : [];
    const list = Array.isArray(parsed) ? parsed : [];
    list.push(link);
    localStorage.setItem(CHANTIER_DEMO_LINKS_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

function encodeChantierMeta(
  notes: string,
  meta: { clientId?: string; devisId?: string; lat?: number; lng?: number },
): string {
  const tag = `<!--akno-chantier-meta:${encodeURIComponent(JSON.stringify(meta))}-->`;
  const trimmed = notes.trim();
  return trimmed ? `${tag}\n${trimmed}` : tag;
}

function formatFrenchDatePill(iso: string): string {
  try {
    const d = new Date(`${iso}T12:00:00`);
    return d.toLocaleDateString("fr-FR", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

function ClientPickerBody({
  selectedId,
  onSelect,
  onNewClient,
}: {
  selectedId: string | null;
  onSelect: (contactId: string) => void;
  onNewClient: () => void;
}) {
  const [query, setQuery] = useState("");
  const contacts = useMemo(() => listAllContactRows(), []);

  const filtered = useMemo(() => {
    const q = normalizeForSearch(query.trim());
    if (!q) return contacts;
    return contacts.filter((c) =>
      normalizeForSearch(contactSearchHaystack(c.id, c.name)).includes(q),
    );
  }, [contacts, query]);

  return (
    <div className="chantier-form-picker">
      <div className="chantier-form-picker__search-wrap">
        <label className="chantier-form-picker__search">
          <Search size={17} strokeWidth={2.2} aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Recherche"
            autoComplete="off"
            spellCheck={false}
          />
          {query ? (
            <button
              type="button"
              className="chantier-form-picker__search-clear"
              aria-label="Effacer"
              onClick={() => setQuery("")}
            >
              <X size={12} strokeWidth={2.5} aria-hidden />
            </button>
          ) : null}
        </label>
      </div>
      <ul className="chantier-form-picker__list">
        {filtered.map((row) => {
          const snap = getClientSnapshotByContactId(row.id);
          const city = snap?.city ?? "";
          return (
            <li key={row.id}>
              <button
                type="button"
                className="chantier-form-picker__row"
                aria-pressed={selectedId === row.id}
                onClick={() => onSelect(row.id)}
              >
                <span className="chantier-form-picker__row-main">
                  <span className="chantier-form-picker__row-title">
                    {row.name}
                  </span>
                  {city ? (
                    <span className="chantier-form-picker__row-sub">{city}</span>
                  ) : null}
                </span>
                {selectedId === row.id ? (
                  <Check size={20} color="#007AFF" strokeWidth={2.5} aria-hidden />
                ) : (
                  <ChevronRight size={18} color="#C7C7CC" aria-hidden />
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        className="chantier-form-picker__footer-link"
        onClick={onNewClient}
      >
        Nouveau client
      </button>
    </div>
  );
}

function DevisPickerBody({
  items,
  selectedId,
  onSelect,
}: {
  items: ClientDevisListItem[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  return (
    <div className="chantier-form-picker">
      <ul className="chantier-form-picker__list chantier-form-picker__list--tight">
        <li>
          <button
            type="button"
            className="chantier-form-picker__row"
            onClick={() => onSelect(null)}
          >
            <span className="chantier-form-picker__row-title">
              Aucun devis lié
            </span>
            {!selectedId ? (
              <Check size={20} color="#007AFF" strokeWidth={2.5} aria-hidden />
            ) : null}
          </button>
        </li>
        {items.map((d) => (
          <li key={d.id}>
            <button
              type="button"
              className="chantier-form-picker__row chantier-form-picker__row--devis"
              onClick={() => onSelect(d.id)}
            >
              <span className="chantier-form-picker__devis-main">
                <span className="chantier-form-picker__devis-line">
                  <span className="chantier-form-picker__devis-number">
                    {d.number}
                  </span>
                  <span
                    className="chantier-form-picker__devis-status"
                    style={{ color: DEVIS_STATUS_COLOR[d.status] }}
                  >
                    {DEVIS_STATUS_LABEL[d.status]}
                  </span>
                </span>
                <span className="chantier-form-picker__row-title">
                  {d.subject}
                </span>
                <span className="chantier-form-picker__row-sub">
                  {formatDevisAmountTtc(d.amountTtc)}
                </span>
              </span>
              {selectedId === d.id ? (
                <Check size={20} color="#007AFF" strokeWidth={2.5} aria-hidden />
              ) : (
                <ChevronRight size={18} color="#C7C7CC" aria-hidden />
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function NewChantier({
  onClose,
  onSave,
  initial,
  heading = "Nouveau chantier",
  submitLabel = "Ajouter",
  savingLabel = "Ajout…",
}: NewChantierProps) {
  const { members } = useTeam();
  const titleRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const mountedRef = useRef(true);
  const keyboardOpenRef = useRef(false);
  const viewportBaselineRef = useRef(0);
  const focusScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const [title, setTitle] = useState(initial?.title ?? "");
  const [contactId, setContactId] = useState<string | null>(null);
  const [clientSnapshot, setClientSnapshot] =
    useState<DevisClientSnapshot | null>(null);
  const [devisId, setDevisId] = useState<string | null>(null);
  const [address, setAddress] = useState(initial?.adresse ?? "");
  const [geoLat, setGeoLat] = useState<number | undefined>();
  const [geoLng, setGeoLng] = useState<number | undefined>();
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [startDate, setStartDate] = useState(
    () => initial?.startDate ?? isoToday(),
  );
  const [endDate, setEndDate] = useState(
    () => initial?.endDate ?? isoToday(30),
  );
  const [status, setStatus] = useState<ChantierStatusInput>(
    initial?.status ?? "À venir",
  );
  const [teamIds, setTeamIds] = useState<string[]>(initial?.equipe ?? []);
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [saving, setSaving] = useState(false);

  const [clientPickerOpen, setClientPickerOpen] = useState(false);
  const [devisPickerOpen, setDevisPickerOpen] = useState(false);
  const [newClientOpen, setNewClientOpen] = useState(false);

  const clientLabel = clientSnapshot?.name ?? "";
  const clientCity = clientSnapshot?.city ?? "";

  const devisItems = useMemo(
    () => (contactId ? listDevisForClientContact(contactId) : []),
    [contactId, devisPickerOpen, clientPickerOpen],
  );

  const selectedDevis = useMemo(
    () => devisItems.find((d) => d.id === devisId) ?? null,
    [devisItems, devisId],
  );

  const canSave =
    title.trim().length > 0 &&
    address.trim().length > 0 &&
    Boolean(contactId) &&
    !saving;

  const sortedMembers = useMemo(
    () =>
      [...members].sort((a, b) =>
        memberFullName(a).localeCompare(memberFullName(b), "fr", {
          sensitivity: "base",
        }),
      ),
    [members],
  );

  const applyClient = useCallback((id: string) => {
    const snap = getClientSnapshotByContactId(id);
    setContactId(id);
    setClientSnapshot(snap ?? null);
    setDevisId(null);
    if (snap?.phone) setPhone(snap.phone);
    const formatted = formatClientSnapshotAddress(snap);
    if (formatted) setAddress(formatted);
    setClientPickerOpen(false);
  }, []);

  const handleNewClientSave = useCallback((draft: NewClientDraft) => {
    const { id } = appendUserContactFromDraft(draft);
    applyClient(id);
    setNewClientOpen(false);
  }, [applyClient]);

  const handleDevisSelect = useCallback(
    (id: string | null) => {
      setDevisId(id);
      if (id) {
        const item = devisItems.find((d) => d.id === id);
        if (item && !title.trim()) setTitle(item.subject.trim());
      }
      setDevisPickerOpen(false);
    },
    [devisItems, title],
  );

  const handleAddressPick = useCallback((pick: AddressPickResult) => {
    setAddress(pick.address);
    setGeoLat(pick.lat);
    setGeoLng(pick.lng);
  }, []);

  const handleFieldFocus = useCallback<FocusEventHandler<HTMLElement>>((e) => {
    const el = e.currentTarget;
    if (focusScrollTimerRef.current) {
      clearTimeout(focusScrollTimerRef.current);
    }
    focusScrollTimerRef.current = window.setTimeout(() => {
      focusScrollTimerRef.current = null;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 300);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const id = requestAnimationFrame(() => titleRef.current?.focus());
    const vv = window.visualViewport;
    if (vv) {
      viewportBaselineRef.current = vv.height;
      const onViewportResize = () => {
        if (vv.height >= viewportBaselineRef.current * 0.92) {
          viewportBaselineRef.current = Math.max(
            viewportBaselineRef.current,
            vv.height,
          );
        }
        const open = vv.height < viewportBaselineRef.current * 0.85;
        if (keyboardOpenRef.current && !open) {
          window.scrollTo(0, 0);
          window.setTimeout(() => window.scrollTo(0, 0), 150);
        }
        keyboardOpenRef.current = open;
      };
      vv.addEventListener("resize", onViewportResize);
      return () => {
        mountedRef.current = false;
        cancelAnimationFrame(id);
        vv.removeEventListener("resize", onViewportResize);
        if (focusScrollTimerRef.current) {
          clearTimeout(focusScrollTimerRef.current);
        }
      };
    }
    return () => {
      mountedRef.current = false;
      cancelAnimationFrame(id);
      if (focusScrollTimerRef.current) {
        clearTimeout(focusScrollTimerRef.current);
      }
    };
  }, []);

  const growNotes = () => {
    const el = notesRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  };

  const toggleMember = (id: string) =>
    setTeamIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );

  const handleSave = async () => {
    if (!canSave || !contactId) return;
    setSaving(true);
    try {
      const clientName = clientLabel.trim();
      const metaNotes = encodeChantierMeta(notes, {
        clientId: contactId,
        devisId: devisId ?? undefined,
        lat: geoLat,
        lng: geoLng,
      });
      await onSave({
        title: title.trim(),
        client: clientName,
        adresse: address.trim(),
        phone: phone.trim(),
        startDate,
        endDate: endDate < startDate ? startDate : endDate,
        status,
        equipe: teamIds,
        notes: metaNotes,
        clientId: contactId,
        devisId: devisId ?? undefined,
        lat: geoLat,
        lng: geoLng,
      });
      persistChantierDemoLink({
        title: title.trim(),
        client: clientName,
        clientId: contactId,
        devisId: devisId ?? undefined,
        lat: geoLat,
        lng: geoLng,
        createdAt: new Date().toISOString(),
      });
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  return (
    <div className="chantier-form">
      <header className="chantier-form__nav">
        <button
          type="button"
          className="chantier-form__nav-btn chantier-form__nav-btn--cancel"
          onClick={onClose}
        >
          Annuler
        </button>
        <h1 className="chantier-form__nav-title">{heading}</h1>
        <button
          type="button"
          className="chantier-form__nav-btn chantier-form__nav-btn--save"
          disabled={!canSave}
          onClick={() => void handleSave()}
        >
          {saving ? savingLabel : submitLabel}
        </button>
      </header>

      <div className="chantier-form__scroll">
        <section className="chantier-form__group">
          <input
            ref={titleRef}
            type="text"
            className="chantier-form__field chantier-form__field--solo"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Objet du chantier"
            autoComplete="off"
            onFocus={handleFieldFocus}
          />
        </section>

        <section className="chantier-form__group">
          <button
            type="button"
            className="chantier-form__row chantier-form__row--nav"
            onClick={() => setClientPickerOpen(true)}
          >
            <span className="chantier-form__label">Client</span>
            <span className="chantier-form__value">
              {clientLabel ? (
                <span className="chantier-form__value-stack">
                  <span>{clientLabel}</span>
                  {clientCity ? (
                    <span className="chantier-form__value-sub">{clientCity}</span>
                  ) : null}
                </span>
              ) : (
                <span className="chantier-form__value-placeholder">Choisir</span>
              )}
            </span>
            <ChevronRight
              className="chantier-form__chevron"
              size={17}
              strokeWidth={2.2}
              aria-hidden
            />
          </button>
          <button
            type="button"
            className="chantier-form__row chantier-form__row--nav"
            disabled={!contactId}
            onClick={() => setDevisPickerOpen(true)}
          >
            <span className="chantier-form__label">Devis lié</span>
            <span
              className={`chantier-form__value chantier-form__value--truncate${
                !contactId ? " chantier-form__value--faded" : ""
              }`}
            >
              {selectedDevis
                ? `${selectedDevis.number} · ${selectedDevis.subject}`
                : "Facultatif"}
            </span>
            <ChevronRight
              className="chantier-form__chevron"
              size={17}
              strokeWidth={2.2}
              aria-hidden
            />
          </button>
        </section>

        <section className="chantier-form__group">
          <div className="chantier-form__row chantier-form__row--icon">
            <MapPin
              className="chantier-form__row-icon"
              size={17}
              strokeWidth={2}
              aria-hidden
            />
            <div className="chantier-form__row-fill">
              <AddressAutocomplete
                value={address}
                onChange={(v) => {
                  setAddress(v);
                  setGeoLat(undefined);
                  setGeoLng(undefined);
                }}
                onPick={handleAddressPick}
                onFocus={handleFieldFocus}
              />
            </div>
          </div>
          <div className="chantier-form__row chantier-form__row--icon">
            <Phone
              className="chantier-form__row-icon"
              size={17}
              strokeWidth={2}
              aria-hidden
            />
            <input
              type="tel"
              className="chantier-form__field"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Téléphone"
              autoComplete="tel"
              onFocus={handleFieldFocus}
            />
          </div>
        </section>

        <section className="chantier-form__group">
          <label className="chantier-form__row chantier-form__row--pill">
            <span className="chantier-form__label">Début</span>
            <span className="chantier-form__pill">
              <span className="chantier-form__pill-text" aria-hidden>
                {formatFrenchDatePill(startDate)}
              </span>
              <input
                type="date"
                className="chantier-form__pill-input"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                onFocus={handleFieldFocus}
                aria-label="Date de début"
              />
            </span>
          </label>
          <label className="chantier-form__row chantier-form__row--pill">
            <span className="chantier-form__label">Fin</span>
            <span className="chantier-form__pill">
              <span className="chantier-form__pill-text" aria-hidden>
                {formatFrenchDatePill(endDate)}
              </span>
              <input
                type="date"
                className="chantier-form__pill-input"
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
                onFocus={handleFieldFocus}
                aria-label="Date de fin"
              />
            </span>
          </label>
          <label className="chantier-form__row chantier-form__row--pill">
            <span className="chantier-form__label">Statut</span>
            <span className="chantier-form__pill">
              <span className="chantier-form__pill-text" aria-hidden>
                {status}
              </span>
              <select
                className="chantier-form__pill-select"
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as ChantierStatusInput)
                }
                onFocus={handleFieldFocus}
                aria-label="Statut"
              >
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </span>
          </label>
        </section>

        <h2 className="chantier-form__section-heading">ÉQUIPE</h2>
        <section className="chantier-form__group">
          {sortedMembers.length === 0 ? (
            <p className="chantier-form__empty">Aucun salarié</p>
          ) : (
            sortedMembers.map((m) => {
              const on = teamIds.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  className="chantier-form__row chantier-form__row--team"
                  aria-pressed={on}
                  onClick={() => toggleMember(m.id)}
                >
                  <span
                    className="chantier-form__team-avatar"
                    style={{ background: m.color }}
                    aria-hidden
                  >
                    {memberInitials(m)}
                  </span>
                  <span className="chantier-form__team-name">
                    {memberFullName(m)}
                  </span>
                  {on ? (
                    <Check
                      className="chantier-form__team-check"
                      size={20}
                      strokeWidth={2.5}
                      aria-hidden
                    />
                  ) : (
                    <span className="chantier-form__team-check-slot" aria-hidden />
                  )}
                </button>
              );
            })
          )}
        </section>

        <section className="chantier-form__group chantier-form__group--last">
          <textarea
            ref={notesRef}
            className="chantier-form__field chantier-form__field--notes"
            value={notes}
            onChange={(e) => {
              setNotes(e.target.value);
              growNotes();
            }}
            placeholder="Notes"
            rows={3}
            onFocus={handleFieldFocus}
          />
        </section>
      </div>

      <PushPage
        open={clientPickerOpen}
        onClose={() => setClientPickerOpen(false)}
        title="Client"
        transparentHeader
      >
        {clientPickerOpen ? (
          <ClientPickerBody
            selectedId={contactId}
            onSelect={applyClient}
            onNewClient={() => setNewClientOpen(true)}
          />
        ) : null}
      </PushPage>

      <PushPage
        open={devisPickerOpen}
        onClose={() => setDevisPickerOpen(false)}
        title="Devis lié"
        transparentHeader
      >
        {devisPickerOpen ? (
          <DevisPickerBody
            items={devisItems}
            selectedId={devisId}
            onSelect={handleDevisSelect}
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
            onClose={() => setNewClientOpen(false)}
            onSave={handleNewClientSave}
          />
        ) : null}
      </PushPage>
    </div>
  );
}

export default NewChantier;