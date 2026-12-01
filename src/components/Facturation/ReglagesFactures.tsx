import { useState } from "react";
import { createPortal } from "react-dom";
import {
  applyFacturationSettings,
  type FacturationSettings,
  type FacturesSettings,
} from "../../store/facturationSettings";
import { PushPage } from "../PushPage/PushPage";
import {
  CARD,
  ReglageChamp,
  ReglagesLargeTitle,
  ReglagesLongTextPage,
  ReglagesSubNav,
  ReglagesSwitchStyles,
  SCROLL,
  SECTION_TITLE,
  SHELL,
  SwitchRow,
  useReglagesEditDraft,
  useReglagesScroll,
} from "./ReglageChamp";

export type ReglagesFacturesProps = {
  settings: FacturationSettings;
  onSettingsChange: (next: FacturationSettings) => void;
};

export function ReglagesFactures({
  settings,
  onSettingsChange,
}: ReglagesFacturesProps) {
  const { scrollRef, scrollProgress } = useReglagesScroll();
  const [longField, setLongField] = useState<"discountText" | "acceptedPaymentMethods" | null>(null);
  const { editing, draft, setDraft, startEdit, cancelEdit, endEdit } =
    useReglagesEditDraft(settings.factures);

  const patch = (partial: Partial<FacturesSettings>) => {
    setDraft({ ...draft, ...partial });
  };

  const save = () => {
    const next = applyFacturationSettings({
      ...settings,
      factures: { ...draft },
    });
    onSettingsChange(next);
    endEdit();
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesSubNav
        title="Factures"
        scrollProgress={scrollProgress}
        editing={editing}
        onEdit={startEdit}
        onCancel={cancelEdit}
        onSave={save}
      />
      <div ref={scrollRef} style={SCROLL}>
        <ReglagesLargeTitle opacity={Math.max(0, 1 - scrollProgress)}>
          Factures
        </ReglagesLargeTitle>
        <p style={SECTION_TITLE}>Numérotation</p>
        <section style={CARD}>
          <ReglageChamp
            label="Préfixe"
            value={draft.prefix}
            editing={editing}
            onChange={(v) => patch({ prefix: v })}
          />
          <ReglageChamp
            label="Prochain numéro"
            value={draft.nextNumber}
            editing={editing}
            onChange={(v) => patch({ nextNumber: v })}
          />
          <SwitchRow
            label="Numérotation continue"
            checked={draft.continuousNumbering}
            onChange={(continuousNumbering) => patch({ continuousNumbering })}
            disabled={!editing}
            last
          />
        </section>
        <p style={SECTION_TITLE}>Paiement</p>
        <section style={CARD}>
          <ReglageChamp
            label="Délai de paiement"
            value={String(draft.paymentDelayDays)}
            displayValue={`${draft.paymentDelayDays} jours`}
            editing={editing}
            inputMode="numeric"
            onChange={(v) =>
              patch({ paymentDelayDays: Number.parseInt(v, 10) || 0 })
            }
          />
          <ReglageChamp
            label="Pénalités de retard"
            value={String(draft.latePenaltyRatePercent)}
            displayValue={`${draft.latePenaltyRatePercent} %`}
            editing={editing}
            inputMode="numeric"
            onChange={(v) =>
              patch({ latePenaltyRatePercent: Number.parseInt(v, 10) || 0 })
            }
          />
          <SwitchRow
            label="Indemnité forfaitaire 40 € (pros)"
            checked={draft.flatIndemnity40Pros}
            onChange={(flatIndemnity40Pros) => patch({ flatIndemnity40Pros })}
            disabled={!editing}
            multiline
          />
          <ReglageChamp
            label="Escompte"
            value={draft.discountText}
            editing={editing}
            multiline
            onOpenLongText={editing ? () => setLongField("discountText") : undefined}
            onChange={(v) => patch({ discountText: v })}
          />
          <SwitchRow
            label="Retenue de garantie 5 %"
            checked={draft.retentionGuarantee5}
            onChange={(retentionGuarantee5) => patch({ retentionGuarantee5 })}
            disabled={!editing}
          />
          <SwitchRow
            label="Autoliquidation sous-traitance"
            checked={draft.subcontractingAutoliquidation}
            onChange={(subcontractingAutoliquidation) =>
              patch({ subcontractingAutoliquidation })
            }
            disabled={!editing}
            last
          />
        </section>
        <section style={CARD}>
          <ReglageChamp
            label="Moyens de paiement"
            value={draft.acceptedPaymentMethods}
            editing={editing}
            multiline
            onOpenLongText={
              editing ? () => setLongField("acceptedPaymentMethods") : undefined
            }
            onChange={(v) => patch({ acceptedPaymentMethods: v })}
            last
          />
        </section>
      </div>
      {longField
        ? createPortal(
            <PushPage open onClose={() => setLongField(null)} title="" transparentHeader>
              <ReglagesLongTextPage
                title={
                  longField === "discountText"
                    ? "Escompte"
                    : "Moyens de paiement"
                }
                value={
                  longField === "discountText"
                    ? draft.discountText
                    : draft.acceptedPaymentMethods
                }
                editing={editing}
                onChange={(v) =>
                  patch(
                    longField === "discountText"
                      ? { discountText: v }
                      : { acceptedPaymentMethods: v },
                  )
                }
                onClose={() => setLongField(null)}
              />
            </PushPage>,
            document.body,
          )
        : null}
    </div>
  );
}

export default ReglagesFactures;