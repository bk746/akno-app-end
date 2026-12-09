import { useEffect, useMemo, useState } from "react";
import { ListGroup, ListRow, PrimaryButton, TextField } from "../components/ui";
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
  slots?: BookingSlot[];
  error?: string;
};

type BookResponse = {
  ok?: boolean;
  label?: string;
  confirmation?: string;
  error?: string;
  reason?: string;
  alternatives?: BookingSlot[];
};

async function postBooking(body: Record<string, unknown>) {
  const res = await fetch("/api/booking", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, payload };
}

function formatDayTitle(dateYmd: string): string {
  const [y, m, d] = dateYmd.split("-").map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const raw = probe.toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Europe/Paris",
  });
  return raw.charAt(0).toLowerCase() + raw.slice(1);
}

function formatHour(heure: string): string {
  const [h, min] = heure.split(":");
  return min === "00" ? `${Number(h)} h` : `${Number(h)} h ${min}`;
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
    </div>
  );
}

function groupSlotsByDay(slots: BookingSlot[]): { date: string; items: BookingSlot[] }[] {
  const map = new Map<string, BookingSlot[]>();
  for (const slot of slots) {
    const list = map.get(slot.date) ?? [];
    list.push(slot);
    map.set(slot.date, list);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, items]) => ({ date, items }));
}

type PublicBookingPageProps = {
  token: string;
};

export function PublicBookingPage({ token }: PublicBookingPageProps) {
  const [loading, setLoading] = useState(true);
  const [disabled, setDisabled] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [company, setCompany] = useState("");
  const [slots, setSlots] = useState<BookingSlot[]>([]);
  const [selected, setSelected] = useState<BookingSlot | null>(null);
  const [client, setClient] = useState("");
  const [telephone, setTelephone] = useState("");
  const [adresse, setAdresse] = useState("");
  const [objet, setObjet] = useState("");
  const [bookBusy, setBookBusy] = useState(false);
  const [bookError, setBookError] = useState<string | null>(null);
  const [alternatives, setAlternatives] = useState<BookingSlot[]>([]);
  const [confirmedLabel, setConfirmedLabel] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      setLoadError(null);
      setDisabled(false);
      const { status, payload } = await postBooking({ action: "public_slots", token });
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
      setSlots(Array.isArray(body.slots) ? body.slots : []);
    })();
    return () => {
      active = false;
    };
  }, [token]);

  const grouped = useMemo(() => groupSlotsByDay(slots), [slots]);
  const altGrouped = useMemo(() => groupSlotsByDay(alternatives), [alternatives]);

  const resetForm = () => {
    setSelected(null);
    setBookError(null);
    setAlternatives([]);
    setClient("");
    setTelephone("");
    setAdresse("");
    setObjet("");
  };

  const pickSlot = (slot: BookingSlot) => {
    setBookError(null);
    setAlternatives([]);
    setSelected(slot);
  };

  const submitBook = async () => {
    if (!selected) return;
    const name = client.trim();
    const tel = telephone.trim();
    const addr = adresse.trim();
    if (!name || !tel || !addr) {
      setBookError("Renseigne ton nom, ton téléphone et l'adresse du chantier.");
      return;
    }
    setBookBusy(true);
    setBookError(null);
    setAlternatives([]);
    const { status, payload } = await postBooking({
      action: "public_book",
      token,
      date: selected.date,
      heure: selected.heure,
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
          ? body.label
          : `${formatDayTitle(selected.date)}, ${formatHour(selected.heure)}`;
      setConfirmedLabel(when);
      setSelected(null);
      return;
    }
    const msg =
      typeof body.error === "string"
        ? body.error
        : status === 403
          ? "Les réservations en ligne sont désactivées pour le moment."
          : "Réservation impossible.";
    setBookError(msg);
    if (Array.isArray(body.alternatives) && body.alternatives.length) {
      setAlternatives(body.alternatives);
    }
  };

  if (!loading && disabled) {
    return (
      <BookingStatus
        kind="off"
        title={company || "Réservations désactivées"}
        text="Les réservations en ligne sont désactivées pour le moment."
      />
    );
  }

  if (!loading && loadError) {
    return <BookingStatus kind="error" title="Réservation indisponible" text={loadError} />;
  }

  if (confirmedLabel) {
    return (
      <div className="public-booking">
        <div className="public-booking__inner">
          <span className="public-booking__done" role="status">
            <svg className="public-booking__check" viewBox="0 0 52 52" aria-hidden>
              <circle cx="26" cy="26" r="24" />
              <path className="public-booking__check-path" d="M14 27l8 8 16-18" />
            </svg>
            <h1 className="public-booking__done-title">Rendez-vous confirmé</h1>
            <p className="public-booking__done-when">{confirmedLabel}</p>
          </span>
        </div>
      </div>
    );
  }

  if (!loading && !selected && slots.length === 0) {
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
      <div className="public-booking__inner">
        {loading ? (
          <p className="public-booking__message">Chargement des créneaux…</p>
        ) : selected ? (
          <div className="public-booking__form">
            <button type="button" className="public-booking__back" onClick={resetForm}>
              Retour
            </button>
            <h1 className="public-booking__title">{company || "Réservation"}</h1>
            <p className="public-booking__slot-pill">
              {formatDayTitle(selected.date)}, {formatHour(selected.heure)}
            </p>
            <TextField
              label="Nom"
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
            {bookError ? (
              <p className="public-booking__message public-booking__message--error" role="alert">
                {bookError}
              </p>
            ) : null}
            <div className="public-booking__footer">
              <PrimaryButton disabled={bookBusy} onClick={() => void submitBook()}>
                Confirmer le rendez-vous
              </PrimaryButton>
            </div>
            {alternatives.length ? (
              <div className="public-booking__list">
                <p className="public-booking__lead">Autres créneaux disponibles</p>
                {altGrouped.map((group) => (
                  <ListGroup key={group.date} title={formatDayTitle(group.date)}>
                    {group.items.map((slot) => (
                      <ListRow
                        key={slot.start}
                        label={formatHour(slot.heure)}
                        onPress={() => pickSlot(slot)}
                      />
                    ))}
                  </ListGroup>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <>
            <h1 className="public-booking__title">{company || "Réservation"}</h1>
            <div className="public-booking__list">
              {grouped.map((group) => (
                <ListGroup key={group.date} title={formatDayTitle(group.date)}>
                  {group.items.map((slot) => (
                    <ListRow
                      key={slot.start}
                      label={formatHour(slot.heure)}
                      onPress={() => pickSlot(slot)}
                    />
                  ))}
                </ListGroup>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}