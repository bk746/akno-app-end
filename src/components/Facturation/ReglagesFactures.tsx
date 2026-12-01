import { type FacturationSettings, type FacturesSettings } from "../../store/facturationSettings";
import {
  CARD,
  ReglagesLargeTitle,
  ReglagesSwitchStyles,
  ReglagesTopNav,
  SCROLL,
  SHELL,
  SwitchRow,
  useReglagesScroll,
  ValueRow,
} from "./ReglagesDevis";

export type ReglagesFacturesProps = {
  settings: FacturationSettings;
  onSettingsChange: (next: FacturationSettings) => void;
};

export function ReglagesFactures({
  settings,
  onSettingsChange,
}: ReglagesFacturesProps) {
  const { scrollRef, scrollProgress } = useReglagesScroll();
  const factures = settings.factures;

  const patch = (partial: Partial<FacturesSettings>) => {
    onSettingsChange({
      ...settings,
      factures: { ...settings.factures, ...partial },
    });
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesTopNav title="Factures" scrollProgress={scrollProgress} />
      <div ref={scrollRef} style={SCROLL}>
        <ReglagesLargeTitle>Factures</ReglagesLargeTitle>
        <section style={CARD} aria-label="Numérotation factures">
          <ValueRow label="Préfixe" value={factures.prefix} />
          <ValueRow label="Prochain numéro" value={factures.nextNumber} />
          <SwitchRow
            label="Numérotation continue"
            checked={factures.continuousNumbering}
            onChange={(continuousNumbering) => patch({ continuousNumbering })}
            last
          />
        </section>
        <section style={CARD} aria-label="Paiement et mentions">
          <ValueRow
            label="Délai de paiement"
            value={`${factures.paymentDelayDays} jours`}
          />
          <ValueRow
            label="Pénalités de retard"
            value={`${factures.latePenaltyRatePercent} %`}
          />
          <SwitchRow
            label="Indemnité forfaitaire de 40 € (clients pros)"
            checked={factures.flatIndemnity40Pros}
            onChange={(flatIndemnity40Pros) => patch({ flatIndemnity40Pros })}
            multiline
          />
          <ValueRow label="Escompte" value={factures.discountText} />
          <SwitchRow
            label="Retenue de garantie 5 %"
            checked={factures.retentionGuarantee5}
            onChange={(retentionGuarantee5) => patch({ retentionGuarantee5 })}
          />
          <SwitchRow
            label="Autoliquidation sous-traitance"
            checked={factures.subcontractingAutoliquidation}
            onChange={(subcontractingAutoliquidation) =>
              patch({ subcontractingAutoliquidation })
            }
            last
          />
        </section>
        <section style={CARD} aria-label="Moyens de paiement">
          <ValueRow
            label="Moyens de paiement acceptés"
            value={factures.acceptedPaymentMethods}
            last
          />
        </section>
      </div>
    </div>
  );
}

export default ReglagesFactures;