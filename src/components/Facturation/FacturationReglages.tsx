import { useState } from "react";
import { createPortal } from "react-dom";
import { type FacturationSettings } from "../../store/facturationSettings";
import { PushPage } from "../PushPage/PushPage";
import { ReglagesDevis } from "./ReglagesDevis";
import { ReglagesFactures } from "./ReglagesFactures";
import { ReglagesRelances } from "./ReglagesRelances";
import {
  CARD,
  ChevronNavRow,
  ReglagesLargeTitle,
  ReglagesSwitchStyles,
  ReglagesTopNav,
  SCROLL,
  SECTION_TITLE,
  SHELL,
  useReglagesScroll,
  ValueRow,
} from "./ReglagesDevis";

type SubPage = "devis" | "factures" | "relances";

export type FacturationReglagesProps = {
  settings: FacturationSettings;
  onSettingsChange: (next: FacturationSettings) => void;
};

export function FacturationReglages({
  settings,
  onSettingsChange,
}: FacturationReglagesProps) {
  const { scrollRef, scrollProgress } = useReglagesScroll();
  const [subPage, setSubPage] = useState<SubPage | null>(null);

  const { entreprise, assurance } = settings;

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesTopNav title="Réglages" scrollProgress={scrollProgress} />
      <div ref={scrollRef} style={SCROLL}>
        <ReglagesLargeTitle>Réglages</ReglagesLargeTitle>

        <p style={SECTION_TITLE}>Entreprise</p>
        <section style={CARD} aria-label="Entreprise">
          <ValueRow label="Raison sociale" value={entreprise.raisonSociale} />
          <ValueRow label="SIRET" value={entreprise.siret} />
          <ValueRow
            label="N° TVA intracommunautaire"
            value={entreprise.tvaIntra}
          />
          <ValueRow
            label="Forme juridique et capital"
            value={entreprise.formeJuridique}
          />
          <ValueRow label="RCS / RM" value={entreprise.rcsRm} />
          <ValueRow label="Adresse" value={entreprise.adresse} />
          <ValueRow label="Téléphone" value={entreprise.telephone} />
          <ValueRow label="E-mail" value={entreprise.email} />
          <ValueRow label="Logo" value={entreprise.logoLabel} />
          <ValueRow label="IBAN / BIC" value={entreprise.ibanBic} last />
        </section>

        <p style={SECTION_TITLE}>Assurance</p>
        <section style={CARD} aria-label="Assurance décennale">
          <ValueRow
            label="Assureur décennale"
            value={assurance.assureur}
          />
          <ValueRow label="N° de contrat" value={assurance.numeroContrat} />
          <ValueRow label="Zone couverte" value={assurance.zoneCouverte} last />
        </section>

        <p style={SECTION_TITLE}>Documents</p>
        <section style={CARD} aria-label="Réglages documents">
          <ChevronNavRow
            label="Devis"
            onPress={() => setSubPage("devis")}
          />
          <ChevronNavRow
            label="Factures"
            onPress={() => setSubPage("factures")}
          />
          <ChevronNavRow
            label="Relances"
            onPress={() => setSubPage("relances")}
            last
          />
        </section>
      </div>

      {subPage
        ? createPortal(
            <PushPage
              open
              onClose={() => setSubPage(null)}
              title=""
              transparentHeader
            >
              {subPage === "devis" ? (
                <ReglagesDevis
                  settings={settings}
                  onSettingsChange={onSettingsChange}
                />
              ) : subPage === "factures" ? (
                <ReglagesFactures
                  settings={settings}
                  onSettingsChange={onSettingsChange}
                />
              ) : (
                <ReglagesRelances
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