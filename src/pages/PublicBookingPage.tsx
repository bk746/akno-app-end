import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Calendar } from "lucide-react";
import { setupHapticLight } from "../components/setup/SetupFlowShell";
import "./PublicBookingPage.css";
import { fmtDate, dateFormatter } from "../lib/intlCache";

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
  start?: string;
  end?: string;
  error?: string;
  alternatives?: BookingSlot[];
};

type ConfirmedBooking = {
  whenLabel: string;
  company: string;
  adresse: string;
  email: string;
};

type PublicBookingPageProps = {
  token?: string;
  slug?: string;
};

const TZ = "Europe/Paris";
const DAY_COUNT = 14;

function todayParisYmd(): string {
  return fmtDate(new Date(), "en-CA", { timeZone: TZ });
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

function formatDayPillParts(dateYmd: string): { weekday: string; day: string } {
  const [y, m, d] = dateYmd.split("-").map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d, 12, 0));
  const weekday = fmtDate(probe, "fr-FR", { weekday: "short", timeZone: TZ })
    .replace(".", "")
    .slice(0, 3)
    .toLowerCase();
  return { weekday: `${weekday}.`, day: String(d) };
}

function formatSlotTimeFr(heure: string): string {
  const [hRaw, minRaw] = heure.split(":");
  const h = Number(hRaw);
  const min = Number(minRaw);
  if (min === 0) return `${h} h`;
  return `${h} h ${String(min).padStart(2, "0")}`;
}

function parisHmFromIso(iso: string): { h: number; min: number } {
  const fmt = dateFormatter("en-GB", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(
    fmt
      .formatToParts(new Date(iso))
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, p.value]),
  );
  return { h: Number(parts.hour), min: Number(parts.minute) };
}

function heureFromIso(iso: string): string {
  const { h, min } = parisHmFromIso(iso);
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

function formatConfirmationWhen(startIso: string): string {
  const raw = fmtDate(new Date(startIso), "fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: TZ,
  });
  const time = formatSlotTimeFr(heureFromIso(startIso));
  const line = `${raw} à ${time}`;
  return line.charAt(0).toUpperCase() + line.slice(1);
}

function slotTimeRange(slot: BookingSlot): string {
  const start = formatSlotTimeFr(slot.heure);
  if (slot.end) return `${start} – ${formatSlotTimeFr(heureFromIso(slot.end))}`;
  return start;
}

function formatRecapDate(dateYmd: string): string {
  const [y, m, d] = dateYmd.split("-").map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d, 12, 0));
  const raw = fmtDate(probe, "fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: TZ,
  });
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function phoneDigitsFromDisplay(raw: string): string {
  return raw.replace(/\D/g, "");
}

function phoneIsIntlDisplay(raw: string): boolean {
  return raw.trimStart().startsWith("+");
}

/** Chiffres significatifs avant une position curseur (digits + « + » initial). */
function phoneSignificantCountBefore(value: string, cursor: number): number {
  let n = 0;
  for (let i = 0; i < cursor && i < value.length; i++) {
    const ch = value[i];
    if (ch === "+" || /\d/.test(ch)) n++;
  }
  return n;
}

function phoneCursorForSignificantCount(value: string, sigCount: number): number {
  let n = 0;
  for (let i = 0; i < value.length; i++) {
    if (n >= sigCount) return i;
    const ch = value[i];
    if (ch === "+" || /\d/.test(ch)) n++;
  }
  return value.length;
}

function chunkDigitsPairs(digits: string): string {
  const parts: string[] = [];
  for (let i = 0; i < digits.length; i += 2) {
    parts.push(digits.slice(i, i + 2));
  }
  return parts.join(" ");
}

function formatPhoneNationalDigits(digits: string): string {
  const d = digits.slice(0, 10);
  return chunkDigitsPairs(d);
}

function formatPhoneIntlDigits(nineDigits: string): string {
  const d = nineDigits.slice(0, 9);
  if (!d.length) return "+33";
  const head = d.slice(0, 1);
  const tail = chunkDigitsPairs(d.slice(1));
  return tail ? `+33 ${head} ${tail}` : `+33 ${head}`;
}

/** Normalise la saisie : 10 chiffres 0X… ou +33 puis 9 chiffres. */
function formatPhoneInput(raw: string): string {
  const intl = phoneIsIntlDisplay(raw);
  let digits = phoneDigitsFromDisplay(raw);

  if (intl) {
    if (digits.startsWith("33")) digits = digits.slice(2);
    return formatPhoneIntlDigits(digits);
  }

  if (digits.startsWith("33") && digits.length >= 11) {
    return formatPhoneIntlDigits(digits.slice(2));
  }

  return formatPhoneNationalDigits(digits);
}

function phoneForApi(display: string): string {
  const intl = phoneIsIntlDisplay(display);
  const digits = phoneDigitsFromDisplay(display);
  if (intl || (digits.startsWith("33") && digits.length >= 11)) {
    const sub = digits.startsWith("33") ? digits : `33${digits}`;
    return `+${sub.slice(0, 11)}`;
  }
  return digits.slice(0, 10);
}

