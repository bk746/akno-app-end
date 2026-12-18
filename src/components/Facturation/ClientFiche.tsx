import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  MOTION_ROW_PRESS_BG,
  MOTION_SPRING_SOFT,
  MOTION_TAP_OPACITY,
} from "../../lib/motion";
import {
  Calendar,
  FileText,
  HardHat,
  Mail,
  MessageCircle,
  Navigation,
  Phone,
  Receipt,
  type LucideIcon,
} from "lucide-react";
import { PushPage } from "../StablePushPage";
import LegacyClientFiche from "../ClientFiche/ClientFiche";
import { clientFromRow } from "../ClientFiche/demo";
import { formatPhonePairs } from "../ClientFiche/phone";
import { ChantierFiche } from "../ChantierFiche/ChantierFiche";
import {
  CHANTIER_STATUS_COLOR,
  type Chantier,
} from "../../store/chantiers";
import {
  createBlankDevisForClient,
  deleteClient,
  getClientEditInitial,
  updateClient,
  DEVIS_STATUS_COLOR,
  ficheKey,
  DEVIS_STATUS_LABEL,
  formatClientSnapshotAddress,
  formatDevisAmountTtc,
  getDevisCurrency,
  getClientNotes,
  getClientSnapshotByContactId,
  listDevisForClientContact,
  saveClientPro,
  setClientNotes,
} from "../../store/devis";
import { ListRow } from "../ui/ListRow";
import { FicheActionTiles } from "../ui/FicheActionTiles";
import { cleanSiren, formatSiren } from "../../lib/clientPro";
import {
  fetchCallsForClientName,
  fetchClientHistory,
  type ClientCallSummary,
  type ClientHistoryItem,
  type ClientHistoryKind,
} from "../../store/calls";
import {
  appointmentCardTypeLabel,
  fetchAppointmentsResult,
  type AgendaAppointment,
} from "../../store/appointments";
import { fmtDate } from "../../lib/intlCache";
import {
  FACTURE_STATUS_COLOR,
  formatFactureAmountTtc,
  listFacturesForClientContact,
  formatClientUnpaidTtc,
  getFactureCurrency,
} from "../../store/factures";
import { DevisFiche } from "./DevisFiche";
import { FactureFiche } from "./FactureFiche";
import { NouveauDoc } from "./NouveauDoc";
import { ClientFicheDark } from "./ClientFicheDark";
import { MapsChooser } from "../ClientFiche/MapsChooser";
import { NewClient, type NewClientDraft } from "../NewClient/NewClient";
import { showToast } from "../AppToast";

const NAV_TOP = "calc(env(safe-area-inset-top, 0px) + 6px)";
const VALUE_GRAY = "#8e8e93";
const CARD: CSSProperties = {
  margin: "0 16px",
  borderRadius: 10,
  overflow: "hidden",
  background: "#fff",
  boxShadow: "0 0 0 0.5px rgba(60, 60, 67, 0.16)",
};
const SECTION_TITLE: CSSProperties = {
  margin: "22px 16px 8px",
  padding: 0,
  fontSize: 13,
  fontWeight: 400,
  letterSpacing: -0.01,
  textTransform: "uppercase",
  color: VALUE_GRAY,
};

/* AD-102 · Fiche complète (onglet Clients) : cartes arrondies comme Compte et la liste Clients,
   titres de section alignés sur le texte des lignes. */
const CARD_COMPLET: CSSProperties = {
  ...CARD,
  borderRadius: 26,
  boxShadow: "none",
};
const SECTION_TITLE_COMPLET: CSSProperties = {
  ...SECTION_TITLE,
  margin: "20px 32px 7px",
  lineHeight: "18px",
};
const HISTORY_PREVIEW = 5;
const HISTORY_ICON: Record<ClientHistoryKind, LucideIcon> = {
  phone: Phone,
  calendar: Calendar,
  file: FileText,
  receipt: Receipt,
  card: HardHat,
};

function last9Digits(v?: string | null): string {
  const d = String(v ?? "").replace(/\D/g, "");
  return d.length >= 9 ? d.slice(-9) : "";
}

function localNowKey(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes());
}

