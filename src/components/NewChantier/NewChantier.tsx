import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEventHandler,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, ChevronRight, MapPin, Phone, Plus } from "lucide-react";
import {
  ClientsPickerPushBody,
  NouveauDocPickerStyles,
} from "../Facturation/NouveauDoc";
import {
  memberFullName,
  memberInitials,
  useTeam,
} from "../../store/team";
import type {
  ChantierStatusInput,
  NewChantierInput,
} from "../../store/chantiers";
import { statutIdForFormStatus } from "../../store/chantiers";
import type { Chantier } from "../../store/chantiers";
import {
  DEVIS_STATUS_COLOR,
  DEVIS_STATUS_LABEL,
  formatClientSnapshotAddress,
  formatDevisAmountTtc,
  getDevisCurrency,
  getClientSnapshotByContactId,
  appendUserContactRow,
  getDevisDetail,
  listAllDevisForArtisan,
  listDevisForClientContact,
  registerUserClientProfile,
  saveClientPro,
  resolveContactIdByName,
  resolveDocumentClientContactId,
  type ClientDevisListItem,
  type DevisClientSnapshot,
} from "../../store/devis";
import { NewClient, type NewClientDraft } from "../NewClient/NewClient";
import ChevronLeftIcon from "../PushPage/chevron.left.svg?react";
import {
  digitsFr,
  formatPhonePairs,
} from "../ClientFiche/phone";
import {
  AddressAutocomplete,
  type AddressFields,
  type AddressPickResult,
} from "./AddressAutocomplete";
import { InlineCalendar } from "./InlineCalendar";
import "../ui/PrimaryButton.css";
import "./AddressAutocomplete.css";
import "./InlineCalendar.css";
import { fmtDate } from "../../lib/intlCache";
import { EnvoiSuccessView } from "../EnvoiSuccessView";

function readPostalFromGeocodeData(data: unknown): string | null {
  const r = (data as { results?: Record<string, unknown>[] })?.results?.[0];
  if (!r) return null;
  const direct = String(r.postalCode ?? "").trim();
  if (/^\d{5}$/.test(direct)) return direct;
  const formatted = String(r.formattedAddress ?? "").trim();
  const m = formatted.match(/\b(\d{5})\b/);
  return m ? m[1] : null;
}

function geocodeAddressForDraft(
  address: string,
  expectedPostal?: string,
): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mk = (window as any).mapkit;
    if (!mk?.Geocoder) {
      resolve(null);
      return;
    }
    const timer = window.setTimeout(() => resolve(null), 6000);
    try {
      new mk.Geocoder({ language: "fr-FR" }).lookup(
        address,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (error: unknown, data: any) => {
          window.clearTimeout(timer);
          const coord = data?.results?.[0]?.coordinate;
          if (error || !coord) {
            resolve(null);
            return;
          }
          const expected = expectedPostal?.trim();
          if (expected && /^\d{5}$/.test(expected)) {
            const found = readPostalFromGeocodeData(data);
            if (!found || found !== expected) {
              resolve(null);
              return;
            }
          }
          resolve({ lat: coord.latitude, lng: coord.longitude });
        },
      );
    } catch {
      window.clearTimeout(timer);
      resolve(null);
    }
  });
}

const STATUS_OPTIONS: ChantierStatusInput[] = [
  "En cours",
  "À venir",
  "Terminé",
  "En retard",
];

const FORM_EXIT_MS = 280;
const SHEET_DISMISS_HIDE_PX = 20;
const MODAL_DISMISS_MS = 400;
const MODAL_DISMISS_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

function dismissChantierModalSheet(
  reduceMotion: boolean,
  onDone: () => void,
) {
  const sheet = document.querySelector<HTMLElement>(
    ".modal-sheet:has(.chantier-form)",
  );
  const overlay = document.querySelector<HTMLElement>(".modal-sheet-overlay");
  const root = document.querySelector<HTMLElement>(".root");
  if (root) {
    root.style.transition = "none";
    root.style.transform = "";
    root.style.borderRadius = "";
    root.style.overflow = "";
  }
  document.documentElement.classList.remove("modal-sheet-open");
  if (!sheet || reduceMotion) {
    onDone();
    return;
  }

  const ms = MODAL_DISMISS_MS;
  sheet.style.transition = `transform ${ms}ms ${MODAL_DISMISS_EASE}`;
  sheet.style.transform = "translate3d(0, 100%, 0)";
  if (overlay) {
    overlay.style.transition = "none";
    overlay.style.opacity = "0";
  }

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    sheet.removeEventListener("transitionend", onEnd);
    onDone();
  };
  const onEnd = (e: TransitionEvent) => {
    if (e.target !== sheet || e.propertyName !== "transform") return;
    finish();
  };
  sheet.addEventListener("transitionend", onEnd);
  window.setTimeout(finish, ms);
}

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

/** État complet du formulaire, pour le rouvrir à l'identique si l'enregistrement échoue. */
export type NewChantierSeed = {
  title: string;
  contactId: string | null;
  devisId: string | null;
  street: string;
  postalCode: string;
  city: string;
  phone: string;
  startDate: string;
  endDate: string;
  status: ChantierStatusInput;
  teamIds: string[];
  notes: string;
  lat?: number;
  lng?: number;
};

