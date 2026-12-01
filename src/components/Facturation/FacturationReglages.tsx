import { useMemo, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import {
  applyFacturationSettings,
  assuranceShortName,
  entrepriseInitials,
  type FacturationSettings,
} from "../../store/facturationSettings";
import { PushPage } from "../PushPage/PushPage";
import { ReglagesDevis } from "./ReglagesDevis";
import { ReglagesEntreprise } from "./ReglagesEntreprise";
import { ReglagesFactures } from "./ReglagesFactures";
import { ReglagesRelances } from "./ReglagesRelances";
import {
  CARD,
  ReglageChamp,
  ReglagesLargeTitle,
  ReglagesSubNav,
  ReglagesSwitchStyles,
  SCROLL,
  SettingsNavRow,
  SHELL,
  ValidationErrors,
  useReglagesEditDraft,
  useReglagesScroll,
} from "./ReglageChamp";
import { Bell, CircleDollarSign, FileText, Receipt, Shield, ChevronRight } from "lucide-react";
import { prixHomeSummary, readPrixCatalog } from "../../store/prix";
import {
  readMentionsDefaults,
  writeMentionsDefaults,
  type DocumentMentionsDefaults,
} from "../../store/devis";
import { ReglagesPrix } from "./ReglagesPrix";

const MENTION_SECTION_LABEL: CSSProperties = {
  margin: "24px 0 8px 28px",
  fontSize: 13,
  fontWeight: 400,
  textTransform: "uppercase",
  letterSpacing: "0.02em",
  color: "#6c6c70",
};

const MENTION_FIELD_LABEL: CSSProperties = {
  display: "block",
  padding: "10px 16px 4px",
  fontSize: 13,
  color: "#6c6c70",
};

const MENTION_TEXTAREA: CSSProperties = {
  display: "block",
  width: "100%",
  boxSizing: "border-box",
  margin: 0,
  padding: "4px 16px 12px",
  border: "none",
  background: "transparent",
  fontFamily: "inherit",
  fontSize: 17,
  lineHeight: 1.35,
  color: "#000",
  resize: "vertical",
  minHeight: 72,
};

const MENTION_SEP: CSSProperties = {
  height: 0.5,
  marginLeft: 16,
  background: "rgba(60, 60, 67, 0.18)",
};

function MentionsParDefautSection() {
  const [mentions, setMentions] = useState(() => readMentionsDefaults());

  const update = (key: keyof DocumentMentionsDefaults, value: string) => {
    const next = { ...mentions, [key]: value };
    setMentions(next);
    writeMentionsDefaults(next);
  };

  const fields: {
    key: keyof DocumentMentionsDefaults;
    label: string;
    rows: number;
  }[] = [
    { key: "paymentConditions", label: "Conditions de paiement", rows: 2 },
    { key: "latePenalties", label: "Pénalités de retard", rows: 3 },
    { key: "devisMentions", label: "Mentions du devis", rows: 2 },
    { key: "clientNote", label: "Note au client", rows: 2 },
  ];

  return (
    <>
      <p style={MENTION_SECTION_LABEL}>Mentions par défaut</p>
      <section style={{ ...CARD, marginBottom: 20 }} aria-label="Mentions par défaut">
        {fields.map((field, index) => (
          <div key={field.key}>
            {index > 0 ? <div style={MENTION_SEP} aria-hidden /> : null}
            <label style={MENTION_FIELD_LABEL} htmlFor={`mention-${field.key}`}>
              {field.label}
            </label>
            <textarea
              id={`mention-${field.key}`}
              rows={field.rows}
              value={mentions[field.key]}
              onChange={(e) => update(field.key, e.target.value)}
              style={MENTION_TEXTAREA}
            />
          </div>
        ))}
      </section>
    </>
  );
}

type SubPage =
  | "entreprise"
  | "prix"
  | "devis"
  | "factures"
  | "relances"
  | "assurance";

export type FacturationReglagesProps = {
  settings: FacturationSettings;
  onSettingsChange: (next: FacturationSettings) => void;
};

function ReglagesAssurance({
  settings,
  onSettingsChange,
}: FacturationReglagesProps) {
  const { scrollRef, scrollProgress } = useReglagesScroll();
  const { editing, draft, setDraft, errors, setErrors, startEdit, cancelEdit, endEdit } =
    useReglagesEditDraft(settings.assurance);

  const save = () => {
    if (!draft.assureur.trim()) {
      setErrors(["Indiquez le nom de l'assureur."]);
      return;
    }
    setErrors([]);
    const next = applyFacturationSettings({
      ...settings,
      assurance: { ...draft },
    });
    onSettingsChange(next);
    endEdit();
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesSubNav
        title="Assurance"
        scrollProgress={scrollProgress}
        editing={editing}
        onEdit={startEdit}
        onCancel={cancelEdit}
        onSave={save}
      />
      <div ref={scrollRef} style={SCROLL}>
        <ReglagesLargeTitle opacity={Math.max(0, 1 - scrollProgress)}>
          Assurance décennale
        </ReglagesLargeTitle>
        <ValidationErrors messages={errors} />
        <section style={CARD}>
          <ReglageChamp
            label="Assureur"
            value={draft.assureur}
            editing={editing}
            onChange={(v) => setDraft({ ...draft, assureur: v })}
          />
          <ReglageChamp
            label="N° de contrat"
            value={draft.numeroContrat}
            editing={editing}
            onChange={(v) => setDraft({ ...draft, numeroContrat: v })}
          />
          <ReglageChamp
            label="Zone couverte"
            value={draft.zoneCouverte}
            editing={editing}
            multiline
            onChange={(v) => setDraft({ ...draft, zoneCouverte: v })}
            last
          />
        </section>
      </div>
    </div>
  );
}

export function FacturationReglages({
  settings,
  onSettingsChange,
}: FacturationReglagesProps) {
  const { scrollRef, scrollProgress } = useReglagesScroll();
  const [subPage, setSubPage] = useState<SubPage | null>(null);

  const { entreprise, devis, factures, relances, assurance } = settings;
  const relanceSummary = relances.automaticEnabled ? "Activées" : "Désactivées";
  const prixSummary = useMemo(
    () => prixHomeSummary(readPrixCatalog()),
    [subPage],
  );

  const initials = entrepriseInitials(entreprise.raisonSociale);

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesSubNav
        title="Réglages"
        scrollProgress={scrollProgress}
        editing={false}
        showEditControls={false}
        onEdit={() => {}}
        onCancel={() => {}}
        onSave={() => {}}
      />
      <div ref={scrollRef} style={SCROLL}>
        <ReglagesLargeTitle opacity={Math.max(0, 1 - scrollProgress)}>
          Réglages
        </ReglagesLargeTitle>

        <button
          type="button"
          onClick={() => setSubPage("entreprise")}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            width: "calc(100% - 32px)",
            margin: "0 16px 20px",
            padding: "14px 16px",
            border: "none",
            borderRadius: 12,
            background: "#fff",
            textAlign: "left",
            cursor: "pointer",
            boxSizing: "border-box",
          }}
        >
          <span
            style={{
              width: 48,
              height: 48,
              borderRadius: "50%",
              overflow: "hidden",
              background: "#007aff",
              color: "#fff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontWeight: 600,
              fontSize: 18,
              flexShrink: 0,
            }}
          >
            {entreprise.logoDataUrl ? (
              <img
                src={entreprise.logoDataUrl}
                alt=""
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            ) : (
              initials
            )}
          </span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span
              style={{
                display: "block",
                fontSize: 17,
                fontWeight: 600,
                color: "#000",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {entreprise.raisonSociale}
            </span>
            <span
              style={{
                display: "block",
                marginTop: 2,
                fontSize: 15,
                color: "rgba(60,60,67,0.6)",
              }}
            >
              SIRET {entreprise.siret}
            </span>
          </span>
          <ChevronRight size={20} color="rgba(60,60,67,0.3)" aria-hidden />
        </button>

        <section style={{ ...CARD, marginBottom: 20 }} aria-label="Prix et taux horaires">
          <SettingsNavRow
            label="Prix et taux horaires"
            summary={prixSummary}
            icon={<CircleDollarSign size={18} strokeWidth={2.2} />}
            iconBg="#5856d6"
            onPress={() => setSubPage("prix")}
            last
          />
        </section>

        <section style={CARD} aria-label="Réglages documents">
          <SettingsNavRow
            label="Devis"
            summary={`${devis.nextNumber} · ${devis.validityDays} j`}
            icon={<FileText size={18} strokeWidth={2.2} />}
            iconBg="#007aff"
            onPress={() => setSubPage("devis")}
          />
          <SettingsNavRow
            label="Factures"
            summary={`${factures.nextNumber} · ${factures.paymentDelayDays} j`}
            icon={<Receipt size={18} strokeWidth={2.2} />}
            iconBg="#34c759"
            onPress={() => setSubPage("factures")}
          />
          <SettingsNavRow
            label="Relances"
            summary={relanceSummary}
            icon={<Bell size={18} strokeWidth={2.2} />}
            iconBg="#ff9500"
            onPress={() => setSubPage("relances")}
          />
          <SettingsNavRow
            label="Assurance décennale"
            summary={assuranceShortName(assurance.assureur)}
            icon={<Shield size={18} strokeWidth={2.2} />}
            iconBg="#8e8e93"
            onPress={() => setSubPage("assurance")}
            last
          />
        </section>

        <MentionsParDefautSection />
      </div>

      {subPage
        ? createPortal(
            <PushPage
              open
              onClose={() => setSubPage(null)}
              title=""
              transparentHeader
            >
              {subPage === "entreprise" ? (
                <ReglagesEntreprise
                  settings={settings}
                  onSettingsChange={onSettingsChange}
                />
              ) : subPage === "prix" ? (
                <ReglagesPrix />
              ) : subPage === "devis" ? (
                <ReglagesDevis
                  settings={settings}
                  onSettingsChange={onSettingsChange}
                />
              ) : subPage === "factures" ? (
                <ReglagesFactures
                  settings={settings}
                  onSettingsChange={onSettingsChange}
                />
              ) : subPage === "relances" ? (
                <ReglagesRelances
                  settings={settings}
                  onSettingsChange={onSettingsChange}
                />
              ) : (
                <ReglagesAssurance
                  settings={settings}
                  onSettingsChange={onSettingsChange}
                />
              )}
            </PushPage>,
            document.body,
          )
        : null}
    </div>
  );
}

export default FacturationReglages;