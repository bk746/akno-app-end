import { useEffect, useMemo, useState } from "react";
import { PrimaryButton, TextField } from "../components/ui";
import { setupHapticLight } from "../components/setup/SetupFlowShell";
import "./PublicBookingPage.css";

type BookingSlot = {
  start: string;
  end?: string;
  label: string;
  date: string;
  heure: string;
};

type SlotsResponse = {
  ok?: boolean;
  company?: string;
  metier?: string;
  ville?: string;
  slots?: BookingSlot[];
  error?: string;
};

type BookResponse = {
  ok?: boolean;
  label?: string;
  error?: string;
  alternatives?: BookingSlot[];
};

type PublicBookingPageProps = {
  token?: string;
  slug?: string;
};

const TZ = "Europe/Paris";
const DAY_COUNT = 14;

function todayParisYmd(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: TZ });
}

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

function bookingRef(props: PublicBookingPageProps): Record<string, string> | null {
  const slug = (props.slug || "").trim();
  const token = (props.token || "").trim();
  if (slug) return { slug };
  if (token) return { token };
  return null;
}

async function postBooking(body: Record<string, unknown>) {
  const res = await fetch("/api/booking", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, payload };
}

function companyInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function formatDayPill(dateYmd: string): string {
  const [y, m, d] = dateYmd.split("-").map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d, 12, 0));
  const weekday = probe
    .toLocaleDateString("fr-FR", { weekday: "short", timeZone: TZ })
    .replace(".", "")
    .slice(0, 3)
    .toLowerCase();
  return `${weekday}. ${d}`;
}

function formatSlotTime(heure: string): string {
  const [h, min] = heure.split(":");
  return `${h}:${min}`;
}

function formatLongWhen(label: string): string {
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function buildDayRange(): string[] {
  const start = todayParisYmd();
  return Array.from({ length: DAY_COUNT }, (_, i) => addDaysYmd(start, i));
}

function groupSlotsByDay(slots: BookingSlot[]): Map<string, BookingSlot[]> {
  const map = new Map<string, BookingSlot[]>();
  for (const slot of slots) {
    const list = map.get(slot.date) ?? [];
    list.push(slot);
    map.set(slot.date, list);
  }
  for (const [key, list] of map) {
    list.sort((a, b) => a.heure.localeCompare(b.heure));
    map.set(key, list);
  }
  return map;
}

function StatusGlyph({ kind }: { kind: "off" | "empty" | "error" }) {
  if (kind === "error") {
    return (
      <svg className="public-booking__status-icon" viewBox="0 0 28 28" aria-hidden>
        <circle cx="14" cy="14" r="10" />
        <path d="M14 8.5v7" />
        <path d="M14 19.2h.01" />
      </svg>
    );
  }
  return (
    <svg className="public-booking__status-icon" viewBox="0 0 28 28" aria-hidden>
      <rect x="4.5" y="6.5" width="19" height="16" rx="3" />
      <path d="M4.5 11.5h19" />
      <path d="M9 4.5v4M19 4.5v4" />
      {kind === "off" ? <path d="M7 22.5 21 6.5" /> : null}
    </svg>
  );
}

function BookingStatus({
  kind,
  title,
  text,
}: {
  kind: "off" | "empty" | "error";
  title: string;
  text: string;
}) {
  return (
    <div className="public-booking public-booking--status">
      <div className="public-booking__status" role="status">
        <StatusGlyph kind={kind} />
        <h1 className="public-booking__status-title">{title}</h1>
        <p className="public-booking__status-text">{text}</p>
      </div>
      <p className="public-booking__brand">Réservé avec Akno</p>
    </div>
  );
}

function BookingSkeleton() {
  return (
    <div className="public-booking__skel" aria-hidden>
      <div className="public-booking__skel-avatar" />
      <div className="public-booking__skel-line public-booking__skel-line--title" />
      <div className="public-booking__skel-line public-booking__skel-line--short" />
      <div className="public-booking__skel-line" />
      <div className="public-booking__skel-pills">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="public-booking__skel-pill" />
        ))}
      </div>
      <div className="public-booking__skel-grid">
        {Array.from({ length: 9 }).map((_, i) => (
          <div key={i} className="public-booking__skel-slot" />
        ))}
      </div>
    </div>
  );
}

