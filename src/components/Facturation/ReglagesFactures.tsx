import { useState } from "react";
import {
  applyFacturationSettings,
  persistFacturationSections,
  type FacturationSettings,
  type FacturesSettings,
} from "../../store/facturationSettings";
import {
  CARD,
  FOOTNOTE,
  ReglageChamp,
  ReglagesSwitchStyles,
  ReglagesTextEditorScreen,
  SCROLL,
  SECTION_TITLE,
  SHELL,
  SwitchRow,
  useReglagesEditDraft,
  useReglagesScroll,
} from "./ReglageChamp";
import { ReglagesPushNav, useReglagesNav } from "./ReglagesInternalNav";

export type ReglagesFacturesProps = {
  settings: FacturationSettings;
  onSettingsChange: (next: FacturationSettings) => void;
};

function TextDraftPushed({
  title,
  footnote,
  initial,
  onCommit,
}: {
  title: string;
  footnote: string;
  initial: string;
  onCommit: (v: string) => void;
}) {
  const nav = useReglagesNav();
  const [value, setValue] = useState(initial);
  return (
    <ReglagesTextEditorScreen
      title={title}
      footnote={footnote}
      value={value}
      onChange={setValue}
      onBack={() => nav.pop()}
      onOk={() => {
        onCommit(value);
        nav.pop();
      }}
    />
  );
}

export function ReglagesFactures({
  settings,
  onSettingsChange,
}: ReglagesFacturesProps) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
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
    void persistFacturationSections(["factures"], next);
    endEdit();
    nav.pop();
  };

  const openLongText = (
    key: string,
    title: string,
    footnote: string,
    value: string,
    onCommit: (v: string) => void,
  ) => {
    nav.push(
      `facture-text-${key}-${Date.now()}`,
      <TextDraftPushed
        title={title}
        footnote={footnote}
        initial={value}
        onCommit={onCommit}
      />,
    );
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesPushNav
        title="Factures"
        onBack={() => {
          cancelEdit();
          nav.pop();
        }}
        onOk={editing ? save : startEdit}
        okLabel={editing ? "OK" : "Modifier"}
      />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <p style={SECTION_TITLE}>Pénalités et options</p>
        <section style={CARD}>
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
            displayValue={draft.discountText.trim() ? "Réglé" : "Vide"}
            editing={editing}
            multiline
            onOpenLongText={
              editing
                ? () =>
                    openLongText(
                      "discount",
                      "Escompte",
                      "Mention d'escompte affichée sur les factures.",
                      draft.discountText,
                      (v) => patch({ discountText: v }),
                    )
                : undefined
            }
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
        <p style={FOOTNOTE}>
          Options légales et commerciales appliquées sur les factures.
        </p>

        <p style={{ ...SECTION_TITLE, marginTop: 16 }}>Paiement</p>
        <section style={CARD}>
          <ReglageChamp
            label="Moyens de paiement"
            value={draft.acceptedPaymentMethods}
            displayValue={
              draft.acceptedPaymentMethods.trim() ? "Réglé" : "Vide"
            }
            editing={editing}
            multiline
            onOpenLongText={
              editing
                ? () =>
                    openLongText(
                      "methods",
                      "Moyens de paiement",
                      "Liste des moyens de paiement acceptés sur les factures.",
                      draft.acceptedPaymentMethods,
                      (v) => patch({ acceptedPaymentMethods: v }),
                    )
                : undefined
            }
            onChange={(v) => patch({ acceptedPaymentMethods: v })}
            last
          />
        </section>
        <p style={FOOTNOTE}>
          Complète les conditions de paiement définies au niveau des documents.
        </p>
      </div>
    </div>
  );
}

export default ReglagesFactures;