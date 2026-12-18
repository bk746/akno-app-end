/* Fiche client complète (onglet Clients) — même présentation que la fiche appel de Réception
   (briques FicheShell + ClientFiche.css). Les données et actions restent celles de ClientFicheScreen. */
import { useState, type ReactNode } from "react";
import { motion } from "motion/react";
import {
  Calendar,
  ChevronRight,
  FileText,
  MessageSquareText,
  Navigation,
  Phone,
  type LucideIcon,
} from "lucide-react";
import {
  DarkAvatar,
  DBlk,
  FicheShell,
  type FAct,
  type Tab,
} from "../ClientFiche/FicheShell";
import { hapticTap } from "../ClientFiche/haptics";
import "../ClientFiche/ClientFiche.css";
import "./ClientFicheDark.css";

const PRESS_SPRING = { type: "spring" as const, stiffness: 520, damping: 32, mass: 0.7 };
const PRESS_TAP = { scale: 0.92, opacity: 0.88 };

export type DarkDoc = {
  id: string;
  title: string;
  subtitle: string;
  amount: string;
  statusLabel: string;
  statusColor: string;
};

export type DarkChantier = {
  id: string;
  title: string;
  subtitle?: string;
  status: string;
  statusColor: string;
};

export type DarkRdv = {
  id: string;
  title: string;
  subtitle: string;
  upcoming: boolean;
};

export type DarkHistory = {
  key: string;
  Icon: LucideIcon;
  title: string;
  subtitle?: string;
  onPress?: () => void;
};

export type ClientFicheDarkProps = {
  name: string;
  phone?: string;
  phoneDisplay?: string;
  email?: string;
  address?: string;
  tel?: string;
  sms?: string;
  mail?: string;
  devis: DarkDoc[];
  factures: DarkDoc[];
  unpaidTotal: string;
  chantiers: DarkChantier[];
  rdvs: DarkRdv[];
  history: DarkHistory[];
  notes: string;
  onNotes: (v: string) => void;
  pro: boolean;
  siren: string;
  sirenDisplay: string;
  proError: string | null;
  onProChange: (on: boolean) => void;
  onSirenChange: (v: string) => void;
  onSirenBlur: () => void;
  onItineraire: () => void;
  onNewDevis: () => void;
  onOpenDevis: (id: string) => void;
  onOpenFacture: (id: string) => void;
  onOpenChantier: (id: string) => void;
  /** AD-134 · bouton « Modifier » (barre du haut) et « Supprimer le client » (bas de la fiche). */
  onEdit?: () => void;
  onDelete?: () => void;
};

function Pill({ label, color }: { label: string; color: string }) {
  return (
    <span
      className="cfd-pill"
      style={{ color, background: "color-mix(in srgb, " + color + " 18%, transparent)" }}
    >
      {label}
    </span>
  );
}

/** Ligne « libellé gris / valeur blanche » comme les cartes de la fiche Réception. */
function InfoLine({
  label,
  value,
  muted,
  first,
  onPress,
}: {
  label: string;
  value: ReactNode;
  muted?: boolean;
  first?: boolean;
  onPress?: () => void;
}) {
  const cls = `cfd-row${first ? " cfd-row--first" : ""}${onPress ? "" : " cfd-row--static"}`;
  const inner = (
    <>
      <span className="cfd-row-text">
        <span className="cfd-row-label">{label}</span>
        <span
          className={
            "cfd-row-value" +
            (muted ? " cfd-row-value--muted" : "")
          }
        >
          {value}
        </span>
      </span>
      {onPress ? (
        <ChevronRight size={18} strokeWidth={2} className="cfd-chevron" aria-hidden />
      ) : null}
    </>
  );
  if (!onPress) return <div className={cls}>{inner}</div>;
  return (
    <motion.button
      type="button"
      whileTap={PRESS_TAP}
      transition={PRESS_SPRING}
      onClick={() => {
        void hapticTap();
        onPress();
      }}
      className={cls}
    >
      {inner}
    </motion.button>
  );
}