export function PublicBookingPage(props: PublicBookingPageProps) {
  const ref = bookingRef(props);
  const [loading, setLoading] = useState(true);
  const [disabled, setDisabled] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [company, setCompany] = useState("");
  const [metier, setMetier] = useState("");
  const [ville, setVille] = useState("");
  const [slots, setSlots] = useState<BookingSlot[]>([]);
  const [activeDay, setActiveDay] = useState<string | null>(null);
  const [pickedSlot, setPickedSlot] = useState<BookingSlot | null>(null);
  const [client, setClient] = useState("");
  const [telephone, setTelephone] = useState("");
  const [adresse, setAdresse] = useState("");
  const [objet, setObjet] = useState("");
  const [bookBusy, setBookBusy] = useState(false);
  const [bookError, setBookError] = useState<string | null>(null);
  const [confirmedLabel, setConfirmedLabel] = useState<string | null>(null);

  const dayRange = useMemo(() => buildDayRange(), []);
  const slotsByDay = useMemo(() => groupSlotsByDay(slots), [slots]);

  useEffect(() => {
    if (!ref) {
      setLoading(false);
      setLoadError("Lien de réservation invalide.");
      return;
    }
    let active = true;
    void (async () => {
      setLoading(true);
      setLoadError(null);
      setDisabled(false);
      const { status, payload } = await postBooking({ action: "public_slots", ...ref });
      if (!active) return;
      setLoading(false);
      if (status === 403) {
        const named = typeof payload.company === "string" ? payload.company.trim() : "";
        if (named) setCompany(named);
        setDisabled(true);
        return;
      }
      const body = payload as SlotsResponse;
      if (status !== 200 || body.ok === false) {
        setLoadError(
          typeof body.error === "string" ? body.error : "Impossible de charger les créneaux.",
        );
        return;
      }
      setCompany(typeof body.company === "string" ? body.company : "");
      setMetier(typeof body.metier === "string" ? body.metier : "");
      setVille(typeof body.ville === "string" ? body.ville : "");
      const list = Array.isArray(body.slots) ? body.slots : [];
      setSlots(list);
      const firstWithSlots = dayRange.find((day) => list.some((s) => s.date === day));
      setActiveDay(firstWithSlots ?? dayRange[0] ?? null);
    })();
    return () => {
      active = false;
    };
  }, [props.slug, props.token, dayRange]);

  const metaLine = [metier, ville].filter(Boolean).join(" · ");
  const daySlots = activeDay ? slotsByDay.get(activeDay) ?? [] : [];

  const pickSlot = (slot: BookingSlot) => {
    setupHapticLight();
    setBookError(null);
    setPickedSlot(slot);
  };

  const submitBook = async () => {
    if (!pickedSlot || !ref) return;
    const name = client.trim();
    const tel = telephone.trim();
    const addr = adresse.trim();
    if (!name || !tel || !addr) {
      setBookError("Renseigne ton prénom et nom, ton téléphone et l'adresse du chantier.");
      return;
    }
    setBookBusy(true);
    setBookError(null);
    const { status, payload } = await postBooking({
      action: "public_book",
      ...ref,
      date: pickedSlot.date,
      heure: pickedSlot.heure,
      client: name,
      telephone: tel,
      adresse: addr,
      objet: objet.trim() || undefined,
    });
    setBookBusy(false);
    const body = payload as BookResponse;
    if (status === 200 && body.ok !== false) {
      const when =
        typeof body.label === "string"
          ? formatLongWhen(body.label)
          : formatLongWhen(`${pickedSlot.date} ${pickedSlot.heure}`);
      setConfirmedLabel(when);
      setPickedSlot(null);
      return;
    }
    setBookError(
      typeof body.error === "string"
        ? body.error
        : status === 403
          ? "Les réservations en ligne sont désactivées pour le moment."
          : "Réservation impossible.",
    );
    if (Array.isArray(body.alternatives) && body.alternatives.length) {
      setSlots((prev) => {
        const merged = [...prev];
        for (const alt of body.alternatives!) {
          if (!merged.some((s) => s.start === alt.start)) merged.push(alt);
        }
        return merged.sort((a, b) => a.start.localeCompare(b.start));
      });
      const alt = body.alternatives[0];
      if (alt) {
        setActiveDay(alt.date);
        setPickedSlot(alt);
      }
    }
  };

  if (loading) {
    return (
      <div className="public-booking">
        <div className="public-booking__scroll">
          <BookingSkeleton />
        </div>
      </div>
    );
  }

  if (disabled) {
    return (
      <BookingStatus
        kind="off"
        title={company || "Réservations désactivées"}
        text="Les réservations en ligne sont désactivées pour le moment."
      />
    );
  }

  if (loadError) {
    return <BookingStatus kind="error" title="Réservation indisponible" text={loadError} />;
  }

  if (confirmedLabel) {
    return (
      <div className="public-booking">
        <div className="public-booking__done" role="status">
          <svg className="public-booking__check" viewBox="0 0 52 52" aria-hidden>
            <circle cx="26" cy="26" r="24" />
            <path className="public-booking__check-path" d="M14 27l8 8 16-18" />
          </svg>
          <h1 className="public-booking__done-title">C'est réservé</h1>
          <p className="public-booking__done-when">{confirmedLabel}</p>
          <p className="public-booking__done-note">Tu recevras un SMS de rappel la veille.</p>
        </div>
        <p className="public-booking__brand">Réservé avec Akno</p>
      </div>
    );
  }

  if (!pickedSlot && slots.length === 0) {
    return (
      <BookingStatus
        kind="empty"
        title={company || "Réservation"}
        text="Aucun créneau disponible dans les prochains jours. Appelez directement l'entreprise."
      />
    );
  }

  return (
    <div className="public-booking">
      <div className={`public-booking__scroll${pickedSlot ? " public-booking__scroll--form" : ""}`}>
        {pickedSlot ? (
          <>
            <button
              type="button"
              className="public-booking__form-back"
              onClick={() => {
                setPickedSlot(null);
                setBookError(null);
              }}
            >
              Retour
            </button>
            <div className="public-booking__recap">{formatLongWhen(pickedSlot.label)}</div>
            <div className="public-booking__form-fields">
              <TextField
                label="Prénom et nom"
                value={client}
                onChange={setClient}
                autoComplete="name"
                autoCapitalize="words"
              />
              <TextField
                label="Téléphone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={telephone}
                onChange={setTelephone}
              />
              <TextField
                label="Adresse du chantier"
                value={adresse}
                onChange={setAdresse}
                autoComplete="street-address"
                autoCapitalize="sentences"
              />
              <TextField
                label="Motif"
                hint="Optionnel"
                value={objet}
                onChange={setObjet}
                autoCapitalize="sentences"
              />
            </div>
            {bookError ? (
              <p className="public-booking__message public-booking__message--error" role="alert">
                {bookError}
              </p>
            ) : null}
          </>
        ) : (
          <>
            <header className="public-booking__header">
              <div className="public-booking__avatar" aria-hidden>
                {companyInitials(company || "Akno")}
              </div>
              <h1 className="public-booking__title">{company || "Réservation"}</h1>
              {metaLine ? <p className="public-booking__meta">{metaLine}</p> : null}
              <p className="public-booking__tagline">Choisis un créneau, on te confirme par SMS.</p>
            </header>
            <div className="public-booking__days" role="tablist" aria-label="Jours">
              {dayRange.map((day) => {
                const hasSlots = (slotsByDay.get(day)?.length ?? 0) > 0;
                const selected = activeDay === day;
                return (
                  <button
                    key={day}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    disabled={!hasSlots}
                    className={[
                      "public-booking__day-pill",
                      selected ? "public-booking__day-pill--selected" : "",
                      !hasSlots ? "public-booking__day-pill--disabled" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    onClick={() => hasSlots && setActiveDay(day)}
                  >
                    {formatDayPill(day)}
                  </button>
                );
              })}
            </div>
            {daySlots.length ? (
              <div className="public-booking__slots" role="list">
                {daySlots.map((slot) => (
                  <button
                    key={slot.start}
                    type="button"
                    className="public-booking__slot-btn"
                    onClick={() => pickSlot(slot)}
                  >
                    {formatSlotTime(slot.heure)}
                  </button>
                ))}
              </div>
            ) : (
              <p className="public-booking__empty-day">Aucun créneau ce jour-là.</p>
            )}
          </>
        )}
        {!pickedSlot ? <p className="public-booking__brand">Réservé avec Akno</p> : null}
      </div>

      {pickedSlot ? (
        <div className="public-booking__form-bar">
          <div className="public-booking__form-bar-inner">
            <PrimaryButton disabled={bookBusy} onClick={() => void submitBook()}>
              Réserver
            </PrimaryButton>
          </div>
        </div>
      ) : null}
    </div>
  );
}