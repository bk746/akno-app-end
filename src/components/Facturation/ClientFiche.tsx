import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
} from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  MOTION_ROW_PRESS_BG,
  MOTION_SPRING_SOFT,
  MOTION_TAP_OPACITY,
} from "../../lib/motion";
import { Mail, MessageCircle, Phone } from "lucide-react";
import { PushPage } from "../PushPage/PushPage";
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
  DEVIS_STATUS_COLOR,
  DEVIS_STATUS_LABEL,
  formatClientSnapshotAddress,
  formatDevisAmountTtc,
  getClientNotes,
  getClientSnapshotByContactId,
  listDevisForClientContact,
  saveClientPro,
  setClientNotes,
} from "../../store/devis";
import { ListRow } from "../ui/ListRow";
import { cleanSiren, formatSiren } from "../../lib/clientPro";
import {
  fetchCallsForClientName,
  type ClientCallSummary,
} from "../../store/calls";
import {
  FACTURE_STATUS_COLOR,
  formatFactureAmountTtc,
  listFacturesForClientContact,
  sumClientUnpaidTtc,
} from "../../store/factures";
import { DevisFiche } from "./DevisFiche";
import { FactureFiche } from "./FactureFiche";
import { NouveauDoc } from "./NouveauDoc";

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
  last,
  onPress,
}: {
  title: string;
  subtitle: string;
  amount: string;
  statusLabel: string;
  statusColor: string;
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
        <span style={{ color: statusColor, flexShrink: 0 }}>{statusLabel}</span>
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

export type ClientFicheScreenProps = {
  contactId: string;
  /** Incrémenter pour recharger listes documents après création. */
  listRevision?: number;
};

export function ClientFicheScreen({
  contactId,
  listRevision = 0,
}: ClientFicheScreenProps) {
  const profile = useMemo(
    () => getClientSnapshotByContactId(contactId),
    [contactId],
  );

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
    let active = true;
    void fetchCallsForClientName(name).then((rows) => {
      if (active) setCalls(rows);
    });
    return () => {
      active = false;
    };
  }, [name]);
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
    () => sumClientUnpaidTtc(contactId),
    [contactId, docListTick],
  );

  const chantiers = useMemo(() => {
    const all = readChantiersFromStorage();
    return all.filter(
      (c) => c.client.localeCompare(name, "fr", { sensitivity: "base" }) === 0,
    );
  }, [name]);


  const selectedChantier = useMemo(
    () => chantiers.find((c) => c.id === chantierId),
    [chantierId, chantiers],
  );

  const openNewDevis = useCallback(() => {
    const id = createBlankDevisForClient(contactId);
    if (!id) return;
    setNouveauDevisId(id);
  }, [contactId]);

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
          paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 24px)",
          background: "#f2f2f7",
        }}
      >
        <header
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: `${NAV_TOP} 16px 20px`,
            boxSizing: "border-box",
          }}
        >
          <span
            aria-hidden
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 88,
              height: 88,
              borderRadius: "50%",
              background: "linear-gradient(145deg, #9aa8b5 0%, #5c7a99 100%)",
              color: "#fff",
              fontSize: 28,
              fontWeight: 600,
              letterSpacing: 0.02,
            }}
          >
            {initialsFromName(name)}
          </span>
          <h1
            style={{
              margin: "14px 0 18px",
              fontSize: 28,
              fontWeight: 600,
              lineHeight: 1.15,
              textAlign: "center",
              color: "#000",
            }}
          >
            {name}
          </h1>
          <div
            style={{
              display: "flex",
              gap: 20,
              justifyContent: "center",
            }}
          >
            {[
              { label: "Appeler", Icon: Phone, href: tel },
              { label: "Message", Icon: MessageCircle, href: sms },
              { label: "E-mail", Icon: Mail, href: mail },
            ].map(({ label, Icon, href }) => (
              <a
                key={label}
                href={href}
                aria-disabled={!href}
                onClick={(e) => {
                  if (!href) e.preventDefault();
                }}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 6,
                  textDecoration: "none",
                  color: href ? "#007aff" : "#c7c7cc",
                  pointerEvents: href ? "auto" : "none",
                  WebkitTapHighlightColor: "transparent",
                }}
              >
                <span
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 44,
                    height: 44,
                    borderRadius: "50%",
                    background: href ? "#007aff" : "#e5e5ea",
                    color: href ? "#fff" : "#c7c7cc",
                  }}
                >
                  <Icon size={20} strokeWidth={2.2} aria-hidden />
                </span>
                <span style={{ fontSize: 11, fontWeight: 500 }}>{label}</span>
              </a>
            ))}
          </div>
        </header>

        <p style={SECTION_TITLE}>Coordonnées</p>
        <section style={CARD} aria-label="Coordonnées">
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

        <p style={SECTION_TITLE}>Professionnel</p>
        <section style={CARD} aria-label="Client professionnel">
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
        <p style={{ margin: "8px 32px 0", fontSize: 13, lineHeight: 1.3, color: proError ? "#ff3b30" : VALUE_GRAY }} role={proError ? "alert" : undefined}>
          {proError ??
            (pro && siren.length === 0
              ? "Indique le SIREN : il est obligatoire pour émettre une facture à un client professionnel."
              : "Le SIREN du client figure sur ses devis et ses factures.")}
        </p>

        <p style={SECTION_TITLE}>Devis</p>
        <section style={CARD} aria-label="Devis">
          {devisList.length === 0 ? (
            <GroupedAction value="Aucun devis" last />
          ) : (
            devisList.map((d, i) => (
              <DocRow
                key={d.id}
                title={d.number}
                subtitle={d.subject}
                amount={formatDevisAmountTtc(d.amountTtc)}
                statusLabel={DEVIS_STATUS_LABEL[d.status]}
                statusColor={DEVIS_STATUS_COLOR[d.status]}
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

        <p style={SECTION_TITLE}>Factures</p>
        <section style={CARD} aria-label="Factures">
          <GroupedAction
            label="Reste à encaisser"
            value={formatFactureAmountTtc(unpaidTotal)}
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
                amount={formatFactureAmountTtc(f.amountTtc)}
                statusLabel={
                  f.status === "payee"
                    ? "Payée"
                    : f.status === "en_retard"
                      ? "En retard"
                      : "À encaisser"
                }
                statusColor={FACTURE_STATUS_COLOR[f.status]}
                last={i === factureList.length - 1}
                onPress={() => setFactureFicheId(f.id)}
              />
            ))
          )}
        </section>

        <p style={SECTION_TITLE}>Chantiers</p>
        <section style={CARD} aria-label="Chantiers">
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

        <p style={SECTION_TITLE}>Appels</p>
        <section style={CARD} aria-label="Appels">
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

        <p style={SECTION_TITLE}>Notes</p>
        <section style={CARD} aria-label="Notes">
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
      </div>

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
    </>
  );
}

export default ClientFicheScreen;