function rdvDateLabel(a: AgendaAppointment): string {
  const [y, m, d] = a.date.split("-").map(Number);
  const day = fmtDate(new Date(y!, (m ?? 1) - 1, d ?? 1, 12), "fr-FR", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return day + " · " + a.start + " – " + a.end;
}

/** Statut en pastille discrète (teinte du statut à 14 %). */
function StatusPill({ label, color }: { label: string; color: string }) {
  return (
    <span
      style={{
        flex: "none",
        alignSelf: "center",
        padding: "2px 8px",
        borderRadius: 999,
        background: "color-mix(in srgb, " + color + " 14%, transparent)",
        color,
        fontSize: 13,
        fontWeight: 600,
        lineHeight: "18px",
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </span>
  );
}

/** Ligne à deux niveaux (titre + détail), avec icône et texte à droite facultatifs. */
const InfoRow = memo(function InfoRow({
  title,
  subtitle,
  trailing,
  trailingColor,
  pill,
  Icon,
  last,
  onPress,
}: {
  title: string;
  subtitle?: string;
  trailing?: string;
  trailingColor?: string;
  pill?: boolean;
  Icon?: LucideIcon;
  last?: boolean;
  onPress?: () => void;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const content = (
    <>
      {Icon ? (
        <span
          aria-hidden
          style={{
            display: "flex",
            flex: "none",
            alignItems: "center",
            justifyContent: "center",
            width: 22,
            height: 22,
            color: VALUE_GRAY,
          }}
        >
          <Icon size={18} strokeWidth={2} />
        </span>
      ) : null}
      <span
        style={{
          display: "flex",
          flex: 1,
          flexDirection: "column",
          gap: 1,
          minWidth: 0,
        }}
      >
        <span
          style={{
            overflow: "hidden",
            fontSize: 17,
            lineHeight: "22px",
            color: "#000",
            whiteSpace: "nowrap",
            textOverflow: "ellipsis",
          }}
        >
          {title}
        </span>
        {subtitle ? (
          <span
            style={{
              overflow: "hidden",
              fontSize: 15,
              lineHeight: "20px",
              color: VALUE_GRAY,
              whiteSpace: "nowrap",
              textOverflow: "ellipsis",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {subtitle}
          </span>
        ) : null}
      </span>
      {trailing && pill ? (
        <StatusPill label={trailing} color={trailingColor ?? VALUE_GRAY} />
      ) : trailing ? (
        <span
          style={{
            flex: "none",
            fontSize: 15,
            lineHeight: "20px",
            color: trailingColor ?? VALUE_GRAY,
          }}
        >
          {trailing}
        </span>
      ) : null}
      {!last ? (
        <span
          aria-hidden
          style={{
            position: "absolute",
            right: 0,
            bottom: 0,
            left: Icon ? 50 : 16,
            height: 0.5,
            background: "rgba(60, 60, 67, 0.12)",
          }}
        />
      ) : null}
    </>
  );
  const rowStyle: CSSProperties = {
    position: "relative",
    display: "flex",
    alignItems: "center",
    gap: 12,
    width: "100%",
    minHeight: 60,
    margin: 0,
    padding: "9px 16px",
    border: "none",
    background: "transparent",
    boxSizing: "border-box",
    textAlign: "left",
    font: "inherit",
    WebkitTapHighlightColor: "transparent",
  };
  if (!onPress) return <div style={rowStyle}>{content}</div>;
  return (
    <motion.button
      type="button"
      onClick={onPress}
      whileTap={
        reduceMotion ? { opacity: MOTION_TAP_OPACITY } : { backgroundColor: MOTION_ROW_PRESS_BG }
      }
      transition={MOTION_SPRING_SOFT}
      style={{ ...rowStyle, cursor: "pointer" }}
    >
      {content}
    </motion.button>
  );
});

function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0]!.charAt(0)}${parts[parts.length - 1]!.charAt(0)}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

function phoneHref(phone?: string): string | undefined {
  const raw = phone?.replace(/\s/g, "");
  if (!raw || raw.length < 6) return undefined;
  return `tel:${raw}`;
}

function smsHref(phone?: string): string | undefined {
  const raw = phone?.replace(/\s/g, "");
  if (!raw || raw.length < 6) return undefined;
  return `sms:${raw}`;
}

function mailHref(email?: string): string | undefined {
  const e = email?.trim();
  if (!e || !e.includes("@")) return undefined;
  return `mailto:${e}`;
}

function mapsHref(address: string): string | undefined {
  const q = address.trim();
  if (!q) return undefined;
  return `https://maps.apple.com/?q=${encodeURIComponent(q)}`;
}

function readChantiersFromStorage(): Chantier[] {
  try {
    const raw = localStorage.getItem("akno-chantiers");
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Chantier[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((c) => !String(c.id).startsWith("demo-"));
  } catch {
    return [];
  }
}

const GroupedAction = memo(function GroupedAction({
  label,
  value,
  valueColor,
  last,
  onPress,
  accent,
}: {
  label?: string;
  value: string;
  valueColor?: string;
  last?: boolean;
  onPress?: () => void;
  accent?: boolean;
}) {
  const Wrapper = onPress ? "button" : "div";
  return (
    <Wrapper
      type={onPress ? "button" : undefined}
      onClick={onPress}
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        width: "100%",
        minHeight: 44,
        margin: 0,
        padding: "11px 16px",
        border: "none",
        background: "transparent",
        boxSizing: "border-box",
        textAlign: "left",
        font: "inherit",
        cursor: onPress ? "pointer" : undefined,
        WebkitTapHighlightColor: "transparent",
      }}
    >
      {label ? (
        <span style={{ color: "#000", fontSize: 17, lineHeight: 1.25 }}>
          {label}
        </span>
      ) : null}
      <span
        style={{
          flex: 1,
          minWidth: 0,
          color: accent ? "#007aff" : valueColor ?? VALUE_GRAY,
          fontSize: 17,
          lineHeight: 1.25,
          textAlign: label ? "right" : "left",
          fontWeight: accent ? 500 : undefined,
        }}
      >
        {value}
      </span>
      {!last ? (
        <span
          aria-hidden
          style={{
            position: "absolute",
            right: 0,
            bottom: 0,
            left: 16,
            height: 0.5,
            background: "rgba(60, 60, 67, 0.12)",
          }}
        />
      ) : null}
    </Wrapper>
  );
});

const DocRow = memo(function DocRow({
  title,
  subtitle,
  amount,
  statusLabel,
  statusColor,
  pill,
  last,
  onPress,
}: {
  title: string;
  subtitle: string;
  amount: string;
  statusLabel: string;
  statusColor: string;
  /** AD-102 · statut en pastille (fiche complète). */
  pill?: boolean;
  last?: boolean;
  onPress: () => void;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  return (
    <motion.button
      type="button"
      onClick={onPress}
      whileTap={
        reduceMotion ? { opacity: MOTION_TAP_OPACITY } : { backgroundColor: MOTION_ROW_PRESS_BG }
      }
      transition={MOTION_SPRING_SOFT}
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        alignItems: "stretch",
        gap: 4,
        width: "100%",
        margin: 0,
        padding: "12px 16px",
        border: "none",
        background: "transparent",
        boxSizing: "border-box",
        textAlign: "left",
        font: "inherit",
        cursor: "pointer",
        WebkitTapHighlightColor: "transparent",
      }}
    >
      <span
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: 12,
          alignItems: "baseline",
        }}
      >
        <span style={{ fontSize: 17, fontWeight: 600, color: "#000" }}>
          {title}
        </span>
        <span
          style={{
            fontSize: 17,
            fontWeight: 600,
            color: "#000",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {amount}
        </span>
      </span>
      <span
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: 12,
          fontSize: 15,
          lineHeight: 1.25,
        }}
      >
        <span style={{ color: VALUE_GRAY, flex: 1, minWidth: 0 }}>{subtitle}</span>
        {pill ? (
          <StatusPill label={statusLabel} color={statusColor} />
        ) : (
          <span style={{ color: statusColor, flexShrink: 0 }}>{statusLabel}</span>
        )}
      </span>
      {!last ? (
        <span
          aria-hidden
          style={{
            position: "absolute",
            right: 0,
            bottom: 0,
            left: 16,
            height: 0.5,
            background: "rgba(60, 60, 67, 0.12)",
          }}
        />
      ) : null}
    </motion.button>
  );
});