export type NewChantierProps = {
  onClose: () => void;
  onSave: (draft: NewChantierDraft, seed?: NewChantierSeed) => Promise<void>;
  initial?: Chantier;
  heading?: string;
  submitLabel?: string;
  savingLabel?: string;
  /**
   * AD-100 · conservé pour compatibilité : la feuille attend désormais la fin de
   * l'enregistrement (bouton avec rotation), affiche la validation verte, puis se ferme.
   */
  optimisticCreate?: boolean;
  /** AD-100 · appelé juste avant la fermeture animée, une fois la validation affichée. */
  onDismissStart?: () => void;
  /** Valeurs de départ (réouverture après échec). */
  seed?: NewChantierSeed | null;
  /** Message affiché sous la barre (ex. échec d'enregistrement). */
  errorMessage?: string | null;
};

function isoToday(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

const COUNTRY_TAIL_RE =
  /,\s*(france|france métropolitaine|belgique|suisse|monaco|italie|espagne)\s*$/i;

function stripCountryTail(full: string): string {
  let t = full.trim();
  while (COUNTRY_TAIL_RE.test(t)) t = t.replace(COUNTRY_TAIL_RE, "").trim();
  return t;
}

function parseFrenchAddress(full: string): {
  address?: string;
  postalCode?: string;
  city?: string;
} {
  const t = stripCountryTail(full);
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

function formatChantierAdresse(
  street: string,
  postal: string,
  city: string,
): string {
  const s = street.trim();
  const p = postal.trim();
  const c = city.trim();
  if (!s) return "";
  if (p && c) return `${s}, ${p} ${c}`;
  if (p) return `${s}, ${p}`;
  if (c) return `${s}, ${c}`;
  return s;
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
    ...(draft.pro ? { pro: true } : {}),
    ...(draft.pro && draft.siren ? { siren: draft.siren } : {}),
  });
  /* Client pro : enregistré aussi dans la fiche client du compte (type_client + siren). */
  if (draft.pro) void saveClientPro(id, { pro: true, siren: draft.siren });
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
  meta: {
    clientId?: string;
    devisId?: string;
    devisIds?: string[];
    factureIds?: string[];
    lat?: number;
    lng?: number;
  },
): string {
  const tag = `<!--akno-chantier-meta:${encodeURIComponent(JSON.stringify(meta))}-->`;
  const trimmed = stripChantierMeta(notes).trim();
  return trimmed ? `${tag}\n${trimmed}` : tag;
}

export function stripChantierMeta(notes: string): string {
  return notes
    .replace(/<!--akno-chantier-meta:[^>]+-->\n?/g, "")
    .trim();
}

function decodeChantierMeta(notes: string): {
  clientId?: string;
  devisId?: string;
  devisIds?: string[];
  factureIds?: string[];
  lat?: number;
  lng?: number;
} {
  const m = notes.match(/<!--akno-chantier-meta:([^>]+)-->/);
  if (!m?.[1]) return {};
  try {
    return JSON.parse(decodeURIComponent(m[1])) as {
      clientId?: string;
      devisId?: string;
      devisIds?: string[];
      factureIds?: string[];
      lat?: number;
      lng?: number;
    };
  } catch {
    return {};
  }
}

type OpenCalendarTarget = "start" | "end" | null;

/** Durée d'affichage de la validation avant la fermeture animée (comme « RDV pris »). */
const CHANTIER_SAVED_VISIBLE_MS = 1200;

function blurActiveField() {
  const active = document.activeElement as HTMLElement | null;
  if (active && active !== document.body) active.blur();
}

/** « 13 déc. → 12 janv. » pour la validation (sans l'année). */
function chantierDatesLabel(startIso: string, endIso: string): string {
  const short = (iso: string) => {
    const d = new Date(`${iso}T12:00:00`);
    return Number.isNaN(d.getTime())
      ? iso
      : fmtDate(d, "fr-FR", { day: "numeric", month: "short" });
  };
  return `${short(startIso)} → ${short(endIso)}`;
}