/** Ligne de liste (document, chantier, rendez-vous, historique). */
function ListLine({
  Icon,
  title,
  subtitle,
  side,
  first,
  onPress,
}: {
  Icon?: LucideIcon;
  title: string;
  subtitle?: string;
  side?: ReactNode;
  first?: boolean;
  onPress?: () => void;
}) {
  const cls =
    `cfd-row${first ? " cfd-row--first" : ""}${Icon ? " cfd-row--icon" : ""}` +
    (onPress ? "" : " cfd-row--static");
  const inner = (
    <>
      {Icon ? (
        <span className="cf-hist-icon" aria-hidden>
          <Icon size={16} strokeWidth={1.65} />
        </span>
      ) : null}
      <span className="cfd-row-text">
        <span className="cfd-row-title">{title}</span>
        {subtitle ? <span className="cfd-row-sub">{subtitle}</span> : null}
      </span>
      {side}
      {onPress ? (
        <ChevronRight size={18} strokeWidth={2} className="cfd-chevron" aria-hidden />
      ) : null}
    </>
  );
  if (!onPress) return <div className={cls}>{inner}</div>;
  return (
    <motion.button
      type="button"
      whileTap={PRESS_TAP}
      transition={PRESS_SPRING}
      onClick={() => {
        void hapticTap();
        onPress();
      }}
      className={cls}
    >
      {inner}
    </motion.button>
  );
}

function ActionLine({ label, first, onPress }: { label: string; first?: boolean; onPress: () => void }) {
  return (
    <motion.button
      type="button"
      whileTap={{ opacity: 0.55 }}
      transition={PRESS_SPRING}
      onClick={() => {
        void hapticTap();
        onPress();
      }}
      className={`cfd-action${first ? " cfd-row--first" : ""}`}
    >
      {label}
    </motion.button>
  );
}

function openHref(href: string, blank = false) {
  if (blank) window.open(href, "_blank", "noopener");
  else window.open(href, "_self");
}