/** AD-134 · message de confirmation commun (liste Clients + fiche client). */
export const CLIENT_DELETE_MESSAGE =
  "Le client sera retiré de ta liste. Ses devis, factures, chantiers, rendez-vous et appels sont conservés.";

export type ClientFicheScreenProps = {
  contactId: string;
  /** Incrémenter pour recharger listes documents après création. */
  listRevision?: number;
  /**
   * AD-102 · Fiche complète (onglet Clients) : boutons d'action limités aux coordonnées connues + Itinéraire,
   * sections Rendez-vous et Historique, sections vides masquées. Sans ce réglage, la fiche reste identique.
   */
  complet?: boolean;
  /** Chantiers à jour (fournis par la page qui monte ChantiersProvider) ; sinon lecture du cache appareil. */
  chantiersSource?: readonly Chantier[];
  /** AD-134 · fiche complète : ouvre directement « Modifier le client » (action Modifier de l'appui long). */
  startEditing?: boolean;
  /** AD-134 · client supprimé depuis la fiche : la page referme la fiche et recharge la liste. */
  onClientDeleted?: () => void;
  /** AD-134 · client modifié depuis la fiche : la page recharge la liste. */
  onClientChanged?: () => void;
};

export function ClientFicheScreen({
  contactId,
  listRevision = 0,
  complet = false,
  chantiersSource,
  startEditing = false,
  onClientDeleted,
  onClientChanged,
}: ClientFicheScreenProps) {
  /* AD-134 · modification et suppression du client (fiche complète de l'onglet Clients). */
  const [editClientOpen, setEditClientOpen] = useState(() => complet && startEditing);
  const [deleteClientOpen, setDeleteClientOpen] = useState(false);
  const [clientRevision, setClientRevision] = useState(0);
  const deletingClientRef = useRef(false);
  const profile = useMemo(() => {
    void clientRevision;
    return getClientSnapshotByContactId(contactId);
  }, [contactId, clientRevision]);

  const [notes, setNotes] = useState(() => getClientNotes(contactId));
  const [pro, setPro] = useState(() => profile?.pro === true);
  const [siren, setSiren] = useState(() => cleanSiren(profile?.siren));
  const [proError, setProError] = useState<string | null>(null);
  const [devisFicheId, setDevisFicheId] = useState<string | null>(null);
  const [factureFicheId, setFactureFicheId] = useState<string | null>(null);
  const [chantierId, setChantierId] = useState<string | null>(null);
  const [nouveauDevisId, setNouveauDevisId] = useState<string | null>(null);
  const [calls, setCalls] = useState<ClientCallSummary[]>([]);
  const [callDetail, setCallDetail] = useState<ClientCallSummary | null>(null);
  const [docListTick, setDocListTick] = useState(0);
  const [mapsOpen, setMapsOpen] = useState(false);

  useEffect(() => {
    setNotes(getClientNotes(contactId));
    const p = getClientSnapshotByContactId(contactId);
    setPro(p?.pro === true);
    setSiren(cleanSiren(p?.siren));
    setProError(null);
  }, [contactId]);

  /* Enregistre « client professionnel » + SIREN (appareil + fiche client du compte). Un SIREN partiel n'est pas enregistré. */
  const savePro = useCallback(
    async (nextPro: boolean, nextSiren: string) => {
      if (nextPro && nextSiren.length > 0 && nextSiren.length < 9) {
        setProError(`Le SIREN doit comporter 9 chiffres (${nextSiren.length} saisis).`);
        return;
      }
      setProError(null);
      const err = await saveClientPro(contactId, { pro: nextPro, siren: nextSiren });
      if (err) setProError(err);
    },
    [contactId],
  );

  useEffect(() => {
    void listRevision;
    setDocListTick((t) => t + 1);
  }, [listRevision]);

  const persistNotes = useCallback(
    (value: string) => {
      setNotes(value);
      setClientNotes(contactId, value);
    },
    [contactId],
  );

  const name = profile?.name ?? "Client";
  const phoneDisplay =
    profile?.phone &&
    (formatPhonePairs(profile.phone.replace(/\s/g, "")) || profile.phone);
  const address = formatClientSnapshotAddress(profile);
  const phone = profile?.phone;
  const email = profile?.email;

  useEffect(() => {
    if (complet) return;
    let active = true;
    void fetchCallsForClientName(name).then((rows) => {
      if (active) setCalls(rows);
    });
    return () => {
      active = false;
    };
  }, [name, complet]);

  /* AD-102 · Fiche complète : historique réel (appels, RDV, devis, factures, chantiers) et rendez-vous du client. */
  const [history, setHistory] = useState<ClientHistoryItem[]>([]);
  const [historyAll, setHistoryAll] = useState(false);
  const [rdvs, setRdvs] = useState<AgendaAppointment[]>([]);
  useEffect(() => {
    if (!complet || !profile) return;
    let active = true;
    void fetchClientHistory({ name, phone }).then((res) => {
      if (active && res.ok) setHistory(res.items);
    });
    const now = Date.now();
    const from = new Date(now - 730 * 86_400_000).toISOString();
    const to = new Date(now + 365 * 86_400_000).toISOString();
    const key = ficheKey(name);
    const tel9 = last9Digits(phone);
    void fetchAppointmentsResult(from, to).then((res) => {
      if (!active || !res.ok) return;
      const nowKey = localNowKey();
      const mine = res.appointments.filter(
        (a) =>
          (!!key && ficheKey(a.client) === key) ||
          (!!tel9 && last9Digits(a.clientPhone) === tel9),
      );
      const at = (a: AgendaAppointment) => a.date + "T" + a.start;
      const upcoming = mine
        .filter((a) => at(a) >= nowKey)
        .sort((a, b) => at(a).localeCompare(at(b)));
      const past = mine
        .filter((a) => at(a) < nowKey)
        .sort((a, b) => at(b).localeCompare(at(a)));
      setRdvs([...upcoming, ...past]);
    });
    return () => {
      active = false;
    };
  }, [complet, profile, name, phone, docListTick]);
  const tel = phoneHref(phone);
  const sms = smsHref(phone);
  const mail = mailHref(email);

  const devisList = useMemo(() => {
    void docListTick;
    return listDevisForClientContact(contactId);
  }, [contactId, docListTick]);

  const factureList = useMemo(() => {
    void docListTick;
    return listFacturesForClientContact(contactId);
  }, [contactId, docListTick]);

  const unpaidTotal = useMemo(
    () => formatClientUnpaidTtc(contactId),
    [contactId, docListTick],
  );

  const chantiers = useMemo(() => {
    const all = chantiersSource ?? readChantiersFromStorage();
    return all.filter(
      (c) => c.client.localeCompare(name, "fr", { sensitivity: "base" }) === 0,
    );
  }, [name, chantiersSource]);


  const selectedChantier = useMemo(
    () => chantiers.find((c) => c.id === chantierId),
    [chantierId, chantiers],
  );

  const openNewDevis = useCallback(() => {
    const id = createBlankDevisForClient(contactId);
    if (!id) return;
    setNouveauDevisId(id);
  }, [contactId]);

  const card = complet ? CARD_COMPLET : CARD;
  const sectionTitle = complet ? SECTION_TITLE_COMPLET : SECTION_TITLE;
  const route = complet && address ? mapsHref(address) : undefined;
  const headerActions = [
    { label: "Appeler", Icon: Phone, href: tel, external: false },
    { label: "Message", Icon: MessageCircle, href: sms, external: false },
    { label: "E-mail", Icon: Mail, href: mail, external: false },
    ...(complet
      ? [{ label: "Itinéraire", Icon: Navigation, href: route, external: true }]
      : []),
  ].filter((a) => !complet || Boolean(a.href));
  const shownHistory =
    historyAll || history.length <= HISTORY_PREVIEW + 1
      ? history
      : history.slice(0, HISTORY_PREVIEW);

  const proBlock = (
    <>
        <p style={sectionTitle}>Professionnel</p>
        <section style={card} aria-label="Client professionnel">
          <ListRow
            label="Client professionnel"
            accessory="switch"
            switchOn={pro}
            switchAriaLabel="Client professionnel"
            onSwitchChange={(on) => {
              setPro(on);
              void savePro(on, siren);
            }}
          />
          {pro ? (
            <div style={{ position: "relative", padding: "11px 16px", display: "flex", alignItems: "center", gap: 12 }}>
              <span style={{ color: "#000", fontSize: 17, lineHeight: 1.25 }}>SIREN</span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                aria-label="SIREN du client"
                aria-invalid={Boolean(proError)}
                placeholder="9 chiffres"
                value={formatSiren(siren)}
                onChange={(e) => {
                  setSiren(cleanSiren(e.target.value));
                  setProError(null);
                }}
                onBlur={() => void savePro(true, siren)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  border: "none",
                  outline: "none",
                  background: "transparent",
                  textAlign: "right",
                  font: "inherit",
                  fontSize: 17,
                  color: proError ? "#ff3b30" : "#000",
                  fontVariantNumeric: "tabular-nums",
                }}
              />
              <span
                aria-hidden
                style={{ position: "absolute", right: 0, top: 0, left: 16, height: 0.5, background: "rgba(60, 60, 67, 0.12)" }}
              />
            </div>
          ) : null}
        </section>
        <p style={{ margin: complet ? "7px 32px 0" : "8px 32px 0", fontSize: 13, lineHeight: 1.3, color: proError ? "#ff3b30" : VALUE_GRAY }} role={proError ? "alert" : undefined}>
          {proError ??
            (pro && siren.length === 0
              ? "Indique le SIREN : il est obligatoire pour émettre une facture à un client professionnel."
              : "Le SIREN du client figure sur ses devis et ses factures.")}
        </p>

    </>
  );

  const overlays = (
    <>
      <PushPage
        open={devisFicheId != null}
        onClose={() => setDevisFicheId(null)}
        title=""
        transparentHeader
      >
        {devisFicheId ? (
          <DevisFiche
            devisId={devisFicheId}
            onEditDevis={() => setNouveauDevisId(devisFicheId)}
            onDuplicateDevis={() => {}}
            onFacturerSolde={() => {}}
            onFacturerAcompte={() => {}}
            onDevisSigned={() => setDocListTick((t) => t + 1)}
            onOpenFacture={() => {}}
            onDevisDeleted={() => {
              setDevisFicheId(null);
              setDocListTick((t) => t + 1);
            }}
            onDocumentsChanged={() => setDocListTick((t) => t + 1)}
          />
        ) : null}
      </PushPage>

      <PushPage
        open={factureFicheId != null}
        onClose={() => setFactureFicheId(null)}
        title=""
        transparentHeader
      >
        {factureFicheId ? (
          <FactureFiche
            factureId={factureFicheId}
            onOpenNouveauDoc={() => {}}
            onOpenDevis={() => {}}
            onFactureDeleted={() => {
              setFactureFicheId(null);
              setDocListTick((t) => t + 1);
            }}
            onDocumentsChanged={() => setDocListTick((t) => t + 1)}
          />
        ) : null}
      </PushPage>

      <PushPage
        open={chantierId != null}
        onClose={() => setChantierId(null)}
        title=""
        transparentHeader
      >
        {selectedChantier ? (
          <ChantierFiche
            chantier={selectedChantier}
            onOpenEmployee={() => {}}
            onClose={() => setChantierId(null)}
          />
        ) : null}
      </PushPage>

      <PushPage
        open={nouveauDevisId != null}
        onClose={() => setNouveauDevisId(null)}
        title=""
        transparentHeader
      >
        {nouveauDevisId ? (
          <NouveauDoc
            type="devis"
            mode="edit"
            sourceId={nouveauDevisId}
            onClose={() => setNouveauDevisId(null)}
            onSaved={() => {
              setNouveauDevisId(null);
              setDocListTick((t) => t + 1);
            }}
            onCreated={(id) => {
              setNouveauDevisId(null);
              setDevisFicheId(id);
              setDocListTick((t) => t + 1);
            }}
          />
        ) : null}
      </PushPage>

      <PushPage
        open={callDetail != null}
        onClose={() => setCallDetail(null)}
        title=""
        transparentHeader
      >
        {callDetail ? (
          <LegacyClientFiche
            {...clientFromRow({
              name: callDetail.name,
              motif: callDetail.motif,
              time: callDetail.time,
            })}
            showBack={false}
          />
        ) : null}
      </PushPage>
      <MapsChooser address={address || ""} open={mapsOpen} onClose={() => setMapsOpen(false)} />
    </>
  );

  if (complet && profile) {
    return (
      <>
        <ClientFicheDark
          name={name}
          phone={phone}
          phoneDisplay={phoneDisplay || undefined}
          email={email}
          address={address || undefined}
          tel={tel}
          sms={sms}
          mail={mail}
          devis={devisList.map((d) => ({
            id: d.id,
            title: d.number,
            subtitle: d.subject,
            amount: formatDevisAmountTtc(d.amountTtc, getDevisCurrency(d.id)),
            statusLabel: DEVIS_STATUS_LABEL[d.status],
            statusColor: DEVIS_STATUS_COLOR[d.status],
          }))}
          factures={factureList.map((f) => ({
            id: f.id,
            title: f.number,
            subtitle: f.label,
            amount: formatFactureAmountTtc(f.amountTtc, getFactureCurrency(f.id)),
            statusLabel:
              f.status === "payee"
                ? "Payée"
                : f.status === "en_retard"
                  ? "En retard"
                  : "À encaisser",
            statusColor: FACTURE_STATUS_COLOR[f.status],
          }))}
          unpaidTotal={unpaidTotal}
          chantiers={chantiers.map((c) => ({
            id: c.id,
            title: c.title || "Chantier",
            subtitle: (c.adresse || c.address || "").trim() || undefined,
            status: c.status,
            statusColor: CHANTIER_STATUS_COLOR[c.status] ?? VALUE_GRAY,
          }))}
          rdvs={rdvs.map((a) => ({
            id: a.id,
            title: a.subject.trim() || appointmentCardTypeLabel(a.type, a.bookingSource),
            subtitle: rdvDateLabel(a),
            upcoming: a.date + "T" + a.end >= localNowKey(),
          }))}
          history={history.map((h, i) => ({
            key: h.kind + "-" + h.at + "-" + i,
            Icon: HISTORY_ICON[h.kind],
            title: h.t,
            subtitle: h.d || undefined,
            onPress:
              h.kind === "phone"
                ? () => setCallDetail({ name, motif: h.t, time: h.d })
                : undefined,
          }))}
          notes={notes}
          onNotes={persistNotes}
          pro={pro}
          siren={siren}
          sirenDisplay={formatSiren(siren)}
          proError={proError}
          onProChange={(on) => {
            setPro(on);
            void savePro(on, siren);
          }}
          onSirenChange={(v) => {
            setSiren(cleanSiren(v));
            setProError(null);
          }}
          onSirenBlur={() => void savePro(true, siren)}
          onItineraire={() => setMapsOpen(true)}
          onNewDevis={openNewDevis}
          onOpenDevis={(id) => setDevisFicheId(id)}
          onOpenFacture={(id) => setFactureFicheId(id)}
          onOpenChantier={(id) => setChantierId(id)}
          onEdit={() => setEditClientOpen(true)}
          onDelete={() => setDeleteClientOpen(true)}
        />
        <PushPage
          open={editClientOpen}
          onClose={() => setEditClientOpen(false)}
          title=""
          transparentHeader
        >
          {editClientOpen ? (
            <NewClient
              edit
              initial={(() => {
                const init = getClientEditInitial(contactId);
                return {
                  firstName: init.name,
                  lastName: "",
                  phone: init.phone,
                  email: init.email,
                  address: init.address,
                  notes: init.notes,
                  pro: init.pro,
                  siren: init.siren,
                };
              })()}
              onClose={() => setEditClientOpen(false)}
              onSave={(draft: NewClientDraft) => {
                void updateClient(contactId, {
                  name: `${draft.firstName} ${draft.lastName}`.trim(),
                  phone: draft.phone,
                  email: draft.email,
                  address: draft.address,
                  notes: draft.notes,
                  pro: draft.pro,
                  siren: draft.siren,
                }).then((res) => {
                  setClientRevision((t) => t + 1);
                  setDocListTick((t) => t + 1);
                  onClientChanged?.();
                  if (!res.ok) showToast(res.error, "error");
                });
              }}
            />
          ) : null}
        </PushPage>
        {deleteClientOpen ? (
          <div
            role="alertdialog"
            aria-modal
            aria-labelledby="client-delete-title"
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
            onClick={() => setDeleteClientOpen(false)}
          >
            <div
              style={{
                width: "min(270px, 100%)",
                borderRadius: 14,
                background: "rgba(255, 255, 255, 0.96)",
                overflow: "hidden",
                textAlign: "center",
                color: "#000",
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ padding: "20px 16px 16px" }}>
                <p id="client-delete-title" style={{ margin: "0 0 6px", fontSize: 17, fontWeight: 600, lineHeight: 1.25 }}>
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
                  onClick={() => setDeleteClientOpen(false)}
                  style={{ margin: 0, padding: "12px 8px", border: "none", borderRight: "0.5px solid rgba(60, 60, 67, 0.16)", background: "transparent", font: "inherit", fontSize: 17, color: "#007aff", cursor: "pointer" }}
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (deletingClientRef.current) return;
                    deletingClientRef.current = true;
                    setDeleteClientOpen(false);
                    void deleteClient(contactId, name).then((res) => {
                      deletingClientRef.current = false;
                      if (!res.ok) {
                        showToast(res.error, "error");
                        return;
                      }
                      onClientDeleted?.();
                    });
                  }}
                  style={{ margin: 0, padding: "12px 8px", border: "none", background: "transparent", font: "inherit", fontSize: 17, fontWeight: 600, color: "#ff3b30", cursor: "pointer" }}
                >
                  Supprimer
                </button>
              </div>
            </div>
          </div>
        ) : null}
        {overlays}
      </>
    );
  }

  if (!profile) {
    return (
      <p style={{ textAlign: "center", color: VALUE_GRAY, padding: 32 }}>
        Client introuvable
      </p>
    );
  }

  return (
    <>
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          WebkitOverflowScrolling: "touch",
          overscrollBehavior: "contain",
          touchAction: "pan-y",
          paddingBottom: complet
            ? "calc(58px + max(8px, calc(env(safe-area-inset-bottom, 0px) - 4px)) + 32px)"
            : "calc(env(safe-area-inset-bottom, 0px) + 24px)",
          background: "#f2f2f7",
        }}
      >
        <header
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: complet ? `${NAV_TOP} 16px 6px` : `${NAV_TOP} 16px 20px`,
            boxSizing: "border-box",
          }}
        >
          <span
            aria-hidden
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: complet ? 60 : 88,
              height: complet ? 60 : 88,
              borderRadius: "50%",
              background: "linear-gradient(145deg, #9aa8b5 0%, #5c7a99 100%)",
              color: "#fff",
              fontSize: complet ? 20 : 28,
              fontWeight: 600,
              letterSpacing: 0.02,
            }}
          >
            {initialsFromName(name)}
          </span>
          <h1
            style={{
              margin: complet ? "8px 0 12px" : "14px 0 18px",
              fontSize: complet ? 22 : 28,
              fontWeight: 600,
              lineHeight: 1.15,
              textAlign: "center",
              color: "#000",
            }}
          >
            {name}
          </h1>
          {headerActions.length > 0 ? (
            <FicheActionTiles
              actions={headerActions.map(({ label, Icon, href, external }) => ({
                label,
                icon: <Icon size={21} strokeWidth={2} aria-hidden />,
                href,
                external,
                disabled: !href,
              }))}
            />
          ) : null}
        </header>

        <p style={sectionTitle}>Coordonnées</p>
        <section style={card} aria-label="Coordonnées">
          <GroupedAction
            label="Téléphone"
            value={phoneDisplay || "Non renseigné"}
            onPress={tel ? () => window.open(tel, "_self") : undefined}
          />
          <GroupedAction
            label="E-mail"
            value={email?.trim() || "Non renseigné"}
            onPress={mail ? () => window.open(mail, "_self") : undefined}
          />
          <GroupedAction
            label="Adresse"
            value={address || "Non renseignée"}
            last
            onPress={
              address
                ? () => window.open(mapsHref(address)!, "_blank", "noopener")
                : undefined
            }
          />
        </section>

        {!complet ? proBlock : null}

        <p style={sectionTitle}>Devis</p>
        <section style={card} aria-label="Devis">
          {devisList.length === 0 ? (
            <GroupedAction value="Aucun devis" last />
          ) : (
            devisList.map((d, i) => (
              <DocRow
                key={d.id}
                title={d.number}
                subtitle={d.subject}
                amount={formatDevisAmountTtc(d.amountTtc, getDevisCurrency(d.id))}
                statusLabel={DEVIS_STATUS_LABEL[d.status]}
                statusColor={DEVIS_STATUS_COLOR[d.status]}
                pill={complet}
                last={false}
                onPress={() => setDevisFicheId(d.id)}
              />
            ))
          )}
          <GroupedAction
            value="Nouveau devis"
            accent
            last
            onPress={openNewDevis}
          />
        </section>

        {!complet || factureList.length > 0 ? (
          <>
        <p style={sectionTitle}>Factures</p>
        <section style={card} aria-label="Factures">
          <GroupedAction
            label="Reste à encaisser"
            value={unpaidTotal}
            valueColor="#000"
          />
          {factureList.length === 0 ? (
            <GroupedAction value="Aucune facture" last />
          ) : (
            factureList.map((f, i) => (
              <DocRow
                key={f.id}
                title={f.number}
                subtitle={f.label}
                amount={formatFactureAmountTtc(f.amountTtc, getFactureCurrency(f.id))}
                statusLabel={
                  f.status === "payee"
                    ? "Payée"
                    : f.status === "en_retard"
                      ? "En retard"
                      : "À encaisser"
                }
                statusColor={FACTURE_STATUS_COLOR[f.status]}
                pill={complet}
                last={i === factureList.length - 1}
                onPress={() => setFactureFicheId(f.id)}
              />
            ))
          )}
        </section>
          </>
        ) : null}

        {complet ? (
          chantiers.length > 0 ? (
            <>
              <p style={sectionTitle}>Chantiers</p>
              <section style={card} aria-label="Chantiers">
                {chantiers.map((c, i) => (
                  <InfoRow
                    key={c.id}
                    title={c.title || "Chantier"}
                    subtitle={(c.adresse || c.address || "").trim() || undefined}
                    trailing={c.status}
                    trailingColor={CHANTIER_STATUS_COLOR[c.status] ?? VALUE_GRAY}
                    pill
                    last={i === chantiers.length - 1}
                    onPress={() => setChantierId(c.id)}
                  />
                ))}
              </section>
            </>
          ) : null
        ) : (
          <>
        <p style={sectionTitle}>Chantiers</p>
        <section style={card} aria-label="Chantiers">
          {chantiers.length === 0 ? (
            <GroupedAction value="Aucun chantier" last />
          ) : (
            chantiers.map((c, i) => (
              <GroupedAction
                key={c.id}
                label={c.title}
                value={c.status}
                valueColor={CHANTIER_STATUS_COLOR[c.status] ?? VALUE_GRAY}
                last={i === chantiers.length - 1}
                onPress={() => setChantierId(c.id)}
              />
            ))
          )}
        </section>
          </>
        )}

        {complet ? (
          <>
            {rdvs.length > 0 ? (
              <>
                <p style={sectionTitle}>Rendez-vous</p>
                <section style={card} aria-label="Rendez-vous">
                  {rdvs.map((a, i) => (
                    <InfoRow
                      key={a.id}
                      Icon={Calendar}
                      title={a.subject.trim() || appointmentCardTypeLabel(a.type, a.bookingSource)}
                      subtitle={rdvDateLabel(a)}
                      trailing={a.date + "T" + a.end >= localNowKey() ? "À venir" : undefined}
                      trailingColor="#007aff"
                      last={i === rdvs.length - 1}
                    />
                  ))}
                </section>
              </>
            ) : null}
            {history.length > 0 ? (
              <>
                <p style={sectionTitle}>Historique</p>
                <section style={card} aria-label="Historique">
                  {shownHistory.map((h, i) => (
                    <InfoRow
                      key={h.kind + "-" + h.at + "-" + i}
                      Icon={HISTORY_ICON[h.kind]}
                      title={h.t}
                      subtitle={h.d || undefined}
                      last={i === shownHistory.length - 1 && shownHistory.length === history.length}
                      onPress={
                        h.kind === "phone"
                          ? () => setCallDetail({ name, motif: h.t, time: h.d })
                          : undefined
                      }
                    />
                  ))}
                  {shownHistory.length < history.length ? (
                    <GroupedAction
                      value={"Tout afficher (" + history.length + ")"}
                      accent
                      last
                      onPress={() => setHistoryAll(true)}
                    />
                  ) : null}
                </section>
              </>
            ) : null}
          </>
        ) : (
          <>
        <p style={sectionTitle}>Appels</p>
        <section style={card} aria-label="Appels">
          {calls.length === 0 ? (
            <GroupedAction value="Aucun appel récent" last />
          ) : (
            calls.map((call, i) => (
              <GroupedAction
                key={`${call.time}-${call.motif}`}
                label={`${call.time}${call.duration ? ` · ${call.duration}` : ""}`}
                value={call.motif}
                last={i === calls.length - 1}
                onPress={() => setCallDetail(call)}
              />
            ))
          )}
        </section>
          </>
        )}

        <p style={sectionTitle}>Notes</p>
        <section style={card} aria-label="Notes">
          <textarea
            value={notes}
            onChange={(e) => persistNotes(e.target.value)}
            placeholder="Ajouter une note…"
            rows={4}
            style={{
              display: "block",
              width: "100%",
              margin: 0,
              padding: "12px 16px",
              border: "none",
              resize: "vertical",
              minHeight: 96,
              boxSizing: "border-box",
              font: "inherit",
              fontSize: 17,
              lineHeight: 1.35,
              color: "#000",
              background: "transparent",
            }}
          />
        </section>

        {complet ? proBlock : null}
      </div>

      {overlays}
    </>
  );
}

export default ClientFicheScreen;