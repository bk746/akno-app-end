import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type FocusEventHandler,
  type PointerEvent as ReactPointerEvent,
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
  getClientSnapshotByContactId,
  appendUserContactRow,
  getDevisDetail,
  listAllDevisForArtisan,
  listDevisForClientContact,
  registerUserClientProfile,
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
import { AddressAutocomplete, type AddressPickResult } from "./AddressAutocomplete";
import { InlineCalendar } from "./InlineCalendar";
import "../ui/PrimaryButton.css";
import "./AddressAutocomplete.css";
import "./InlineCalendar.css";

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
  lat?: number;
  lng?: number;
} {
  const m = notes.match(/<!--akno-chantier-meta:([^>]+)-->/);
  if (!m?.[1]) return {};
  try {
    return JSON.parse(decodeURIComponent(m[1])) as {
      clientId?: string;
      devisId?: string;
      lat?: number;
      lng?: number;
    };
  } catch {
    return {};
  }
}

type OpenCalendarTarget = "start" | "end" | null;

function formatChantierDateValue(iso: string): string {
  try {
    const d = new Date(`${iso}T12:00:00`);
    return d.toLocaleDateString("fr-FR", {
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
  const initialAddress = parseFrenchAddress(initial?.adresse ?? "");
  const [streetAddress, setStreetAddress] = useState(
    initialAddress.address ?? "",
  );
  const [postalCode, setPostalCode] = useState(
    initialAddress.postalCode ?? "",
  );
  const [city, setCity] = useState(initialAddress.city ?? "");
  const [addressSearchPaused, setAddressSearchPaused] = useState(false);
  const [geoLat, setGeoLat] = useState<number | undefined>();
  const [geoLng, setGeoLng] = useState<number | undefined>();
  const [phone, setPhone] = useState(() =>
    formatPhonePairs(initial?.phone ?? "") || initial?.phone?.trim() || "",
  );
  const postalCodeRef = useRef<HTMLInputElement>(null);
  const cityRef = useRef<HTMLInputElement>(null);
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
  const saveLockRef = useRef(false);
  const saveBtnRef = useRef<HTMLButtonElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const [saveBtnMinWidth, setSaveBtnMinWidth] = useState<number | undefined>();

  const [clientPickerOpen, setClientPickerOpen] = useState(false);
  const [devisPickerOpen, setDevisPickerOpen] = useState(false);
  const [newClientOpen, setNewClientOpen] = useState(false);
  const [openCalendar, setOpenCalendar] = useState<OpenCalendarTarget>(null);
  const [statusOpen, setStatusOpen] = useState(false);
  const [present, setPresent] = useState(true);

  const closeIntentRef = useRef<"user" | null>(null);
  const formShellRef = useRef<HTMLDivElement>(null);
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

  const canSave =
    title.trim().length > 0 &&
    streetAddress.trim().length > 0 &&
    postalCode.trim().length === 5 &&
    city.trim().length > 0 &&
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

  const applyAddressFromFormatted = useCallback((formatted: string) => {
    const parsed = parseFrenchAddress(formatted);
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

  const focusPostalAfterAddress = useCallback(() => {
    setAddressSearchPaused(true);
    window.setTimeout(() => {
      setAddressSearchPaused(false);
      postalCodeRef.current?.focus();
    }, 80);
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

  const finishDismiss = useCallback(() => {
    dismissChantierModalSheet(Boolean(reduceMotion), onClose);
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

  const handleAddressPick = useCallback(
    (pick: AddressPickResult) => {
      const parsed = parseFrenchAddress(pick.address);
      const street = parsed.address ?? pick.address.trim();
      const cp = parsed.postalCode ?? "";
      const town = parsed.city ?? "";
      setStreetAddress(street);
      if (cp) setPostalCode(cp);
      if (town) setCity(town);
      setGeoLat(undefined);
      setGeoLng(undefined);

      const query = formatChantierAdresse(street, cp, town);
      const verifyPostal = cp || postalCode;
      void geocodeAddressForDraft(query, verifyPostal || undefined).then(
        (found) => {
          if (found) {
            setGeoLat(found.lat);
            setGeoLng(found.lng);
          }
        },
      );
      focusPostalAfterAddress();
    },
    [focusPostalAfterAddress, postalCode],
  );

  const pauseAddressSuggestions = useCallback(() => {
    setAddressSearchPaused(true);
    requestAnimationFrame(() => {
      setAddressSearchPaused(false);
    });
  }, []);

  const onAddressShellBlur = useCallback(
    (event: FocusEvent<HTMLDivElement>) => {
      const next = event.relatedTarget as HTMLElement | null;
      if (next === postalCodeRef.current || next === cityRef.current) {
        pauseAddressSuggestions();
      }
    },
    [pauseAddressSuggestions],
  );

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

  const handleSave = async () => {
    if (saveLockRef.current) return;
    const saveContactId = resolvedContactId;
    if (!title.trim() || !fullAdresse.trim()) {
      return;
    }
    const phoneSaved = digitsFr(phone);
    const measuredWidth = saveBtnRef.current?.offsetWidth;
    if (measuredWidth && measuredWidth > 0) {
      setSaveBtnMinWidth(measuredWidth);
    }
    saveLockRef.current = true;
    setSaving(true);
    try {
      const clientName = saveContactId
        ? clientLabel.trim() ||
          getClientSnapshotByContactId(saveContactId)?.name ||
          initial?.client ||
          "Aucun client"
        : "Aucun client";
      const metaNotes = encodeChantierMeta(notes, {
        ...(saveContactId ? { clientId: saveContactId } : {}),
        devisId: devisId ?? undefined,
        lat: geoLat,
        lng: geoLng,
      });
      await onSave({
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
      });
      if (!initial?.id) {
        window.setTimeout(() => {
          persistChantierDemoLink({
            title: title.trim(),
            client: clientName,
            clientId: saveContactId ?? "",
            devisId: devisId ?? undefined,
            lat: geoLat,
            lng: geoLng,
            createdAt: new Date().toISOString(),
          });
        }, 0);
      }
      closeIntentRef.current = "user";
      finishDismiss();
    } catch {
      saveLockRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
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
    const measuredWidth = saveBtnRef.current?.offsetWidth;
    if (measuredWidth && measuredWidth > 0) {
      setSaveBtnMinWidth(measuredWidth);
    }
    setSaving(true);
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
            {newClientOpen ? "" : "Clients"}
          </h1>
          {newClientOpen ? (
            <div style={{ flex: "none", minWidth: 52 }} aria-hidden />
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
        <header className="chantier-form__nav">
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

      <div className="nouveau-doc__stack">
        <div
          className={`nouveau-doc__stack-root${
            clientPickerOpen || devisPickerOpen
              ? " nouveau-doc__stack-root--under"
              : ""
          }`}
        >
          <div className="chantier-form__scroll">
        <section className="chantier-form__group">
          <input
            ref={titleRef}
            type="text"
            id="akno-chantier-objet"
            name="akno-chantier-objet"
            className="chantier-form__field chantier-form__field--solo"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Objet du chantier"
            autoComplete="off"
            autoCorrect="on"
            autoCapitalize="sentences"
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
          <div className="chantier-form__row chantier-form__row--icon">
            <MapPin
              className="chantier-form__row-icon"
              size={17}
              strokeWidth={2}
              aria-hidden
            />
            <div
              className="chantier-form__row-fill"
              onBlur={onAddressShellBlur}
            >
              <AddressAutocomplete
                value={streetAddress}
                deferSuggestionsUntilEdit={Boolean(initial)}
                disabled={addressSearchPaused}
                placeholder="Adresse"
                onChange={(v) => {
                  setStreetAddress(v);
                  setGeoLat(undefined);
                  setGeoLng(undefined);
                }}
                onPick={handleAddressPick}
                onFocus={handleFieldFocus}
              />
            </div>
          </div>
          <div className="chantier-form__row">
            <input
              ref={postalCodeRef}
              type="text"
              inputMode="numeric"
              className="chantier-form__field"
              value={postalCode}
              onChange={(e) => {
                const next = e.target.value.replace(/\D/g, "").slice(0, 5);
                setPostalCode(next);
                setGeoLat(undefined);
                setGeoLng(undefined);
              }}
              placeholder="Code postal"
              autoComplete="postal-code"
              maxLength={5}
              onFocus={(e) => {
                pauseAddressSuggestions();
                handleFieldFocus(e);
              }}
            />
            <input
              ref={cityRef}
              type="text"
              className="chantier-form__field"
              value={city}
              onChange={(e) => {
                setCity(e.target.value);
                setGeoLat(undefined);
                setGeoLng(undefined);
              }}
              placeholder="Ville"
              autoComplete="address-level2"
              onFocus={(e) => {
                pauseAddressSuggestions();
                handleFieldFocus(e);
              }}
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
              className="chantier-form__field"
              value={phone}
              onChange={(e) =>
                setPhone(
                  formatPhonePairs(e.target.value.replace(/\s/g, "")) ||
                    e.target.value,
                )
              }
              placeholder="Téléphone"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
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
            <span className="chantier-form__label">Fin</span>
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