export function ClientFicheDark(p: ClientFicheDarkProps) {
  const [tab, setTab] = useState<Tab>("det");
  const [historyAll, setHistoryAll] = useState(false);
  const HISTORY_PREVIEW = 5;
  const shownHistory =
    historyAll || p.history.length <= HISTORY_PREVIEW + 1
      ? p.history
      : p.history.slice(0, HISTORY_PREVIEW);

  const acts: FAct[] = [
    {
      I: MessageSquareText,
      l: "Message",
      on: p.sms ? () => openHref(p.sms!) : undefined,
      dis: !p.sms,
    },
    {
      I: Phone,
      l: "Appeler",
      on: p.tel ? () => openHref(p.tel!) : undefined,
      dis: !p.tel,
    },
    {
      I: Navigation,
      l: "Itinéraire",
      on: p.address ? p.onItineraire : undefined,
      dis: !p.address,
    },
    { I: FileText, l: "Devis", on: p.onNewDevis },
  ];

  const email = p.email?.trim();

  const details = (
    <>
      <DBlk>
        <InfoLine
          first
          label="Téléphone"
          value={p.phoneDisplay || "Non renseigné"}
          muted={!p.phoneDisplay}
          onPress={p.tel ? () => openHref(p.tel!) : undefined}
        />
        <InfoLine
          label="E-mail"
          value={email || "Non renseigné"}
          muted={!email}
          onPress={p.mail ? () => openHref(p.mail!) : undefined}
        />
        <InfoLine
          label="Adresse"
          value={p.address || "Non renseignée"}
          muted={!p.address}
          onPress={p.address ? p.onItineraire : undefined}
        />
      </DBlk>

      <DBlk>
        <div className="cfd-cap">Devis</div>
        {p.devis.length === 0 ? (
          <div className="cfd-row cfd-row--first cfd-row--static">
            <span className="cfd-row-value cfd-row-value--muted">Aucun devis</span>
          </div>
        ) : (
          p.devis.map((d, i) => (
            <ListLine
              key={d.id}
              first={i === 0}
              title={d.title}
              subtitle={d.subtitle}
              side={
                <span className="cfd-row-side">
                  <span className="cfd-row-amount">{d.amount}</span>
                  <Pill label={d.statusLabel} color={d.statusColor} />
                </span>
              }
              onPress={() => p.onOpenDevis(d.id)}
            />
          ))
        )}
        <ActionLine label="Nouveau devis" onPress={p.onNewDevis} />
      </DBlk>

      {p.factures.length > 0 ? (
        <DBlk>
          <div className="cfd-cap">Factures</div>
          <InfoLine first label="Reste à encaisser" value={p.unpaidTotal} />
          {p.factures.map((f) => (
            <ListLine
              key={f.id}
              title={f.title.trim() || f.subtitle}
              subtitle={f.title.trim() ? f.subtitle : undefined}
              side={
                <span className="cfd-row-side">
                  <span className="cfd-row-amount">{f.amount}</span>
                  <Pill label={f.statusLabel} color={f.statusColor} />
                </span>
              }
              onPress={() => p.onOpenFacture(f.id)}
            />
          ))}
        </DBlk>
      ) : null}

      {p.chantiers.length > 0 ? (
        <DBlk>
          <div className="cfd-cap">Chantiers</div>
          {p.chantiers.map((c, i) => (
            <ListLine
              key={c.id}
              first={i === 0}
              title={c.title}
              subtitle={c.subtitle}
              side={<Pill label={c.status} color={c.statusColor} />}
              onPress={() => p.onOpenChantier(c.id)}
            />
          ))}
        </DBlk>
      ) : null}

      {p.rdvs.length > 0 ? (
        <DBlk>
          <div className="cfd-cap">Rendez-vous</div>
          {p.rdvs.map((a, i) => (
            <ListLine
              key={a.id}
              Icon={Calendar}
              first={i === 0}
              title={a.title}
              subtitle={a.subtitle}
              side={
                a.upcoming ? (
                  <span className="cfd-row-trail" style={{ color: "#0a84ff" }}>
                    À venir
                  </span>
                ) : null
              }
            />
          ))}
        </DBlk>
      ) : null}

      <DBlk>
        <div className="cf-notes">
          <label className="cf-notes-k" htmlFor="cfd-notes">
            Notes
          </label>
          <textarea
            id="cfd-notes"
            className="cfd-notes-input"
            value={p.notes}
            onChange={(e) => p.onNotes(e.target.value)}
            placeholder="Ajouter une note…"
            rows={3}
          />
        </div>
      </DBlk>

      <DBlk>
        <div className="cfd-switch-row">
          <span className="cfd-switch-label">Client professionnel</span>
          <label className="ui-list-row__switch">
            <input
              type="checkbox"
              role="switch"
              checked={p.pro}
              aria-label="Client professionnel"
              onChange={(e) => {
                void hapticTap("select");
                p.onProChange(e.target.checked);
              }}
            />
            <span className="ui-list-row__switch-track" aria-hidden />
          </label>
        </div>
        {p.pro ? (
          <div className="cfd-siren-row">
            <span className="cfd-switch-label">SIREN</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              aria-label="SIREN du client"
              aria-invalid={Boolean(p.proError)}
              placeholder="9 chiffres"
              className={"cfd-siren-input" + (p.proError ? " is-error" : "")}
              value={p.sirenDisplay}
              onChange={(e) => p.onSirenChange(e.target.value)}
              onBlur={p.onSirenBlur}
            />
          </div>
        ) : null}
      </DBlk>
      {p.onDelete ? (
        <DBlk>
          <motion.button
            type="button"
            whileTap={{ opacity: 0.55 }}
            transition={PRESS_SPRING}
            className="cfd-action cfd-action--danger cfd-row--first"
            onClick={() => {
              void hapticTap();
              p.onDelete?.();
            }}
          >
            Supprimer le client
          </motion.button>
        </DBlk>
      ) : null}

      <p
        className={"cfd-help" + (p.proError ? " is-error" : "")}
        role={p.proError ? "alert" : undefined}
      >
        {p.proError ??
          (p.pro && p.siren.length === 0
            ? "Indique le SIREN : il est obligatoire pour émettre une facture à un client professionnel."
            : "Le SIREN du client figure sur ses devis et ses factures.")}
      </p>
    </>
  );

  const historique =
    p.history.length === 0 ? (
      <p className="cf-empty-hist">Aucun historique pour l&apos;instant.</p>
    ) : (
      <DBlk>
        {shownHistory.map((h, i) => (
          <ListLine
            key={h.key}
            Icon={h.Icon}
            first={i === 0}
            title={h.title}
            subtitle={h.subtitle}
            onPress={h.onPress}
          />
        ))}
        {shownHistory.length < p.history.length ? (
          <ActionLine
            label={"Tout afficher (" + p.history.length + ")"}
            onPress={() => setHistoryAll(true)}
          />
        ) : null}
      </DBlk>
    );

  return (
    <div className="client-fiche client-fiche--immersive client-fiche--clients">
      <FicheShell
        name={p.name}
        avatar={<DarkAvatar name={p.name} size={120} />}
        acts={acts}
        tab={tab}
        onTab={setTab}
        onEdit={p.onEdit}
      >
        {tab === "hist" ? historique : details}
      </FicheShell>
    </div>
  );
}