function formatChantierDateValue(iso: string): string {
  try {
    const d = new Date(`${iso}T12:00:00`);
    return fmtDate(d, "fr-FR", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return iso;
  }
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
  if (items.length === 0) {
    return (
      <div className="chantier-form-picker">
        <p className="nouveau-doc__clients-empty">Aucun devis</p>
      </div>
    );
  }

  return (
    <div className="chantier-form-picker">
      <ul className="chantier-form-picker__list">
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
                  {formatDevisAmountTtc(d.amountTtc, getDevisCurrency(d.id))}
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

/**
 * Fait défiler uniquement la zone de formulaire (jamais la feuille elle-même :
 * scrollIntoView remontait aussi .modal-sheet, ce qui coupait la barre du haut
 * dans les coins arrondis).
 */
function scrollFieldIntoForm(el: HTMLElement) {
  const scroller = el.closest(".chantier-form__scroll") as HTMLElement | null;
  if (!scroller) return;
  const vv = window.visualViewport;
  const scRect = scroller.getBoundingClientRect();
  const visibleBottom = Math.min(
    scRect.bottom,
    vv ? vv.offsetTop + vv.height : window.innerHeight,
  );
  const visibleHeight = Math.max(0, visibleBottom - scRect.top);
  const elRect = el.getBoundingClientRect();
  const elCenter = elRect.top + elRect.height / 2 - scRect.top;
  const target = scroller.scrollTop + elCenter - visibleHeight / 2;
  scroller.scrollTo({ top: Math.max(0, target), behavior: "smooth" });
}

export function NewChantier({
  onClose,
  onSave,
  initial,
  heading = "Nouveau chantier",
  submitLabel = "Ajouter",
  savingLabel = "Ajout…",
  onDismissStart,
  seed = null,
  errorMessage = null,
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

  const [title, setTitle] = useState(seed?.title ?? initial?.title ?? "");
  const [contactId, setContactId] = useState<string | null>(
    seed?.contactId ?? null,
  );
  const [clientSnapshot, setClientSnapshot] =
    useState<DevisClientSnapshot | null>(() =>
      seed?.contactId
        ? (getClientSnapshotByContactId(seed.contactId) ?? null)
        : null,
    );
  const [devisId, setDevisId] = useState<string | null>(seed?.devisId ?? null);
  const initialAddress = parseFrenchAddress(initial?.adresse ?? "");
  const [streetAddress, setStreetAddress] = useState(
    seed?.street ?? initialAddress.address ?? "",
  );
  const [postalCode, setPostalCode] = useState(
    seed?.postalCode ?? initialAddress.postalCode ?? "",
  );
  const [city, setCity] = useState(seed?.city ?? initialAddress.city ?? "");
  const [geoLat, setGeoLat] = useState<number | undefined>(seed?.lat);
  const [geoLng, setGeoLng] = useState<number | undefined>(seed?.lng);
  const [phone, setPhone] = useState(() =>
    seed?.phone ??
    (formatPhonePairs(initial?.phone ?? "") || initial?.phone?.trim() || ""),
  );
  const postalCodeRef = useRef<HTMLInputElement>(null);
  const cityRef = useRef<HTMLInputElement>(null);
  /** CP tapé à la main (et non rempli par une suggestion) : sert à filtrer les suggestions. */
  const [postalTyped, setPostalTyped] = useState(false);
  const [startDate, setStartDate] = useState(
    () => seed?.startDate ?? initial?.startDate ?? isoToday(),
  );
  const [endDate, setEndDate] = useState(
    () => seed?.endDate ?? initial?.endDate ?? isoToday(30),
  );
  const [status, setStatus] = useState<ChantierStatusInput>(
    seed?.status ?? initial?.status ?? "À venir",
  );
  const [teamIds, setTeamIds] = useState<string[]>(
    seed?.teamIds ?? initial?.equipe ?? [],
  );
  const [notes, setNotes] = useState(seed?.notes ?? initial?.notes ?? "");
  const [saving, setSaving] = useState(false);
  /** AD-100 · validation « Chantier créé / modifié » affichée à la place du formulaire (~1,2 s). */
  const [savedHud, setSavedHud] = useState<{
    title: string;
    subtitle: ReactNode;
  } | null>(null);
  const [localSaveError, setLocalSaveError] = useState<string | null>(null);
  const saveLockRef = useRef(false);
  const saveBtnRef = useRef<HTMLButtonElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const [saveBtnMinWidth, setSaveBtnMinWidth] = useState<number | undefined>();

  const [clientPickerOpen, setClientPickerOpen] = useState(false);
  const [devisPickerOpen, setDevisPickerOpen] = useState(false);
  const [newClientOpen, setNewClientOpen] = useState(false);
  const [newClientCanSave, setNewClientCanSave] = useState(false);
  const newClientSubmitRef = useRef<(() => void) | null>(null);
  const [openCalendar, setOpenCalendar] = useState<OpenCalendarTarget>(null);
  const [statusOpen, setStatusOpen] = useState(false);
  const [present, setPresent] = useState(true);

  const closeIntentRef = useRef<"user" | null>(null);
  const formShellRef = useRef<HTMLDivElement>(null);
  const formScrollRef = useRef<HTMLDivElement>(null);
  /** Séparateur de la barre de navigation : seulement quand du contenu passe dessous (iOS). */
  const [navScrolled, setNavScrolled] = useState(false);
  const lastSheetYRef = useRef<number | null>(null);
  const sheetSettledOpenRef = useRef(false);
  const reduceMotion = useReducedMotion();

  const clientLabel = clientSnapshot?.name ?? "";

  const devisItems = useMemo(
    () =>
      contactId
        ? listDevisForClientContact(contactId)
        : listAllDevisForArtisan(),
    [contactId, devisPickerOpen, clientPickerOpen],
  );

  const selectedDevis = useMemo(
    () => devisItems.find((d) => d.id === devisId) ?? null,
    [devisItems, devisId],
  );

  const resolvedContactId =
    contactId ??
    (initial ? resolveContactIdByName(initial.client) : undefined) ??
    null;

  const fullAdresse = useMemo(
    () => formatChantierAdresse(streetAddress, postalCode, city),
    [city, postalCode, streetAddress],
  );

  const canSaveFields =
    title.trim().length > 0 &&
    streetAddress.trim().length > 0 &&
    postalCode.trim().length === 5 &&
    city.trim().length > 0;
  const canSave = canSaveFields && !saving && !savedHud;

  const sortedMembers = useMemo(
    () =>
      [...members].sort((a, b) =>
        memberFullName(a).localeCompare(memberFullName(b), "fr", {
          sensitivity: "base",
        }),
      ),
    [members],
  );

  const applyAddressFromFormatted = useCallback((formatted: string) => {
    const parsed = parseFrenchAddress(formatted);
    setPostalTyped(false);
    if (parsed.address) setStreetAddress(parsed.address);
    if (parsed.postalCode) setPostalCode(parsed.postalCode);
    if (parsed.city) setCity(parsed.city);
    setGeoLat(undefined);
    setGeoLng(undefined);
    const query = formatChantierAdresse(
      parsed.address ?? "",
      parsed.postalCode ?? "",
      parsed.city ?? "",
    );
    if (!query) return;
    void geocodeAddressForDraft(query, parsed.postalCode).then((found) => {
      if (found) {
        setGeoLat(found.lat);
        setGeoLng(found.lng);
      }
    });
  }, []);

  const applyClient = useCallback((id: string) => {
    const snap = getClientSnapshotByContactId(id);
    setContactId(id);
    setClientSnapshot(snap ?? null);
    setDevisId(null);
    if (snap?.phone) {
      setPhone(formatPhonePairs(snap.phone) || snap.phone);
    }
    const formatted = formatClientSnapshotAddress(snap);
    if (formatted) applyAddressFromFormatted(formatted);
    setClientPickerOpen(false);
  }, [applyAddressFromFormatted]);

  const toggleCalendar = useCallback((target: "start" | "end") => {
    setStatusOpen(false);
    setOpenCalendar((cur) => (cur === target ? null : target));
  }, []);

  const pickStartDate = useCallback((iso: string) => {
    setStartDate(iso);
    setEndDate((prev) => (prev < iso ? iso : prev));
    setOpenCalendar(null);
  }, []);

  const pickEndDate = useCallback((iso: string) => {
    setEndDate(iso < startDate ? startDate : iso);
    setOpenCalendar(null);
  }, [startDate]);

  const toggleStatusMenu = useCallback(() => {
    setOpenCalendar(null);
    setStatusOpen((open) => !open);
  }, []);

  const handleNewClientSave = useCallback((draft: NewClientDraft) => {
    const { id } = appendUserContactFromDraft(draft);
    setNewClientOpen(false);
    applyClient(id);
  }, [applyClient]);

  const closeClientFlow = useCallback(() => {
    setClientPickerOpen(false);
    setNewClientOpen(false);
  }, []);

  /**
   * Fermeture de la feuille avec l'animation native de ModalSheet (feuille,
   * fond et voile ensemble, même courbe que le glisser vers le bas).
   */
  const finishDismiss = useCallback(() => {
    const sheet = formShellRef.current?.closest(
      ".modal-sheet",
    ) as HTMLElement | null;
    if (sheet) {
      // Le clavier qui se ferme fait recalculer la zone sûre / le viewport sur iOS :
      // on fige le haut de la feuille (et on annule tout défilement parasite)
      // pour qu'elle ne remonte jamais avant de descendre.
      sheet.scrollTop = 0;
      const top = sheet.getBoundingClientRect().top;
      const translate = sheet.style.transform.match(
        /translate3d\(\s*[^,]+,\s*([-\d.]+)px/,
      );
      const offset = translate ? parseFloat(translate[1]) || 0 : 0;
      sheet.style.top = `${Math.max(0, top - offset)}px`;
    }
    const active = document.activeElement as HTMLElement | null;
    if (active && formShellRef.current?.contains(active)) active.blur();
    const closeBtn = sheet?.querySelector<HTMLButtonElement>(
      ".modal-sheet-close",
    );
    if (!sheet || !closeBtn || reduceMotion) {
      dismissChantierModalSheet(Boolean(reduceMotion), onClose);
      return;
    }
    closeBtn.click();
    // Filet de sécurité si transitionend n'arrive jamais.
    window.setTimeout(() => {
      if (mountedRef.current) onClose();
    }, 900);
  }, [onClose, reduceMotion]);

  const requestClose = useCallback(() => {
    closeIntentRef.current = "user";
    finishDismiss();
  }, [finishDismiss]);

  const handleExitComplete = useCallback(() => {
    if (closeIntentRef.current === "user") {
      closeIntentRef.current = null;
    }
  }, []);

  const handleDevisSelect = useCallback((id: string | null) => {
    setDevisPickerOpen(false);
    if (!id) {
      setDevisId(null);
      return;
    }
    const detail = getDevisDetail(id);
    if (!detail) {
      setDevisId(null);
      return;
    }

    let cid =
      resolveDocumentClientContactId(detail.client, detail.clientName) ??
      resolveContactIdByName(detail.clientName);
    const devisClientName = detail.clientName?.trim() ?? "";
    if (!cid && devisClientName) {
      cid = `contact-${Date.now()}`;
      appendUserContactRow({ id: cid, name: devisClientName });
      const created: DevisClientSnapshot = {
        contactId: cid,
        name: devisClientName,
        phone: detail.client?.phone,
        email: detail.client?.email,
        address: detail.client?.address,
        postalCode: detail.client?.postalCode,
        city: detail.client?.city,
      };
      registerUserClientProfile(created);
      setContactId(cid);
      setClientSnapshot(created);
    } else if (cid) {
      const snap =
        getClientSnapshotByContactId(cid) ??
        (detail.client ? { ...detail.client, contactId: cid } : null);
      if (snap) registerUserClientProfile(snap);
      setContactId(cid);
      setClientSnapshot(snap);
    }

    const chantierTitle =
      detail.chantierName?.trim() || detail.subject.trim();
    if (chantierTitle) setTitle(chantierTitle);

    const phoneValue = detail.client?.phone?.trim();
    if (phoneValue) {
      setPhone(formatPhonePairs(phoneValue) || phoneValue);
    }

    const formatted = formatClientSnapshotAddress(detail.client);
    if (formatted) applyAddressFromFormatted(formatted);

    setDevisId(id);
  }, [applyAddressFromFormatted]);

  const handleSuggestionPick = useCallback((fields: AddressFields) => {
    setStreetAddress(fields.street);
    setPostalTyped(false);
    setPostalCode(fields.postalCode);
    setCity(fields.city);
    setGeoLat(undefined);
    setGeoLng(undefined);
  }, []);

  const handleAddressPick = useCallback((pick: AddressPickResult) => {
    if (pick.street) setStreetAddress(pick.street);
    if (pick.postalCode) setPostalCode(pick.postalCode);
    if (pick.city) setCity(pick.city);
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
      scrollFieldIntoForm(el);
    }, 300);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    if (initial) return;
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
  }, [initial]);

  // Barre de navigation : séparateur visible seulement quand le contenu défile
  // dessous ; la feuille et son contenu ne doivent jamais défiler eux-mêmes.
  useEffect(() => {
    const scroller = formScrollRef.current;
    const shell = formShellRef.current;
    const sheet = shell?.closest(".modal-sheet") as HTMLElement | null;
    const content = shell?.closest(".modal-sheet-content") as HTMLElement | null;
    const pinned = [sheet, content, shell].filter(
      (el): el is HTMLElement => el != null,
    );
    const onScroll = () => setNavScrolled((scroller?.scrollTop ?? 0) > 0.5);
    const unscroll = (event: Event) => {
      const el = event.currentTarget as HTMLElement;
      if (el.scrollTop !== 0) el.scrollTop = 0;
    };
    scroller?.addEventListener("scroll", onScroll, { passive: true });
    for (const el of pinned) {
      el.addEventListener("scroll", unscroll, { passive: true });
    }
    onScroll();
    return () => {
      scroller?.removeEventListener("scroll", onScroll);
      for (const el of pinned) el.removeEventListener("scroll", unscroll);
    };
  }, [clientPickerOpen, devisPickerOpen]);

  useEffect(() => {
    setPresent(true);
    closeIntentRef.current = null;
    sheetSettledOpenRef.current = false;
    lastSheetYRef.current = null;
    formShellRef.current?.classList.remove("chantier-form--gone");
  }, []);

  useEffect(() => {
    if (!present) return undefined;
    const shell = formShellRef.current;
    const sheet = shell?.closest(".modal-sheet") as HTMLElement | null;
    if (!sheet) return undefined;

    let raf = 0;
    const readDismissY = () => {
      const m = sheet.style.transform.match(
        /translate3d\(\s*[^,]+,\s*([^,)]+)/,
      );
      return m ? parseFloat(m[1]) || 0 : 0;
    };

    const maybeHideForSheetDismiss = () => {
      if (closeIntentRef.current === "user") return;
      const y = readDismissY();
      const prev = lastSheetYRef.current;
      lastSheetYRef.current = y;

      if (!sheetSettledOpenRef.current) {
        if (y <= 12) sheetSettledOpenRef.current = true;
        return;
      }

      if (
        prev !== null &&
        prev <= 12 &&
        y >= SHEET_DISMISS_HIDE_PX &&
        y > prev
      ) {
        setPresent(false);
      }
    };

    const obs = new MutationObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(maybeHideForSheetDismiss);
    });
    obs.observe(sheet, { attributes: true, attributeFilter: ["style"] });

    return () => {
      cancelAnimationFrame(raf);
      obs.disconnect();
    };
  }, [present]);

  const growNotes = () => {
    const el = notesRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  };

  useEffect(() => {
    if (seed) requestAnimationFrame(() => growNotes());
  }, [seed]);

  useEffect(() => {
    if (!initial) return;
    const meta = decodeChantierMeta(initial.notes);
    setNotes(stripChantierMeta(initial.notes));
    setGeoLat(meta.lat ?? initial.lat);
    setGeoLng(meta.lng ?? initial.lng);
    const cid =
      meta.clientId ?? resolveContactIdByName(initial.client) ?? null;
    if (cid) {
      setContactId(cid);
      setClientSnapshot(getClientSnapshotByContactId(cid) ?? null);
    }
    if (meta.devisId) setDevisId(meta.devisId);
    const parsed = parseFrenchAddress(initial.adresse ?? "");
    setStreetAddress(parsed.address ?? "");
    setPostalCode(parsed.postalCode ?? "");
    setCity(parsed.city ?? "");
    if (initial.phone) {
      setPhone(formatPhonePairs(initial.phone) || initial.phone);
    }
    requestAnimationFrame(() => growNotes());
  }, [initial]);

  const toggleMember = (id: string) =>
    setTeamIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );

  /* AD-100 · la validation reste ~1,2 s, puis la feuille se ferme avec son animation normale. */
  const finishDismissRef = useRef(finishDismiss);
  finishDismissRef.current = finishDismiss;
  const onDismissStartRef = useRef(onDismissStart);
  onDismissStartRef.current = onDismissStart;
  useEffect(() => {
    if (!savedHud) return undefined;
    const t = window.setTimeout(() => {
      onDismissStartRef.current?.();
      closeIntentRef.current = "user";
      finishDismissRef.current();
    }, CHANTIER_SAVED_VISIBLE_MS);
    return () => window.clearTimeout(t);
  }, [savedHud]);

  const handleSave = async () => {
    if (saveLockRef.current) return;
    const saveContactId = resolvedContactId;
    if (!canSaveFields) {
      return;
    }
    const phoneSaved = digitsFr(phone);
    const measuredWidth = saveBtnRef.current?.offsetWidth;
    if (measuredWidth && measuredWidth > 0) {
      setSaveBtnMinWidth(measuredWidth);
    }
    saveLockRef.current = true;
    const clientName = saveContactId
      ? clientLabel.trim() ||
        getClientSnapshotByContactId(saveContactId)?.name ||
        initial?.client ||
        "Aucun client"
      : "Aucun client";
    // Garde les documents liés depuis la fiche (devis et factures en plus).
    const linkedMeta = decodeChantierMeta(initial?.notes ?? "");
    const metaNotes = encodeChantierMeta(notes, {
      ...(linkedMeta.devisIds?.length ? { devisIds: linkedMeta.devisIds } : {}),
      ...(linkedMeta.factureIds?.length
        ? { factureIds: linkedMeta.factureIds }
        : {}),
      ...(saveContactId ? { clientId: saveContactId } : {}),
      devisId: devisId ?? undefined,
      lat: geoLat,
      lng: geoLng,
    });
    const draft: NewChantierDraft = {
      title: title.trim(),
      client: clientName,
      adresse: fullAdresse.trim(),
      phone: phoneSaved,
      startDate,
      endDate: endDate < startDate ? startDate : endDate,
      status,
      statutId: statutIdForFormStatus(status),
      equipe: teamIds,
      notes: metaNotes,
      ...(saveContactId ? { clientId: saveContactId } : {}),
      devisId: devisId ?? undefined,
      lat: geoLat,
      lng: geoLng,
    };
    const formSeed: NewChantierSeed = {
      title,
      contactId: saveContactId,
      devisId,
      street: streetAddress,
      postalCode,
      city,
      phone,
      startDate,
      endDate,
      status,
      teamIds,
      notes: stripChantierMeta(notes),
      lat: geoLat,
      lng: geoLng,
    };
    const rememberDemoLink = () => {
      if (initial?.id) return;
      window.setTimeout(() => {
        persistChantierDemoLink({
          title: draft.title,
          client: clientName,
          clientId: saveContactId ?? "",
          devisId: devisId ?? undefined,
          lat: geoLat,
          lng: geoLng,
          createdAt: new Date().toISOString(),
        });
      }, 0);
    };

    // AD-100 · bouton désactivé avec rotation pendant l'enregistrement, puis validation verte
    // (comme « RDV pris »), puis fermeture animée de la feuille.
    setSaving(true);
    setLocalSaveError(null);
    try {
      await onSave(draft, formSeed);
    } catch (error) {
      saveLockRef.current = false;
      if (!mountedRef.current) return;
      setSaving(false);
      if (error instanceof Error && error.message === "limite_chantiers") {
        // Le parent affiche l'offre Standard à la fermeture de la feuille.
        closeIntentRef.current = "user";
        finishDismiss();
        return;
      }
      setLocalSaveError(
        initial
          ? "Les modifications n'ont pas pu être enregistrées. Vérifie ta connexion et réessaie."
          : "Le chantier n'a pas pu être enregistré. Vérifie ta connexion et réessaie.",
      );
      return;
    }
    rememberDemoLink();
    if (!mountedRef.current) return;
    setSaving(false);
    blurActiveField();
    setSavedHud({
      title: initial ? "Chantier modifié" : "Chantier créé",
      subtitle: (
        <>
          {draft.title}
          <br />
          {chantierDatesLabel(draft.startDate, draft.endDate)}
        </>
      ),
    });
  };

  const cancelLockRef = useRef(false);
  const navPressRef = useRef<{ id: number; x: number; y: number } | null>(
    null,
  );
  const suppressNavClickRef = useRef(false);

  useEffect(() => {
    const stop = (event: Event) => {
      const pointer = event as PointerEvent;
      navPressRef.current = {
        id: pointer.pointerId,
        x: pointer.clientX,
        y: pointer.clientY,
      };
      event.stopPropagation();
    };
    const cancelBtn = cancelBtnRef.current;
    const saveBtn = saveBtnRef.current;
    cancelBtn?.addEventListener("pointerdown", stop);
    saveBtn?.addEventListener("pointerdown", stop);
    return () => {
      cancelBtn?.removeEventListener("pointerdown", stop);
      saveBtn?.removeEventListener("pointerdown", stop);
    };
  }, [clientPickerOpen, devisPickerOpen, present]);

  const navPressRejected = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const start = navPressRef.current;
    navPressRef.current = null;
    if (!start || start.id !== e.pointerId) return true;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (dx * dx + dy * dy > 100) return true;
    const rect = e.currentTarget.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  };

  const onCancelPointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (navPressRejected(e)) {
      suppressNavClickRef.current = true;
      return;
    }
    if (cancelLockRef.current) return;
    cancelLockRef.current = true;
    requestClose();
  };

  const onSavePointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (navPressRejected(e)) {
      suppressNavClickRef.current = true;
      return;
    }
    if (saveLockRef.current || saving || !canSave) return;
    suppressNavClickRef.current = true;
    void handleSave();
  };

  const popClientsPush = useCallback(() => {
    if (newClientOpen) {
      setNewClientOpen(false);
      return;
    }
    closeClientFlow();
  }, [closeClientFlow, newClientOpen]);

  const formExit = {
    visibility: "hidden" as const,
    opacity: 0,
    pointerEvents: "none" as const,
  };

  return (
    <AnimatePresence mode="wait" onExitComplete={handleExitComplete}>
      {present ? (
        <motion.div
          ref={formShellRef}
          key="chantier-form-shell"
          className="chantier-form"
          initial={{ opacity: 1, visibility: "visible" }}
          animate={{ opacity: 1, visibility: "visible" }}
          exit={formExit}
          transition={{
            duration: reduceMotion ? 0 : FORM_EXIT_MS / 1000,
            ease: [0.32, 0.72, 0, 1],
          }}
        >
      <NouveauDocPickerStyles />
      {savedHud ? (
        <div className="chantier-form__hud" role="status" aria-live="polite">
          <EnvoiSuccessView
            key="chantier-saved"
            kind="devis"
            title={savedHud.title}
            subtitle={savedHud.subtitle}
          />
        </div>
      ) : null}
      {devisPickerOpen ? (
        <header
          className="nouveau-doc__nav nouveau-doc__nav--push nouveau-doc__nav--push-clients"
          aria-label="Devis lié"
        >
          <div className="nouveau-doc__nav-slot--leading">
            <button
              type="button"
              className="nouveau-doc__nav-back"
              aria-label="Retour"
              onClick={() => setDevisPickerOpen(false)}
            >
              <ChevronLeftIcon
                className="nouveau-doc__nav-back__icon"
                aria-hidden
              />
            </button>
          </div>
          <h1 className="nouveau-doc__nav-title">Devis lié</h1>
          <div style={{ flex: "none", minWidth: 52 }} aria-hidden />
        </header>
      ) : clientPickerOpen ? (
        <header
          className={`nouveau-doc__nav nouveau-doc__nav--push${
            !newClientOpen ? " nouveau-doc__nav--push-clients" : ""
          }`}
          aria-label={newClientOpen ? "" : "Clients"}
        >
          <div className="nouveau-doc__nav-slot--leading">
            <button
              type="button"
              className="nouveau-doc__nav-back"
              aria-label="Retour"
              onClick={popClientsPush}
            >
              <ChevronLeftIcon
                className="nouveau-doc__nav-back__icon"
                aria-hidden
              />
            </button>
          </div>
          <h1 className="nouveau-doc__nav-title">
            {newClientOpen ? "Nouveau client" : "Clients"}
          </h1>
          {newClientOpen ? (
            <div
              style={{
                flex: "none",
                display: "flex",
                justifyContent: "flex-end",
                minWidth: 76,
                pointerEvents: "auto",
              }}
            >
              <button
                type="button"
                className="chantier-form__nav-btn chantier-form__nav-btn--save chantier-form__nav-btn--push"
                disabled={!newClientCanSave}
                onClick={() => newClientSubmitRef.current?.()}
              >
                Ajouter
              </button>
            </div>
          ) : (
            <div
              style={{
                flex: "none",
                display: "flex",
                justifyContent: "flex-end",
                minWidth: 76,
                pointerEvents: "auto",
              }}
            >
              <button
                type="button"
                className="nouveau-doc__clients-add"
                aria-label="Nouveau client"
                onClick={() => setNewClientOpen(true)}
              >
                <Plus size={22} strokeWidth={2.4} aria-hidden />
              </button>
            </div>
          )}
        </header>
      ) : (
        <header
          className={`chantier-form__nav${
            navScrolled ? " chantier-form__nav--scrolled" : ""
          }`}
        >
          <button
            ref={cancelBtnRef}
            type="button"
            className="chantier-form__nav-btn chantier-form__nav-btn--cancel"
            onPointerUp={onCancelPointerUp}
            onClick={() => {
              if (suppressNavClickRef.current) {
                suppressNavClickRef.current = false;
                return;
              }
              if (cancelLockRef.current) return;
              cancelLockRef.current = true;
              requestClose();
            }}
          >
            Annuler
          </button>
          <h1 className="chantier-form__nav-title">{heading}</h1>
          <button
            ref={saveBtnRef}
            type="button"
            className="chantier-form__nav-btn chantier-form__nav-btn--save ui-primary-button--plain"
            data-tour="mission-chantier-save"
            disabled={!canSave || saving}
            style={
              saveBtnMinWidth ? { minWidth: saveBtnMinWidth } : undefined
            }
            onPointerUp={onSavePointerUp}
            onClick={() => {
              if (suppressNavClickRef.current) {
                suppressNavClickRef.current = false;
                return;
              }
              void handleSave();
            }}
          >
            {saving ? (
              <span
                className="ui-primary-button__spinner"
                role="status"
                aria-label={savingLabel}
                style={{
                  borderColor: "rgba(142, 142, 147, 0.35)",
                  borderTopColor: "#8E8E93",
                }}
              />
            ) : (
              submitLabel
            )}
          </button>
        </header>
      )}

      {(localSaveError ?? errorMessage) && !clientPickerOpen && !devisPickerOpen ? (
        <p className="chantier-form__error" role="alert">
          {localSaveError ?? errorMessage}
        </p>
      ) : null}
      <div className="nouveau-doc__stack">
        <div
          className={`nouveau-doc__stack-root${
            clientPickerOpen || devisPickerOpen
              ? " nouveau-doc__stack-root--under"
              : ""
          }`}
        >
          <div className="chantier-form__scroll" ref={formScrollRef}>
        <section className="chantier-form__group">
          <input
            ref={titleRef}
            type="text"
            id="akno-search-chantier-objet"
            name="akno-search-chantier-objet"
            className="chantier-form__field chantier-form__field--solo"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Objet du chantier"
            autoComplete="off"
            autoCorrect="on"
            autoCapitalize="sentences"
            enterKeyHint="next"
            data-form-type="other"
            data-lpignore="true"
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
                clientLabel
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
            onClick={() => setDevisPickerOpen(true)}
          >
            <span className="chantier-form__label">Devis lié</span>
            <span className="chantier-form__value chantier-form__value--truncate">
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
          <div className="chantier-form__row chantier-form__row--icon chantier-form__row--address">
            <MapPin
              className="chantier-form__row-icon"
              size={17}
              strokeWidth={2}
              aria-hidden
            />
            <div className="chantier-form__row-fill">
              <AddressAutocomplete
                value={streetAddress}
                deferSuggestionsUntilEdit={Boolean(initial)}
                placeholder="Adresse"
                ariaLabel="Adresse du chantier"
                fieldName="akno-search-chantier-rue"
                postalCodeHint={postalTyped ? postalCode : undefined}
                onChange={(v) => {
                  setStreetAddress(v);
                  setGeoLat(undefined);
                  setGeoLng(undefined);
                }}
                onSuggestionPick={handleSuggestionPick}
                onPick={handleAddressPick}
                onFocus={handleFieldFocus}
              />
            </div>
          </div>
          <div className="chantier-form__row chantier-form__row--indent">
            <input
              ref={postalCodeRef}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              name="akno-search-chantier-cp"
              className="chantier-form__field chantier-form__field--postal"
              value={postalCode}
              onChange={(e) => {
                const next = e.target.value.replace(/\D/g, "").slice(0, 5);
                setPostalTyped(true);
                setPostalCode(next);
                setGeoLat(undefined);
                setGeoLng(undefined);
              }}
              placeholder="Code postal"
              aria-label="Code postal"
              autoComplete="off"
              maxLength={5}
              enterKeyHint="next"
              onFocus={handleFieldFocus}
            />
            <input
              ref={cityRef}
              type="text"
              name="akno-search-chantier-ville"
              className="chantier-form__field"
              value={city}
              onChange={(e) => {
                setCity(e.target.value);
                setGeoLat(undefined);
                setGeoLng(undefined);
              }}
              placeholder="Ville"
              aria-label="Ville"
              autoComplete="off"
              autoCapitalize="words"
              enterKeyHint="next"
              onFocus={handleFieldFocus}
            />
          </div>
          <div className="chantier-form__row chantier-form__row--icon">
            <Phone
              className="chantier-form__row-icon"
              size={17}
              strokeWidth={2}
              aria-hidden
            />
            <input
              type="text"
              inputMode="tel"
              name="akno-search-chantier-tel"
              className="chantier-form__field"
              value={phone}
              onChange={(e) =>
                setPhone(
                  formatPhonePairs(e.target.value.replace(/\s/g, "")) ||
                    e.target.value,
                )
              }
              placeholder="Téléphone"
              aria-label="Téléphone"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              enterKeyHint="done"
              onFocus={handleFieldFocus}
            />
          </div>
        </section>

        <section className="chantier-form__group">
          <button
            type="button"
            className="chantier-form__row chantier-form__row--pill"
            onClick={() => toggleCalendar("start")}
            aria-expanded={openCalendar === "start"}
          >
            <span className="chantier-form__label">Début</span>
            <span
              className={`chantier-form__value-ios${
                openCalendar === "start" ? " chantier-form__value-ios--active" : ""
              }`}
            >
              {formatChantierDateValue(startDate)}
            </span>
          </button>
          <div
            className={`chantier-form__calendar-slot${
              openCalendar === "start" ? " chantier-form__calendar-slot--open" : ""
            }`}
          >
            <div className="chantier-form__calendar-slot-inner">
              {openCalendar === "start" ? (
                <InlineCalendar value={startDate} onSelect={pickStartDate} />
              ) : null}
            </div>
          </div>
          <button
            type="button"
            className="chantier-form__row chantier-form__row--pill"
            onClick={() => toggleCalendar("end")}
            aria-expanded={openCalendar === "end"}
          >
            <span className="chantier-form__label">Fin prévue</span>
            <span
              className={`chantier-form__value-ios${
                openCalendar === "end" ? " chantier-form__value-ios--active" : ""
              }`}
            >
              {formatChantierDateValue(endDate)}
            </span>
          </button>
          <div
            className={`chantier-form__calendar-slot${
              openCalendar === "end" ? " chantier-form__calendar-slot--open" : ""
            }`}
          >
            <div className="chantier-form__calendar-slot-inner">
              {openCalendar === "end" ? (
                <InlineCalendar
                  value={endDate}
                  min={startDate}
                  onSelect={pickEndDate}
                />
              ) : null}
            </div>
          </div>
          <button
            type="button"
            className="chantier-form__row chantier-form__row--pill"
            onClick={toggleStatusMenu}
            aria-expanded={statusOpen}
          >
            <span className="chantier-form__label">Statut</span>
            <span className="chantier-form__value-ios">{status}</span>
          </button>
          <ul
            className={`chantier-form__status-menu${
              statusOpen ? " chantier-form__status-menu--open" : ""
            }`}
            role="listbox"
            aria-label="Statut"
          >
            {STATUS_OPTIONS.map((option) => (
              <li key={option}>
                <button
                  type="button"
                  className="chantier-form__status-option"
                  role="option"
                  aria-selected={status === option}
                  onClick={() => {
                    setStatus(option);
                    setStatusOpen(false);
                  }}
                >
                  {option}
                  {status === option ? (
                    <Check
                      className="chantier-form__status-check"
                      size={20}
                      strokeWidth={2.5}
                      aria-hidden
                    />
                  ) : (
                    <span style={{ width: 20 }} aria-hidden />
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>

        <h2 className="chantier-form__section-heading">ÉQUIPE</h2>
        <section className="chantier-form__group">
          {sortedMembers.length === 0 ? (
            <p className="chantier-form__empty">Aucun membre</p>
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
                    <span className="chantier-form__team-check-slot chantier-form__team-check-slot--off" aria-hidden />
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
        </div>

        {clientPickerOpen && !newClientOpen ? (
          <div className="nouveau-doc__push-panel nouveau-doc__push-panel--clients">
            <ClientsPickerPushBody
              selectedContactId={contactId}
              onSelect={applyClient}
              onCreate={() => setNewClientOpen(true)}
            />
          </div>
        ) : null}
        {clientPickerOpen && newClientOpen ? (
          <div className="nouveau-doc__push-panel nouveau-doc__push-panel--new-client">
            <NewClient
              onClose={() => setNewClientOpen(false)}
              onSave={handleNewClientSave}
              embedded
              submitRef={newClientSubmitRef}
              onCanSaveChange={setNewClientCanSave}
            />
          </div>
        ) : null}
        {devisPickerOpen ? (
          <div className="nouveau-doc__push-panel nouveau-doc__push-panel--clients">
            <DevisPickerBody
              items={devisItems}
              selectedId={devisId}
              onSelect={handleDevisSelect}
            />
          </div>
        ) : null}
      </div>

        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export default NewChantier;