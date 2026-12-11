import { useMemo, type ReactElement } from "react";
import { readMentionsDefaults } from "../../store/devis";
import {
  assuranceShortName,
  entrepriseInitials,
  formatVatRate,
  type FacturationSettings,
} from "../../store/facturationSettings";
import { ReglagesDevis } from "./ReglagesDevis";
import { ReglagesFactures } from "./ReglagesFactures";
import { ReglagesEntreprise } from "./ReglagesEntreprise";
import { ReglagesRelances } from "./ReglagesRelances";
import {
  CARD,
  FOOTNOTE,
  ReglagesLargeTitle,
  ReglagesSubNav,
  ReglagesSwitchStyles,
  SCROLL,
  SECTION_TITLE,
  SHELL,
  SettingsNavRow,
  useReglagesScroll,
} from "./ReglageChamp";
import {
  ReglagesInternalNavHost,
  useReglagesNav,
} from "./ReglagesInternalNav";
import {
  Bell,
  BookMarked,
  Calculator,
  ChevronRight,
  Clock,
  Euro,
  FileDigit,
  FileText,
  MessageSquare,
  Shield,
  TriangleAlert,
} from "lucide-react";
import { formatPrixHt, readPrixCatalog } from "../../store/prix";
import { ReglagesPrix } from "./ReglagesPrix";
import { ReglagesNumerotation } from "./ReglagesNumerotation";
import {
  ReglagesConditionsPaiement,
  ReglagesMentionsDevis,
  ReglagesNoteClient,
  ReglagesPenalitesRetard,
  reglagesTextFilledSummary,
} from "./ReglagesDocumentsExtra";
import { ReglagesAssuranceScreen } from "./ReglagesAssuranceScreen";

export type FacturationReglagesProps = {
  settings: FacturationSettings;
  onSettingsChange: (next: FacturationSettings) => void;
};

function reglagesNumeroShort(prefix: string, nextNumber: string): string {
  const full = `${prefix}${nextNumber}`.trim();
  const m = /^(D|F|A)-(\d{4})-(\d+)$/i.exec(full);
  if (m) return `${m[1]!.toUpperCase()}-${m[3]}`;
  return full;
}