function isPhoneValid(raw: string): boolean {
  const intl = phoneIsIntlDisplay(raw);
  const digits = phoneDigitsFromDisplay(raw);
  if (intl || (digits.startsWith("33") && digits.length >= 11)) {
    const sub = digits.startsWith("33") ? digits.slice(2) : digits;
    return sub.length >= 9;
  }
  return digits.length >= 10;
}

function isEmailValid(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.trim());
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

function splitMorningAfternoon(slots: BookingSlot[]) {
  const morning: BookingSlot[] = [];
  const afternoon: BookingSlot[] = [];
  for (const slot of slots) {
    const h = Number(slot.heure.split(":")[0]);
    if (h < 12) morning.push(slot);
    else afternoon.push(slot);
  }
  return { morning, afternoon };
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
      <p className="public-booking__brand public-booking__brand--fixed">Réservé avec Akno</p>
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

function SlotGrid({ slots, onPick }: { slots: BookingSlot[]; onPick: (s: BookingSlot) => void }) {
  const { morning, afternoon } = splitMorningAfternoon(slots);
  const renderSection = (title: string, items: BookingSlot[]) =>
    items.length ? (
      <section key={title} className="public-booking__slot-section">
        <h2 className="public-booking__slot-section-title">{title}</h2>
        <div className="public-booking__slots">
          {items.map((slot) => (
            <button
              key={slot.start}
              type="button"
              className="public-booking__slot-btn"
              onClick={() => onPick(slot)}
            >
              {formatSlotTimeFr(slot.heure)}
            </button>
          ))}
        </div>
      </section>
    ) : null;

  return (
    <>
      {renderSection("Matin", morning)}
      {renderSection("Après-midi", afternoon)}
    </>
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
  const [email, setEmail] = useState("");
  const [adresse, setAdresse] = useState("");
  const [objet, setObjet] = useState("");
  const [bookBusy, setBookBusy] = useState(false);
  const [bookError, setBookError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<ConfirmedBooking | null>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const phoneCursorRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (phoneCursorRef.current == null) return;
    const pos = phoneCursorRef.current;
    phoneCursorRef.current = null;
    const el = phoneInputRef.current;
    if (!el) return;
    el.setSelectionRange(pos, pos);
  }, [telephone]);

  const dayRange = useMemo(() => buildDayRange(), []);
  const slotsByDay = useMemo(() => groupSlotsByDay(slots), [slots]);

  const visibleDays = useMemo(
    () => dayRange.filter((day) => (slotsByDay.get(day)?.length ?? 0) > 0),
    [dayRange, slotsByDay],
  );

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
      setActiveDay(firstWithSlots ?? null);
    })();
    return () => {
      active = false;
    };
  }, [props.slug, props.token, dayRange]);

  const metaLine = [metier, ville].filter(Boolean).join(" · ");
  const daySlots = activeDay ? slotsByDay.get(activeDay) ?? [] : [];

  const canSubmit =
    client.trim().length > 0 &&
    isPhoneValid(telephone) &&
    isEmailValid(email) &&
    adresse.trim().length > 0;

  const backToSlots = () => {
    setPickedSlot(null);
    setBookError(null);
  };

  const pickSlot = (slot: BookingSlot) => {
    setupHapticLight();
    setBookError(null);
    setPickedSlot(slot);
  };

  const submitBook = async () => {
    if (!pickedSlot || !ref || !canSubmit) return;
    setBookBusy(true);
    setBookError(null);
    const { status, payload } = await postBooking({
      action: "public_book",
      ...ref,
      date: pickedSlot.date,
      heure: pickedSlot.heure,
      client: client.trim(),
      telephone: phoneForApi(telephone),
      email: email.trim(),
      adresse: adresse.trim(),
      objet: objet.trim() || undefined,
    });
    setBookBusy(false);
    const body = payload as BookResponse;
    if (status === 200 && body.ok !== false) {
      const startIso =
        typeof body.start === "string" ? body.start : pickedSlot.start;
      setConfirmed({
        whenLabel: formatConfirmationWhen(startIso),
        company: company || "Rendez-vous",
        adresse: adresse.trim(),
        email: email.trim(),
      });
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
      <div className="public-booking public-booking--with-footer">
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

  if (confirmed) {
    return (
      <div className="public-booking public-booking--with-footer">
        <div className="public-booking__done-wrap">
          <div className="public-booking__done" role="status">
            <svg className="public-booking__check" viewBox="0 0 52 52" aria-hidden>
              <circle cx="26" cy="26" r="24" />
              <path className="public-booking__check-path" d="M14 27l8 8 16-18" />
            </svg>
            <h1 className="public-booking__done-title">C'est réservé</h1>
            <p className="public-booking__done-when">{confirmed.whenLabel}</p>
            <p className="public-booking__done-when">
              Confirmation envoyée à {confirmed.email}
            </p>
            <div className="public-booking__confirm-card">
              <p className="public-booking__confirm-line public-booking__confirm-line--strong">
                {confirmed.company}
              </p>
              <p className="public-booking__confirm-line">{confirmed.adresse}</p>
            </div>
            <p className="public-booking__done-note">Vous recevrez un SMS de rappel la veille.</p>
          </div>
        </div>
        <p className="public-booking__brand public-booking__brand--fixed">Réservé avec Akno</p>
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

  const recapMeta = pickedSlot ? slotTimeRange(pickedSlot) : "";

  return (
    <div className={`public-booking${pickedSlot ? "" : " public-booking--with-footer"}`}>
      <div className={`public-booking__scroll${pickedSlot ? " public-booking__scroll--form" : ""}`}>
        {pickedSlot ? (
          <>
            <button type="button" className="public-booking__nav-back" onClick={backToSlots}>
              ‹ Créneaux
            </button>
            <div className="public-booking__recap-card">
              <Calendar className="public-booking__recap-icon" size={22} strokeWidth={2} aria-hidden />
              <div className="public-booking__recap-body">
                <p className="public-booking__recap-date">{formatRecapDate(pickedSlot.date)}</p>
                {recapMeta ? <p className="public-booking__recap-meta">{recapMeta}</p> : null}
              </div>
              <button type="button" className="public-booking__recap-edit" onClick={backToSlots}>
                Modifier
              </button>
            </div>
            <div className="public-booking__field-group">
              <input
                className="public-booking__field-input"
                type="text"
                value={client}
                onChange={(e) => setClient(e.target.value)}
                placeholder="Prénom et nom"
                autoComplete="name"
                autoCapitalize="words"
                aria-label="Prénom et nom"
              />
              <input
                ref={phoneInputRef}
                className="public-booking__field-input"
                type="tel"
                inputMode="tel"
                value={telephone}
                onChange={(e) => {
                  const el = e.target;
                  const next = el.value;
                  const cursor = el.selectionStart ?? next.length;
                  const sigBefore = phoneSignificantCountBefore(next, cursor);
                  const formatted = formatPhoneInput(next);
                  phoneCursorRef.current = phoneCursorForSignificantCount(
                    formatted,
                    sigBefore,
                  );
                  setTelephone(formatted);
                }}
                placeholder="Téléphone"
                autoComplete="tel"
                aria-label="Téléphone"
              />
              <input
                className="public-booking__field-input"
                type="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email"
                autoComplete="email"
                autoCapitalize="none"
                aria-label="Email"
              />
              <input
                className="public-booking__field-input"
                type="text"
                value={adresse}
                onChange={(e) => setAdresse(e.target.value)}
                placeholder="Adresse du chantier"
                autoComplete="street-address"
                autoCapitalize="sentences"
                aria-label="Adresse du chantier"
              />
              <input
                className="public-booking__field-input"
                type="text"
                value={objet}
                onChange={(e) => setObjet(e.target.value)}
                placeholder="Motif (facultatif)"
                autoCapitalize="sentences"
                aria-label="Motif"
              />
            </div>
          </>
        ) : (
          <>
            <header className="public-booking__header">
              <div className="public-booking__avatar" aria-hidden>
                {companyInitials(company || "Akno")}
              </div>
              <h1 className="public-booking__title">{company || "Réservation"}</h1>
              {metaLine ? <p className="public-booking__meta">{metaLine}</p> : null}
              <p className="public-booking__tagline">Choisissez un créneau, nous vous confirmons par SMS.</p>
            </header>
            <div className="public-booking__days-wrap">
              <div className="public-booking__days" role="tablist" aria-label="Jours">
                {visibleDays.map((day) => {
                  const selected = activeDay === day;
                  const parts = formatDayPillParts(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      className={[
                        "public-booking__day-pill",
                        selected ? "public-booking__day-pill--selected" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      onClick={() => setActiveDay(day)}
                    >
                      <span className="public-booking__day-pill-week">{parts.weekday}</span>
                      <span className="public-booking__day-pill-num">{parts.day}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            {daySlots.length ? (
              <SlotGrid slots={daySlots} onPick={pickSlot} />
            ) : (
              <p className="public-booking__empty-day">Aucun créneau ce jour-là.</p>
            )}
          </>
        )}
      </div>

      {!pickedSlot ? (
        <p className="public-booking__brand public-booking__brand--fixed">Réservé avec Akno</p>
      ) : null}

      {pickedSlot ? (
        <div className="public-booking__form-bar">
          <div className="public-booking__form-bar-inner">
            <button
              type="button"
              className="ui-primary-button public-booking__submit"
              disabled={bookBusy || !canSubmit}
              onClick={() => void submitBook()}
            >
              {bookBusy ? (
                <span className="public-booking__submit-inner">
                  <span className="ui-primary-button__spinner" aria-hidden />
                  Réservation…
                </span>
              ) : (
                "Réserver"
              )}
            </button>
            {bookError ? (
              <p className="public-booking__form-error" role="alert">
                {bookError}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}