function ReglagesHome({
  settings,
  onSettingsChange,
}: FacturationReglagesProps) {
  const nav = useReglagesNav();
  const { scrollRef, scrollProgress } = useReglagesScroll();

  const { entreprise, factures, relances, assurance, devis } = settings;
  const catalog = useMemo(() => readPrixCatalog(), [nav.depth, settings]);
  const mentionsDefaults = useMemo(
    () => readMentionsDefaults(),
    [nav.depth, settings],
  );
  const tauxLabel = `${formatPrixHt(catalog.taux.tauxHoraireVente)}/h`;
  const biblioLabel = `${catalog.articles.length} articles`;
  const devisSummary = `${devis.validityDays} jours`;
  const facturesSummary =
    devis.depositPercent > 0
      ? `Acompte ${devis.depositPercent} %`
      : `TVA ${formatVatRate(devis.defaultVat)}`;
  const numeroLabel = `${reglagesNumeroShort(devis.prefix, devis.nextNumber)} · ${reglagesNumeroShort(factures.prefix, factures.nextNumber)}`;
  const condLabel = `${factures.paymentDelayDays} jours`;
  const penalitesLabel = reglagesTextFilledSummary(mentionsDefaults.latePenalties);
  const mentionsLabel = reglagesTextFilledSummary(mentionsDefaults.devisMentions);
  const clientNoteLabel = reglagesTextFilledSummary(mentionsDefaults.clientNote);
  const relanceSummary = relances.automaticEnabled ? "Activées" : "Désactivées";

  const initials = entrepriseInitials(entreprise.raisonSociale);

  const open = (key: string, screen: ReactElement) => nav.push(key, screen);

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
          onClick={() =>
            open(
              "entreprise",
              <ReglagesEntreprise
                settings={settings}
                onSettingsChange={onSettingsChange}
              />,
            )
          }
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            width: "calc(100% - 32px)",
            margin: "0 16px 28px",
            padding: "12px 16px",
            border: "none",
            borderRadius: 10,
            background: "#fff",
            textAlign: "left",
            cursor: "pointer",
            boxSizing: "border-box",
            minHeight: 76,
          }}
        >
          <span
            style={{
              width: 60,
              height: 60,
              borderRadius: "50%",
              overflow: "hidden",
              background: "#007aff",
              color: "#fff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontWeight: 600,
              fontSize: 22,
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
                fontSize: 20,
                fontWeight: 600,
                color: "#000",
                lineHeight: 1.2,
              }}
            >
              {entreprise.raisonSociale}
            </span>
            <span
              style={{
                display: "block",
                marginTop: 4,
                fontSize: 15,
                color: "#8e8e93",
                lineHeight: 1.2,
              }}
            >
              SIRET {entreprise.siret}
            </span>
          </span>
          <ChevronRight size={20} color="rgba(60,60,67,0.3)" aria-hidden />
        </button>

        <p style={SECTION_TITLE}>Tarifs</p>
        <section style={CARD} aria-label="Tarifs">
          <SettingsNavRow
            label="Taux horaire"
            summary={tauxLabel}
            icon={<Clock size={17} strokeWidth={2.2} />}
            iconBg="#5856d6"
            onPress={() => open("prix", <ReglagesPrix />)}
          />
          <SettingsNavRow
            label="Bibliothèque"
            summary={biblioLabel}
            icon={<BookMarked size={17} strokeWidth={2.2} />}
            iconBg="#5856d6"
            onPress={() => open("prix", <ReglagesPrix />)}
            last
          />
        </section>
        <p style={FOOTNOTE}>Utilisés pour préremplir tes devis.</p>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Documents</p>
        <section style={CARD} aria-label="Documents">
          <SettingsNavRow
            label="Devis"
            summary={devisSummary}
            icon={<FileText size={17} strokeWidth={2.2} />}
            iconBg="#007aff"
            onPress={() =>
              open(
                "devis",
                <ReglagesDevis
                  settings={settings}
                  onSettingsChange={onSettingsChange}
                />,
              )
            }
          />
          <SettingsNavRow
            label="Factures"
            summary={facturesSummary}
            icon={<Euro size={17} strokeWidth={2.2} />}
            iconBg="#34c759"
            onPress={() =>
              open(
                "factures",
                <ReglagesFactures
                  settings={settings}
                  onSettingsChange={onSettingsChange}
                />,
              )
            }
          />
          <SettingsNavRow
            label="Numérotation"
            summary={numeroLabel}
            icon={<FileDigit size={17} strokeWidth={2.2} />}
            iconBg="#007aff"
            onPress={() =>
              open(
                "numerotation",
                <ReglagesNumerotation
                  settings={settings}
                  onSettingsChange={onSettingsChange}
                />,
              )
            }
          />
          <SettingsNavRow
            label="Conditions de paiement"
            summary={condLabel}
            icon={<Calculator size={17} strokeWidth={2.2} />}
            iconBg="#34c759"
            onPress={() =>
              open(
                "conditions",
                <ReglagesConditionsPaiement
                  settings={settings}
                  onSettingsChange={onSettingsChange}
                />,
              )
            }
          />
          <SettingsNavRow
            label="Pénalités de retard"
            summary={penalitesLabel}
            icon={<TriangleAlert size={17} strokeWidth={2.2} />}
            iconBg="#ff3b30"
            onPress={() =>
              open("penalites", <ReglagesPenalitesRetard />)
            }
          />
          <SettingsNavRow
            label="Mentions"
            summary={mentionsLabel}
            icon={<FileText size={17} strokeWidth={2.2} />}
            iconBg="#007aff"
            onPress={() =>
              open("mentions", <ReglagesMentionsDevis />)
            }
          />
          <SettingsNavRow
            label="Note au client"
            summary={clientNoteLabel}
            icon={<MessageSquare size={17} strokeWidth={2.2} />}
            iconBg="#5856d6"
            onPress={() => open("note-client", <ReglagesNoteClient />)}
            last
          />
        </section>
        <p style={FOOTNOTE}>
          Ajoutés automatiquement sur tes devis et factures.
        </p>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Suivi</p>
        <section style={CARD} aria-label="Suivi">
          <SettingsNavRow
            label="Relances"
            summary={relanceSummary}
            icon={<Bell size={17} strokeWidth={2.2} />}
            iconBg="#ff9500"
            onPress={() =>
              open(
                "relances",
                <ReglagesRelances
                  settings={settings}
                  onSettingsChange={onSettingsChange}
                />,
              )
            }
          />
          <SettingsNavRow
            label="Assurance décennale"
            summary={assuranceShortName(assurance.assureur)}
            icon={<Shield size={17} strokeWidth={2.2} />}
            iconBg="#8e8e93"
            onPress={() =>
              open(
                "assurance",
                <ReglagesAssuranceScreen
                  settings={settings}
                  onSettingsChange={onSettingsChange}
                />,
              )
            }
            last
          />
        </section>
      </div>
    </div>
  );
}

export function FacturationReglages(props: FacturationReglagesProps) {
  return (
    <ReglagesInternalNavHost>
      <ReglagesHome {...props} />
    </ReglagesInternalNavHost>
  );
}

export default FacturationReglages;